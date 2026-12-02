import crypto from 'node:crypto';
import vm from 'node:vm';
import type {
  FieldTransformFn,
  PresetKey,
  TransformPreviewResult,
  TransformRule,
} from '../shared/types.ts';

export function extractJsonPath(input: unknown, rawPath: string): unknown {
  if (input === null || input === undefined) return undefined;
  const clean = rawPath.trim().replace(/^\$\.?/, '');
  if (!clean) return input;

  const tokens = clean
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);

  let current: unknown = input;
  for (const token of tokens) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const idx = Number(token);
      if (Number.isNaN(idx)) return undefined;
      current = current[idx];
    } else if (typeof current === 'object') {
      current = (current as Record<string, unknown>)[token];
    } else {
      return undefined;
    }
  }
  return current;
}

export function applyFieldTransform(value: unknown, fn: FieldTransformFn): unknown {
  if (value === undefined || value === null || value === '') return value;
  switch (fn) {
    case 'uppercase':
      return String(value).toUpperCase();
    case 'lowercase':
      return String(value).toLowerCase();
    case 'number': {
      const num = Number(value);
      return Number.isNaN(num) ? 0 : num;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      return ['true', '1', 'yes', 'active', 'paid'].includes(String(value).toLowerCase());
    case 'iso_date': {
      if (typeof value === 'number') {
        const ms = value < 1e12 ? value * 1000 : value;
        return new Date(ms).toISOString();
      }
      const parsed = new Date(String(value));
      return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
    }
    case 'json_stringify':
      return typeof value === 'string' ? value : JSON.stringify(value);
    default:
      return value;
  }
}

export function interpolateTemplate(
  template: string,
  payload: unknown,
  extraContext: Record<string, unknown> = {}
): string {
  const now = new Date();
  const siteUrl = process.env.APP_URL || 'https://wordpress.local';
  const builtins: Record<string, string> = {
    timestamp: String(Math.floor(now.getTime() / 1000)),
    date: now.toISOString().slice(0, 10),
    datetime: now.toISOString(),
    request_id: crypto.randomUUID(),
    site_url: siteUrl,
    home_url: siteUrl,
    site_name: 'WP REST API Manager',
    admin_email: 'admin@wordpress.local',
    user_id: '1',
    user_email: 'admin@wordpress.local',
  };

  return template.replace(/\{\{([^}]+)\}\}/g, (_match, rawExpr: string) => {
    const [rawKey, rawModifier] = rawExpr.split('|').map((s) => s.trim());
    const key = rawKey;
    let resolved: unknown;

    if (key in builtins) {
      resolved = builtins[key];
    } else if (key.startsWith('context.') && key.slice(8) in extraContext) {
      resolved = extraContext[key.slice(8)];
    } else if (key in extraContext) {
      resolved = extraContext[key];
    } else {
      const fromContext = extractJsonPath(extraContext, key);
      resolved = fromContext !== undefined ? fromContext : extractJsonPath(payload, key);
    }

    if (resolved === undefined || resolved === null) return '';

    if (rawModifier) {
      const modMap: Record<string, FieldTransformFn> = {
        upper: 'uppercase',
        uppercase: 'uppercase',
        lower: 'lowercase',
        lowercase: 'lowercase',
        number: 'number',
        bool: 'boolean',
        boolean: 'boolean',
        iso_date: 'iso_date',
        json: 'json_stringify',
      };
      if (modMap[rawModifier]) {
        resolved = applyFieldTransform(resolved, modMap[rawModifier]);
      }
    }

    return typeof resolved === 'object' ? JSON.stringify(resolved) : String(resolved);
  });
}

function setNestedKey(target: Record<string, unknown>, keyPath: string, value: unknown): void {
  const parts = keyPath.split('.').filter(Boolean);
  if (parts.length === 0) return;
  let cursor = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (typeof cursor[part] !== 'object' || cursor[part] === null || Array.isArray(cursor[part])) {
      cursor[part] = {};
    }
    cursor = cursor[part] as Record<string, unknown>;
  }
  cursor[parts[parts.length - 1]] = value;
}

