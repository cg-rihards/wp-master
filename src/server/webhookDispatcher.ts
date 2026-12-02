import crypto from 'node:crypto';
import type { CptEntry, WebhookDelivery, WebhookTarget } from '../shared/types.ts';
import { validateOutboundUrl } from './ssrfGuard.ts';
import { getStore, saveStore } from './store.ts';
import { interpolateTemplate } from './transformEngine.ts';

function computeRetryDelayMs(attemptNumber: number): number {
  // Exponential backoff: 10s -> 30s -> 90s
  return Math.min(90000, 10000 * Math.pow(3, Math.max(0, attemptNumber - 1)));
}

function buildWebhookPayload(webhook: WebhookTarget, cptEntry: CptEntry | null, customPayload?: unknown): unknown {
  if (customPayload !== undefined) {
    return customPayload;
  }
  const basePayload = cptEntry
    ? {
        postId: cptEntry.wpPostId,
        postType: cptEntry.postType,
        postTitle: cptEntry.postTitle,
        postStatus: cptEntry.postStatus,
        meta: cptEntry.metaFields,
        data: cptEntry.transformedPayload,
        createdAt: cptEntry.createdAt,
      }
    : {
        event: 'wpam.manual_test',
        timestamp: new Date().toISOString(),
      };

  if (webhook.payloadTemplate?.trim()) {
    try {
      const rendered = interpolateTemplate(webhook.payloadTemplate, basePayload, {
        post_id: cptEntry?.wpPostId ?? 0,
        post_type: cptEntry?.postType ?? 'wpam_event',
        post_title: cptEntry?.postTitle ?? 'Manual Test',
        post: {
          id: cptEntry?.wpPostId ?? 0,
          type: cptEntry?.postType ?? 'wpam_event',
          title: cptEntry?.postTitle ?? 'Manual Test',
          status: cptEntry?.postStatus ?? 'publish',
        },
      });
      return JSON.parse(rendered);
    } catch {
      return basePayload;
    }
  }
  return basePayload;
}

