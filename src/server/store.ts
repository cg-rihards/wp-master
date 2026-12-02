import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccessToken,
  CptEntry,
  EndpointConfig,
  IngestedRequest,
  TargetSiteSettings,
  TransformRule,
  WebhookDelivery,
  WebhookTarget,
} from '../shared/types.ts';

export interface StoreState {
  endpoints: EndpointConfig[];
  tokens: AccessToken[];
  requests: IngestedRequest[];
  transforms: TransformRule[];
  cptEntries: CptEntry[];
  webhooks: WebhookTarget[];
  deliveries: WebhookDelivery[];
  settings: TargetSiteSettings;
  nextWpPostId: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'wpam-store.json');

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateScopedToken(): { raw: string; prefix: string; hash: string } {
  const random = crypto.randomBytes(24).toString('base64url');
  const raw = `wpam_live_${random}`;
  return {
    raw,
    prefix: raw.slice(0, 16),
    hash: hashToken(raw),
  };
}

function createSeedState(): StoreState {
  const now = Date.now();
  const iso = (offsetMs: number) => new Date(now + offsetMs).toISOString();

  const stripeTransformId = 'tr_stripe_order';
  const leadTransformId = 'tr_crm_lead';
  const githubTransformId = 'tr_github_release';

  const epStripeId = 'ep_stripe_ingest';
  const epLeadId = 'ep_lead_capture';
  const epGithubId = 'ep_github_sync';

  const whAccountingId = 'wh_accounting_sync';
  const whSlackOpsId = 'wh_slack_ops';

  return {
    nextWpPostId: 104,
    endpoints: [
      {
        id: epStripeId,
        name: 'Stripe Payment Ingest',
        namespace: 'wpam/v1',
        route: '/ingest/stripe',
        methods: ['POST'],
        authType: 'bearer_token',
        authSchema: [
          { name: 'id', location: 'body', type: 'string', required: true, description: 'Stripe event ID' },
          { name: 'type', location: 'body', type: 'string', required: true, description: 'Event type' },
          { name: 'data', location: 'body', type: 'object', required: true, description: 'Event payload object' },
        ],
        corsPolicy: {
          enabled: true,
          allowedOrigins: ['https://dashboard.stripe.com', 'https://app.claritygrowth.co.uk'],
          allowedMethods: ['POST'],
          allowedHeaders: ['Authorization', 'Content-Type', 'X-WPAM-Signature'],
          allowCredentials: false,
          maxAgeSeconds: 3600,
        },
        rateLimitPerMin: 120,
        cacheEnabled: false,
        cacheTtlSeconds: 0,
        transformId: stripeTransformId,
        targetCpt: 'wpam_order',
        autoDispatchWebhookIds: [whAccountingId],
        status: 'active',
        hitCount: 2,
        createdAt: iso(-86400000 * 3),
        updatedAt: iso(-3600000 * 4),
      },
      {
        id: epLeadId,
        name: 'CRM Lead Capture',
        namespace: 'wpam/v1',
        route: '/leads/capture',
        methods: ['POST', 'PUT'],
        authType: 'bearer_token',
        authSchema: [
          { name: 'email', location: 'body', type: 'string', required: true, description: 'Lead email address' },
          { name: 'fullName', location: 'body', type: 'string', required: true, description: 'Contact full name' },
          { name: 'company', location: 'body', type: 'string', required: false, description: 'Company name' },
        ],
        corsPolicy: {
          enabled: true,
          allowedOrigins: ['https://forms.claritygrowth.co.uk'],
          allowedMethods: ['POST', 'PUT'],
          allowedHeaders: ['Authorization', 'Content-Type'],
          allowCredentials: false,
          maxAgeSeconds: 1800,
        },
        rateLimitPerMin: 60,
        cacheEnabled: false,
        cacheTtlSeconds: 0,
        transformId: leadTransformId,
        targetCpt: 'wpam_lead',
        autoDispatchWebhookIds: [whSlackOpsId],
        status: 'active',
        hitCount: 1,
        createdAt: iso(-86400000 * 2),
        updatedAt: iso(-3600000 * 2),
      },
      {
        id: epGithubId,
        name: 'GitHub Release Sync',
        namespace: 'wpam/v1',
        route: '/webhooks/github',
        methods: ['POST'],
        authType: 'none',
        authSchema: [
          { name: 'repository', location: 'body', type: 'object', required: true, description: 'Repository metadata' },
          { name: 'release', location: 'body', type: 'object', required: true, description: 'Release payload' },
        ],
        corsPolicy: {
          enabled: true,
          allowedOrigins: ['https://github.com'],
          allowedMethods: ['POST'],
          allowedHeaders: ['Content-Type', 'X-GitHub-Event'],
          allowCredentials: false,
          maxAgeSeconds: 3600,
        },
        rateLimitPerMin: 30,
        cacheEnabled: true,
        cacheTtlSeconds: 300,
        transformId: githubTransformId,
        targetCpt: 'wpam_event',
        autoDispatchWebhookIds: [],
        status: 'active',
        hitCount: 1,
        createdAt: iso(-86400000),
        updatedAt: iso(-3600000),
      },
    ],
    tokens: [
      {
        id: 'tok_crm_production',
        label: 'Production CRM Ingestion',
        tokenPrefix: 'wpam_live_9kP4mR',
        tokenHash: hashToken('seed_placeholder_only_not_used_for_auth_demo'),
        scopes: ['ingest', 'read_cpt', 'dispatch'],
        allowedEndpointIds: [epStripeId, epLeadId],
        expiresAt: iso(86400000 * 90),
        lastUsedAt: iso(-1800000),
        revoked: false,
        createdAt: iso(-86400000 * 5),
      },
    ],
    transforms: [
      {
        id: stripeTransformId,
        name: 'Stripe Event -> WPAM Order CPT',
        description: 'Normalizes Stripe payment_intent payloads into clean wpam_order CPT JSON.',
        mode: 'preset',
        presetKey: 'stripe_payment',
        fieldMappings: [],
        templateJson: '',
        scriptCode: '',
        titleTemplate: '',
        targetCptSlug: 'wpam_order',
        defaultPostStatus: 'publish',
        createdAt: iso(-86400000 * 3),
        updatedAt: iso(-3600000 * 4),
      },
      {
        id: leadTransformId,
        name: 'CRM Lead Visual Mapper',
        description: 'Maps inbound form fields with case normalization and source tagging into wpam_lead.',
        mode: 'visual',
        presetKey: 'hubspot_contact',
        fieldMappings: [
          {
            id: 'map_1',
            sourcePath: '$.email',
            targetField: 'contact.email',
            transformFn: 'lowercase',
            defaultValue: '',
          },
          {
            id: 'map_2',
            sourcePath: '$.fullName',
            targetField: 'contact.name',
            transformFn: 'none',
            defaultValue: 'Unnamed Lead',
          },
          {
            id: 'map_3',
            sourcePath: '$.company',
            targetField: 'contact.company',
            transformFn: 'none',
            defaultValue: 'Independent',
          },
          {
            id: 'map_4',
            sourcePath: '$.score',
            targetField: 'qualification.score',
            transformFn: 'number',
            defaultValue: '50',
          },
        ],
        templateJson: '{\n  "pipeline": "inbound_rest",\n  "ingestedAt": "{{datetime}}"\n}',
        scriptCode: '',
        titleTemplate: 'Lead: {{fullName}} ({{company}})',
        targetCptSlug: 'wpam_lead',
        defaultPostStatus: 'publish',
        createdAt: iso(-86400000 * 2),
        updatedAt: iso(-3600000 * 2),
      },
      {
        id: githubTransformId,
        name: 'GitHub Release JS Transformer',
        description: 'Custom JS transform script extracting tag, author, and changelog summary into wpam_event.',
        mode: 'script',
        presetKey: 'github_release',
        fieldMappings: [],
        templateJson: '',
        scriptCode: `const repo = payload.repository?.full_name || 'unknown/repo';
const rel = payload.release || {};
return {
  postTitle: \`Release \${repo} \${rel.tag_name || 'v0.0.0'}\`,
  meta: {
    wpam_repo: repo,
    wpam_tag: rel.tag_name || 'v0.0.0',
    wpam_prerelease: Boolean(rel.prerelease)
  },
  data: {
    source: 'github',
    repository: repo,
    tag: rel.tag_name || 'v0.0.0',
    author: rel.author?.login || 'automation',
    publishedAt: rel.published_at || helpers.nowIso(),
    url: rel.html_url || ''
  }
};`,
        titleTemplate: '',
        targetCptSlug: 'wpam_event',
        defaultPostStatus: 'publish',
        createdAt: iso(-86400000),
        updatedAt: iso(-3600000),
      },
    ],
    requests: [
      {
        id: 'req_seed_1',
        endpointId: epStripeId,
        endpointName: 'Stripe Payment Ingest',
        method: 'POST',
        path: '/wp-json/wpam/v1/ingest/stripe',
        headers: {
          'content-type': 'application/json',
          'user-agent': 'Stripe/1.0 (+https://stripe.com/docs/webhooks)',
        },
        query: {},
        rawBody: {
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
        ipAddress: '54.187.205.235',
        authStatus: 'authenticated',
        statusCode: 201,
        latencyMs: 18,
        transformStatus: 'transformed',
        cptRecordId: 'cpt_101',
        errorMessage: null,
        createdAt: iso(-7200000),
      },
      {
        id: 'req_seed_2',
        endpointId: epLeadId,
        endpointName: 'CRM Lead Capture',
        method: 'POST',
        path: '/wp-json/wpam/v1/leads/capture',
        headers: {
          'content-type': 'application/json',
          origin: 'https://forms.claritygrowth.co.uk',
        },
        query: { source: 'pricing_page' },
        rawBody: {
          email: 'Elena.Rostova@HeliosBio.eu',
          fullName: 'Elena Rostova',
          company: 'Helios BioLabs',
          score: 88,
        },
        ipAddress: '185.199.108.153',
        authStatus: 'authenticated',
        statusCode: 201,
        latencyMs: 14,
        transformStatus: 'transformed',
        cptRecordId: 'cpt_102',
        errorMessage: null,
        createdAt: iso(-3600000),
      },
      {
        id: 'req_seed_3',
        endpointId: epStripeId,
        endpointName: 'Stripe Payment Ingest',
        method: 'POST',
        path: '/wp-json/wpam/v1/ingest/stripe',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody: { test: true },
        ipAddress: '198.51.100.44',
        authStatus: 'unauthorized',
        statusCode: 401,
        latencyMs: 3,
        transformStatus: 'skipped',
        cptRecordId: null,
        errorMessage: 'Missing or invalid Bearer access token.',
        createdAt: iso(-1800000),
      },
      {
        id: 'req_seed_4',
        endpointId: epGithubId,
        endpointName: 'GitHub Release Sync',
        method: 'POST',
        path: '/wp-json/wpam/v1/webhooks/github',
        headers: {
          'content-type': 'application/json',
          'x-github-event': 'release',
        },
        query: {},
        rawBody: {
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
        ipAddress: '140.82.115.10',
        authStatus: 'public',
        statusCode: 201,
        latencyMs: 11,
        transformStatus: 'transformed',
        cptRecordId: 'cpt_103',
        errorMessage: null,
        createdAt: iso(-900000),
      },
    ],
    cptEntries: [
      {
        id: 'cpt_101',
        wpPostId: 101,
        postType: 'wpam_order',
        postTitle: 'Stripe USD 149 — billing@acme-studio.io',
        postStatus: 'publish',
        sourceRequestId: 'req_seed_1',
        transformId: stripeTransformId,
        transformedPayload: {
          provider: 'stripe',
          eventType: 'payment_intent.succeeded',
          transactionId: 'pi_3Q9xK2LkdIwHu7ix',
          customerEmail: 'billing@acme-studio.io',
          amount: 149,
          currency: 'USD',
          paymentStatus: 'succeeded',
          processedAt: iso(-7200000),
        },
        metaFields: {
          wpam_provider: 'stripe',
          wpam_transaction_id: 'pi_3Q9xK2LkdIwHu7ix',
          wpam_amount: 149,
          wpam_currency: 'USD',
          wpam_customer_email: 'billing@acme-studio.io',
        },
        createdAt: iso(-7200000),
        updatedAt: iso(-7200000),
      },
      {
        id: 'cpt_102',
        wpPostId: 102,
        postType: 'wpam_lead',
        postTitle: 'Lead: Elena Rostova (Helios BioLabs)',
        postStatus: 'publish',
        sourceRequestId: 'req_seed_2',
        transformId: leadTransformId,
        transformedPayload: {
          pipeline: 'inbound_rest',
          ingestedAt: iso(-3600000),
          contact: {
            email: 'elena.rostova@heliosbiolabs.eu',
            name: 'Elena Rostova',
            company: 'Helios BioLabs',
          },
          qualification: {
            score: 88,
          },
        },
        metaFields: {
          wpam_contact_email: 'elena.rostova@heliosbiolabs.eu',
          wpam_contact_name: 'Elena Rostova',
          wpam_contact_company: 'Helios BioLabs',
          wpam_qualification_score: 88,
        },
        createdAt: iso(-3600000),
        updatedAt: iso(-3600000),
      },
      {
        id: 'cpt_103',
        wpPostId: 103,
        postType: 'wpam_event',
        postTitle: 'Release clarity-wp/rest-api-manager v2.4.0',
        postStatus: 'publish',
        sourceRequestId: 'req_seed_4',
        transformId: githubTransformId,
        transformedPayload: {
          source: 'github',
          repository: 'clarity-wp/rest-api-manager',
          tag: 'v2.4.0',
          author: 'rihards-dev',
          publishedAt: '2026-12-02T11:30:00Z',
          url: 'https://github.com/clarity-wp/rest-api-manager/releases/tag/v2.4.0',
        },
        metaFields: {
          wpam_repo: 'clarity-wp/rest-api-manager',
          wpam_tag: 'v2.4.0',
          wpam_prerelease: false,
        },
        createdAt: iso(-900000),
        updatedAt: iso(-900000),
      },
    ],
    webhooks: [
      {
        id: whAccountingId,
        name: 'Accounting Ledger Sink (Sandbox Echo)',
        url: 'sandbox://echo',
        method: 'POST',
        secret: 'whsec_accounting_demo_signing_key',
        headers: { 'X-Source-System': 'WP-REST-API-Manager' },
        payloadTemplate: '',
        maxRetries: 3,
        timeoutMs: 5000,
        status: 'active',
        createdAt: iso(-86400000 * 3),
      },
      {
        id: whSlackOpsId,
        name: 'Ops Alert Webhook (Retry Demo Sink)',
        url: 'sandbox://echo-fail',
        method: 'POST',
        secret: 'whsec_ops_retry_signing_key',
        headers: { 'X-Channel': 'api-ops' },
        payloadTemplate: '',
        maxRetries: 3,
        timeoutMs: 5000,
        status: 'active',
        createdAt: iso(-86400000 * 2),
      },
    ],
    deliveries: [
      {
        id: 'del_seed_1',
        webhookId: whAccountingId,
        webhookName: 'Accounting Ledger Sink (Sandbox Echo)',
        cptEntryId: 'cpt_101',
        targetUrl: 'sandbox://echo',
        method: 'POST',
        requestHeaders: {
          'Content-Type': 'application/json',
          'X-WPAM-Signature': 'sha256=89f0c2e41d73b8a2f7e4d12c09a12b...',
        },
        requestPayload: {
          postId: 101,
          postType: 'wpam_order',
          postTitle: 'Stripe USD 149 — billing@acme-studio.io',
          data: { transactionId: 'pi_3Q9xK2LkdIwHu7ix', amount: 149, currency: 'USD' },
        },
        status: 'delivered',
        responseCode: 200,
        responseBody: '{"ok":true,"receivedAt":"2026-12-02T10:46:00Z"}',
        attemptCount: 1,
        maxRetries: 3,
        nextRetryAt: null,
        latencyMs: 24,
        errorMessage: null,
        createdAt: iso(-7195000),
        updatedAt: iso(-7195000),
      },
      {
        id: 'del_seed_2',
        webhookId: whSlackOpsId,
        webhookName: 'Ops Alert Webhook (Retry Demo Sink)',
        cptEntryId: 'cpt_102',
        targetUrl: 'sandbox://echo-fail',
        method: 'POST',
        requestHeaders: { 'Content-Type': 'application/json' },
        requestPayload: {
          postId: 102,
          postType: 'wpam_lead',
          postTitle: 'Lead: Elena Rostova (Helios BioLabs)',
        },
        status: 'failed',
        responseCode: 503,
        responseBody: '{"error":"Upstream temporary unavailable"}',
        attemptCount: 3,
        maxRetries: 3,
        nextRetryAt: null,
        latencyMs: 41,
        errorMessage: 'Max retry attempts (3) exhausted after HTTP 503.',
        createdAt: iso(-3590000),
        updatedAt: iso(-3500000),
      },
    ],
    settings: {
      mode: 'local_runtime',
      remoteSiteUrl: '',
      remoteUsername: '',
      hasRemoteAppPassword: false,
      defaultCorsOrigins: ['https://app.claritygrowth.co.uk'],
      logRetentionDays: 30,
    },
  };
}

let cachedStore: StoreState | null = null;

export function getStore(): StoreState {
  if (cachedStore) return cachedStore;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      cachedStore = JSON.parse(raw) as StoreState;
      return cachedStore;
    }
  } catch (err) {
    console.error('Failed to load store file, recreating seed state:', err);
  }
  cachedStore = createSeedState();
  saveStore(cachedStore);
  return cachedStore;
}

export function saveStore(state: StoreState): void {
  cachedStore = state;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function resetStore(): StoreState {
  const fresh = createSeedState();
  saveStore(fresh);
  return fresh;
}