function buildPresetOutput(
  presetKey: PresetKey,
  rawPayload: unknown
): { title: string; data: Record<string, unknown>; meta: Record<string, string | number | boolean> } {
  const raw = (typeof rawPayload === 'object' && rawPayload !== null ? rawPayload : {}) as Record<
    string,
    unknown
  >;

  switch (presetKey) {
    case 'stripe_payment': {
      const obj = (extractJsonPath(raw, 'data.object') as Record<string, unknown>) || raw;
      const amountCents = Number(obj.amount ?? obj.amount_received ?? 0);
      const currency = String(obj.currency ?? 'usd').toUpperCase();
      const customerEmail = String(
        obj.receipt_email ?? extractJsonPath(obj, 'customer_details.email') ?? 'unknown@customer.test'
      );
      const chargeId = String(obj.id ?? raw.id ?? `ch_${crypto.randomUUID().slice(0, 8)}`);
      const status = String(obj.status ?? 'succeeded');
      const normalizedAmount = Number((amountCents / 100).toFixed(2));
      return {
        title: `Stripe ${currency} ${normalizedAmount} — ${customerEmail}`,
        data: {
          provider: 'stripe',
          eventType: String(raw.type ?? 'payment_intent.succeeded'),
          transactionId: chargeId,
          customerEmail,
          amount: normalizedAmount,
          currency,
          paymentStatus: status,
          processedAt: new Date().toISOString(),
        },
        meta: {
          wpam_provider: 'stripe',
          wpam_transaction_id: chargeId,
          wpam_amount: normalizedAmount,
          wpam_currency: currency,
          wpam_customer_email: customerEmail,
        },
      };
    }

    case 'shopify_order': {
      const orderId = String(raw.id ?? raw.order_number ?? crypto.randomUUID().slice(0, 8));
      const orderName = String(raw.name ?? `#${orderId}`);
      const email = String(raw.email ?? extractJsonPath(raw, 'customer.email') ?? 'guest@shop.test');
      const total = Number(raw.total_price ?? 0);
      const currency = String(raw.currency ?? 'USD').toUpperCase();
      const items = Array.isArray(raw.line_items) ? raw.line_items : [];
      return {
        title: `Shopify Order ${orderName} (${currency} ${total})`,
        data: {
          provider: 'shopify',
          orderId,
          orderNumber: orderName,
          customerEmail: email,
          totalPrice: total,
          currency,
          itemCount: items.length,
          financialStatus: String(raw.financial_status ?? 'paid'),
          items: items.map((item: unknown) => {
            const it = (item as Record<string, unknown>) || {};
            return {
              sku: String(it.sku ?? ''),
              title: String(it.title ?? 'Item'),
              quantity: Number(it.quantity ?? 1),
              price: Number(it.price ?? 0),
            };
          }),
        },
        meta: {
          wpam_provider: 'shopify',
          wpam_order_number: orderName,
          wpam_total: total,
          wpam_currency: currency,
          wpam_customer_email: email,
        },
      };
    }

    case 'github_release': {
      const release = (raw.release as Record<string, unknown>) || raw;
      const repo = String(extractJsonPath(raw, 'repository.full_name') ?? 'org/repo');
      const tag = String(release.tag_name ?? 'v1.0.0');
      const author = String(
        extractJsonPath(release, 'author.login') ?? extractJsonPath(raw, 'sender.login') ?? 'ci-bot'
      );
      return {
        title: `Release ${repo} ${tag}`,
        data: {
          provider: 'github',
          repository: repo,
          tagName: tag,
          releaseName: String(release.name ?? tag),
          prerelease: Boolean(release.prerelease ?? false),
          author,
          publishedAt: String(release.published_at ?? new Date().toISOString()),
          htmlUrl: String(release.html_url ?? ''),
        },
        meta: {
          wpam_provider: 'github',
          wpam_repo: repo,
          wpam_tag: tag,
          wpam_author: author,
        },
      };
    }

    case 'hubspot_contact': {
      const props = (raw.properties as Record<string, unknown>) || raw;
      const email = String(props.email ?? 'lead@company.test');
      const fullName = [props.firstname, props.lastname].filter(Boolean).join(' ') || email;
      const company = String(props.company ?? 'Independent');
      return {
        title: `Lead: ${fullName} (${company})`,
        data: {
          provider: 'hubspot',
          contactId: String(raw.objectId ?? raw.id ?? crypto.randomUUID().slice(0, 8)),
          fullName,
          email,
          company,
          lifecycleStage: String(props.lifecyclestage ?? 'lead'),
          capturedAt: new Date().toISOString(),
        },
        meta: {
          wpam_provider: 'hubspot',
          wpam_email: email,
          wpam_company: company,
          wpam_stage: String(props.lifecyclestage ?? 'lead'),
        },
      };
    }

    case 'slack_event': {
      const ev = (raw.event as Record<string, unknown>) || raw;
      const channel = String(ev.channel ?? 'general');
      const user = String(ev.user ?? 'U00000');
      const text = String(ev.text ?? '');
      return {
        title: `Slack #${channel} — ${user}`,
        data: {
          provider: 'slack',
          eventType: String(ev.type ?? 'message'),
          channel,
          user,
          text,
          ts: String(ev.ts ?? Date.now()),
        },
        meta: {
          wpam_provider: 'slack',
          wpam_channel: channel,
          wpam_user: user,
        },
      };
    }
  }
}