async function performHttpDelivery(
  webhook: WebhookTarget,
  payload: unknown
): Promise<{
  ok: boolean;
  statusCode: number | null;
  responseBody: string;
  latencyMs: number;
  errorMessage: string | null;
  signedHeaders: Record<string, string>;
}> {
  const urlCheck = validateOutboundUrl(webhook.url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return {
      ok: false,
      statusCode: null,
      responseBody: '',
      latencyMs: 0,
      errorMessage: urlCheck.error || 'Blocked outbound URL.',
      signedHeaders: {},
    };
  }

  const bodyStr = JSON.stringify(payload);
  const signature = webhook.secret
    ? `sha256=${crypto.createHmac('sha256', webhook.secret).update(bodyStr).digest('hex')}`
    : '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'WP-REST-API-Manager/2.4',
    ...webhook.headers,
  };
  if (signature) {
    headers['X-WPAM-Signature'] = signature;
  }

  const startedAt = Date.now();

  if (urlCheck.isInternalEcho) {
    const latency = 15 + Math.floor(Math.random() * 25);
    if (urlCheck.normalizedUrl === 'sandbox://echo-fail') {
      return {
        ok: false,
        statusCode: 503,
        responseBody: '{"error":"Upstream temporary unavailable (sandbox echo-fail)"}',
        latencyMs: latency,
        errorMessage: 'HTTP 503 from sandbox://echo-fail',
        signedHeaders: headers,
      };
    }
    return {
      ok: true,
      statusCode: 200,
      responseBody: JSON.stringify({
        ok: true,
        sink: 'sandbox://echo',
        receivedAt: new Date().toISOString(),
        signatureVerified: Boolean(signature),
      }),
      latencyMs: latency,
      errorMessage: null,
      signedHeaders: headers,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, webhook.timeoutMs || 5000));
  try {
    const response = await fetch(urlCheck.normalizedUrl, {
      method: webhook.method || 'POST',
      headers,
      body: bodyStr,
      signal: controller.signal,
    });
    const text = await response.text();
    const latencyMs = Date.now() - startedAt;
    if (response.ok) {
      return {
        ok: true,
        statusCode: response.status,
        responseBody: text.slice(0, 4000),
        latencyMs,
        errorMessage: null,
        signedHeaders: headers,
      };
    }
    return {
      ok: false,
      statusCode: response.status,
      responseBody: text.slice(0, 4000),
      latencyMs,
      errorMessage: `Target returned HTTP ${response.status}`,
      signedHeaders: headers,
    };
  } catch (err) {
    return {
      ok: false,
      statusCode: null,
      responseBody: '',
      latencyMs: Date.now() - startedAt,
      errorMessage: err instanceof Error ? err.message : 'Network error during webhook dispatch.',
      signedHeaders: headers,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function dispatchToWebhook(
  webhook: WebhookTarget,
  cptEntry: CptEntry | null,
  customPayload?: unknown
): Promise<WebhookDelivery> {
  const payload = buildWebhookPayload(webhook, cptEntry, customPayload);
  const result = await performHttpDelivery(webhook, payload);
  const nowIso = new Date().toISOString();

  const shouldRetry = !result.ok && webhook.maxRetries > 1;
  const status: WebhookDelivery['status'] = result.ok
    ? 'delivered'
    : shouldRetry
      ? 'retrying'
      : 'failed';

  const nextRetryAt = shouldRetry
    ? new Date(Date.now() + computeRetryDelayMs(1)).toISOString()
    : null;

  const delivery: WebhookDelivery = {
    id: `del_${crypto.randomUUID().slice(0, 10)}`,
    webhookId: webhook.id,
    webhookName: webhook.name,
    cptEntryId: cptEntry?.id ?? null,
    targetUrl: webhook.url,
    method: webhook.method,
    requestHeaders: result.signedHeaders,
    requestPayload: payload,
    status,
    responseCode: result.statusCode,
    responseBody: result.responseBody || null,
    attemptCount: 1,
    maxRetries: webhook.maxRetries,
    nextRetryAt,
    latencyMs: result.latencyMs,
    errorMessage: result.errorMessage,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const store = getStore();
  store.deliveries.unshift(delivery);
  if (store.deliveries.length > 250) {
    store.deliveries = store.deliveries.slice(0, 250);
  }
  saveStore(store);

  return delivery;
}

export async function retryDeliveryById(deliveryId: string): Promise<WebhookDelivery | null> {
  const store = getStore();
  const idx = store.deliveries.findIndex((d) => d.id === deliveryId);
  if (idx === -1) return null;

  const existing = store.deliveries[idx];
  const webhook = store.webhooks.find((w) => w.id === existing.webhookId);
  if (!webhook) return null;

  const result = await performHttpDelivery(webhook, existing.requestPayload);
  const nextAttempt = existing.attemptCount + 1;
  const nowIso = new Date().toISOString();

  const hasAttemptsLeft = !result.ok && nextAttempt < existing.maxRetries;
  const newStatus: WebhookDelivery['status'] = result.ok
    ? 'delivered'
    : hasAttemptsLeft
      ? 'retrying'
      : 'failed';

  const updated: WebhookDelivery = {
    ...existing,
    status: newStatus,
    attemptCount: nextAttempt,
    responseCode: result.statusCode,
    responseBody: result.responseBody || null,
    latencyMs: result.latencyMs,
    errorMessage: result.errorMessage,
    nextRetryAt: hasAttemptsLeft
      ? new Date(Date.now() + computeRetryDelayMs(nextAttempt)).toISOString()
      : null,
    updatedAt: nowIso,
  };

  store.deliveries[idx] = updated;
  saveStore(store);
  return updated;
}

let retryWorkerTimer: ReturnType<typeof setInterval> | null = null;

export function startRetryWorker(): void {
  if (retryWorkerTimer) return;
  retryWorkerTimer = setInterval(async () => {
    const store = getStore();
    const nowMs = Date.now();
    const due = store.deliveries.filter(
      (d) =>
        d.status === 'retrying' &&
        d.nextRetryAt !== null &&
        new Date(d.nextRetryAt).getTime() <= nowMs
    );
    for (const item of due) {
      try {
        await retryDeliveryById(item.id);
      } catch (err) {
        console.error('Retry worker error for delivery', item.id, err);
      }
    }
  }, 5000);
}
