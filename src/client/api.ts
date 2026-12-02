import type {
  AccessToken,
  AnalyticsSummary,
  CptEntry,
  EndpointConfig,
  IngestedRequest,
  PluginFileSpec,
  PresetKey,
  TargetSiteSettings,
  TransformPreviewResult,
  TransformRule,
  WebhookDelivery,
  WebhookTarget,
} from '../shared/types.ts';

export interface AdminStatePayload {
  endpoints: EndpointConfig[];
  tokens: Array<Omit<AccessToken, 'tokenHash'>>;
  requests: IngestedRequest[];
  transforms: TransformRule[];
  cptEntries: CptEntry[];
  webhooks: WebhookTarget[];
  deliveries: WebhookDelivery[];
  settings: TargetSiteSettings;
  analytics: AnalyticsSummary;
  presetSamples: Record<PresetKey, Record<string, unknown>>;
}

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string; message?: string }).error || (data as { message?: string }).message || `HTTP ${res.status}`);
  }
  return data as T;
}

export const adminApi = {
  getState: () => requestJson<AdminStatePayload>('/api/admin/state'),

  createEndpoint: (payload: Partial<EndpointConfig>) =>
    requestJson<EndpointConfig>('/api/admin/endpoints', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateEndpoint: (id: string, payload: Partial<EndpointConfig>) =>
    requestJson<EndpointConfig>(`/api/admin/endpoints/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteEndpoint: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/endpoints/${id}`, { method: 'DELETE' }),

  createToken: (payload: {
    label: string;
    scopes: string[];
    allowedEndpointIds: string[];
    expiresInDays: number | null;
  }) =>
    requestJson<{ token: Omit<AccessToken, 'tokenHash'>; rawToken: string }>('/api/admin/tokens', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  toggleRevokeToken: (id: string) =>
    requestJson<{ ok: boolean; revoked: boolean }>(`/api/admin/tokens/${id}/revoke`, {
      method: 'POST',
    }),

  deleteToken: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/tokens/${id}`, { method: 'DELETE' }),

  previewTransform: (rule: TransformRule, samplePayload: unknown) =>
    requestJson<TransformPreviewResult>('/api/admin/transforms/preview', {
      method: 'POST',
      body: JSON.stringify({ rule, samplePayload }),
    }),

  createTransform: (payload: Partial<TransformRule>) =>
    requestJson<TransformRule>('/api/admin/transforms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTransform: (id: string, payload: Partial<TransformRule>) =>
    requestJson<TransformRule>(`/api/admin/transforms/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteTransform: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/transforms/${id}`, { method: 'DELETE' }),

  transformRequestToCpt: (requestId: string, transformId: string) =>
    requestJson<CptEntry>(`/api/admin/requests/${requestId}/transform`, {
      method: 'POST',
      body: JSON.stringify({ transformId }),
    }),

  dispatchCptEntry: (cptId: string, webhookId: string) =>
    requestJson<WebhookDelivery>(`/api/admin/cpt-entries/${cptId}/dispatch`, {
      method: 'POST',
      body: JSON.stringify({ webhookId }),
    }),

  deleteCptEntry: (cptId: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/cpt-entries/${cptId}`, { method: 'DELETE' }),

  createWebhook: (payload: Partial<WebhookTarget>) =>
    requestJson<WebhookTarget>('/api/admin/webhooks', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWebhook: (id: string, payload: Partial<WebhookTarget>) =>
    requestJson<WebhookTarget>(`/api/admin/webhooks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteWebhook: (id: string) =>
    requestJson<{ ok: boolean }>(`/api/admin/webhooks/${id}`, { method: 'DELETE' }),

  testWebhook: (id: string) =>
    requestJson<WebhookDelivery>(`/api/admin/webhooks/${id}/test`, { method: 'POST' }),

  retryDelivery: (id: string) =>
    requestJson<WebhookDelivery>(`/api/admin/deliveries/${id}/retry`, { method: 'POST' }),

  getPluginFiles: () => requestJson<{ files: PluginFileSpec[] }>('/api/admin/plugin/files'),

  updateSettings: (payload: Partial<TargetSiteSettings>) =>
    requestJson<TargetSiteSettings>('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testRemoteSite: (siteUrl: string) =>
    requestJson<{ ok: boolean; status: number; endpoint: string; message: string }>(
      '/api/admin/settings/test-remote',
      {
        method: 'POST',
        body: JSON.stringify({ siteUrl }),
      }
    ),

  cleanupLogs: (olderThanDays: number) =>
    requestJson<{ removedRequests: number; removedDeliveries: number }>(
      '/api/admin/settings/cleanup-logs',
      {
        method: 'POST',
        body: JSON.stringify({ olderThanDays }),
      }
    ),

  resetSeed: () =>
    requestJson<{ ok: boolean }>('/api/admin/settings/reset-seed', { method: 'POST' }),
};