export const PRESET_SAMPLE_PAYLOADS: Record<PresetKey, Record<string, unknown>> = {
  stripe_payment: {
    id: 'evt_3Q9xK2LkdIwHu7ix',
    type: 'payment_intent.succeeded',
    data: {
      object: {
        id: 'pi_3Q9xK2LkdIwHu7ix',
        amount: 14900,
        currency: 'usd',
        status: 'succeeded',
        receipt_email: 'billing@acme-studio.io',
      },
    },
  },
  shopify_order: {
    id: 820982911946154500,
    name: '#1048',
    email: 'elena.vance@nordicgoods.co',
    total_price: '284.50',
    currency: 'EUR',
    financial_status: 'paid',
    line_items: [
      { sku: 'WP-PRO-01', title: 'Enterprise License', quantity: 1, price: '240.00' },
      { sku: 'WP-SUP-02', title: 'Priority SLA Addon', quantity: 1, price: '44.50' },
    ],
  },
  github_release: {
    action: 'published',
    repository: { full_name: 'clarity-wp/rest-api-manager' },
    release: {
      tag_name: 'v2.4.0',
      name: 'v2.4.0 — Transform Engine & Retry Queue',
      prerelease: false,
      published_at: '2026-12-02T11:30:00Z',
      html_url: 'https://github.com/clarity-wp/rest-api-manager/releases/tag/v2.4.0',
      author: { login: 'rihards-dev' },
    },
  },
  hubspot_contact: {
    objectId: 'hs_948120',
    properties: {
      firstname: 'Marcus',
      lastname: 'Lindqvist',
      email: 'marcus@kestrelops.com',
      company: 'Kestrel Operations',
      lifecyclestage: 'salesqualifiedlead',
    },
  },
  slack_event: {
    type: 'event_callback',
    event: {
      type: 'app_mention',
      channel: 'C04APIOPS',
      user: 'U089DEV',
      text: 'Sync latest CRM leads to WordPress CPT store',
      ts: '1764674400.000200',
    },
  },
};

export function executeTransformRule(
  rule: Pick<
    TransformRule,
    | 'mode'
    | 'presetKey'
    | 'fieldMappings'
    | 'templateJson'
    | 'scriptCode'
    | 'titleTemplate'
    | 'targetCptSlug'
    | 'defaultPostStatus'
  >,
  rawPayload: unknown
): TransformPreviewResult {
  try {
    let transformedPayload: Record<string, unknown> = {};
    let metaFields: Record<string, string | number | boolean> = {};
    let postTitle = '';

    if (rule.mode === 'preset') {
      const presetResult = buildPresetOutput(rule.presetKey, rawPayload);
      transformedPayload = presetResult.data;
      metaFields = presetResult.meta;
      postTitle = rule.titleTemplate?.trim()
        ? interpolateTemplate(rule.titleTemplate, rawPayload, transformedPayload)
        : presetResult.title;
    } else if (rule.mode === 'visual') {
      if (rule.templateJson?.trim()) {
        const renderedTemplate = interpolateTemplate(rule.templateJson, rawPayload, {
          post: {
            type: rule.targetCptSlug || 'wpam_record',
            status: rule.defaultPostStatus || 'publish',
          },
        });
        const parsed = JSON.parse(renderedTemplate);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          transformedPayload = parsed as Record<string, unknown>;
        }
      }

      for (const mapping of rule.fieldMappings) {
        if (!mapping.targetField.trim()) continue;
        const srcExpr = mapping.sourcePath.trim();
        let extracted: unknown;
        if (srcExpr.includes('{{')) {
          extracted = interpolateTemplate(srcExpr, rawPayload, transformedPayload);
        } else {
          extracted = extractJsonPath(rawPayload, srcExpr);
        }

        const fallback = mapping.defaultValue.includes('{{')
          ? interpolateTemplate(mapping.defaultValue, rawPayload, transformedPayload)
          : mapping.defaultValue;

        const candidate =
          extracted !== undefined && extracted !== null && extracted !== ''
            ? extracted
            : fallback;
        const finalVal = applyFieldTransform(candidate, mapping.transformFn);
        setNestedKey(transformedPayload, mapping.targetField.trim(), finalVal);
        if (
          typeof finalVal === 'string' ||
          typeof finalVal === 'number' ||
          typeof finalVal === 'boolean'
        ) {
          metaFields[`wpam_${mapping.targetField.trim().replace(/\./g, '_')}`] = finalVal;
        }
      }

      postTitle = rule.titleTemplate?.trim()
        ? interpolateTemplate(rule.titleTemplate, rawPayload, {
            ...transformedPayload,
            post: { type: rule.targetCptSlug || 'wpam_record' },
          })
        : `Mapped ${rule.targetCptSlug} (${new Date().toISOString().slice(0, 16)})`;
    } else if (rule.mode === 'script') {
      const clonedInput = JSON.parse(JSON.stringify(rawPayload ?? {}));
      const sandbox = {
        input: clonedInput,
        helpers: {
          getPath: (path: string) => extractJsonPath(clonedInput, path),
          mergeTags: (tpl: string) => interpolateTemplate(tpl, clonedInput),
          nowIso: () => new Date().toISOString(),
        },
        result: null as unknown,
      };
      const context = vm.createContext(sandbox, {
        codeGeneration: { strings: false, wasm: false },
      });
      const wrappedCode = `
        "use strict";
        function transform(payload, helpers) {
          ${rule.scriptCode}
        }
        result = transform(input, helpers);
      `;
      vm.runInContext(wrappedCode, context, { timeout: 250 });

      const out = context.result;
      if (!out || typeof out !== 'object' || Array.isArray(out)) {
        throw new Error('Transform script must return a plain JSON object.');
      }
      const outObj = out as Record<string, unknown>;
      if (typeof outObj.postTitle === 'string' && outObj.postTitle.trim()) {
        postTitle = outObj.postTitle.trim();
      }
      if (outObj.meta && typeof outObj.meta === 'object' && !Array.isArray(outObj.meta)) {
        for (const [k, v] of Object.entries(outObj.meta as Record<string, unknown>)) {
          if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            metaFields[k] = v;
          }
        }
      }
      transformedPayload =
        outObj.data && typeof outObj.data === 'object' && !Array.isArray(outObj.data)
          ? (outObj.data as Record<string, unknown>)
          : outObj;

      if (!postTitle) {
        postTitle = rule.titleTemplate?.trim()
          ? interpolateTemplate(rule.titleTemplate, rawPayload, transformedPayload)
          : `Scripted ${rule.targetCptSlug} (${new Date().toISOString().slice(0, 16)})`;
      }
    }

    return {
      success: true,
      postTitle: postTitle || `${rule.targetCptSlug} Record`,
      postType: rule.targetCptSlug || 'wpam_record',
      postStatus: rule.defaultPostStatus || 'publish',
      transformedPayload,
      metaFields,
    };
  } catch (err) {
    return {
      success: false,
      postTitle: '',
      postType: rule.targetCptSlug || 'wpam_record',
      postStatus: rule.defaultPostStatus || 'publish',
      transformedPayload: {},
      metaFields: {},
      error: err instanceof Error ? err.message : 'Transform execution failed.',
    };
  }
}
