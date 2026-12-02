export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type AuthType = 'bearer_token' | 'hmac_sha256' | 'wp_capability' | 'none';

export type TransformMode = 'visual' | 'script' | 'preset';

export type PresetKey =
  | 'stripe_payment'
  | 'shopify_order'
  | 'github_release'
  | 'hubspot_contact'
  | 'slack_event';

export type FieldTransformFn =
  | 'none'
  | 'uppercase'
  | 'lowercase'
  | 'number'
  | 'boolean'
  | 'iso_date'
  | 'json_stringify';

export type TokenScope = 'ingest' | 'read_cpt' | 'dispatch' | 'admin';

export interface CorsPolicy {
  enabled: boolean;
  allowedOrigins: string[];
  allowedMethods: HttpMethod[];
  allowedHeaders: string[];
  allowCredentials: boolean;
  maxAgeSeconds: number;
}

export interface AuthSchemaField {
  name: string;
  location: 'header' | 'body' | 'query';
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  required: boolean;
  description?: string;
}

export interface EndpointConfig {
  id: string;
  name: string;
  namespace: string;
  route: string;
  methods: HttpMethod[];
  authType: AuthType;
  requiredCapability?: string;
  hmacHeader?: string;
  hmacSecret?: string;
  authSchema: AuthSchemaField[];
  corsPolicy: CorsPolicy;
  rateLimitPerMin: number;
  cacheEnabled: boolean;
  cacheTtlSeconds: number;
  transformId: string | null;
  targetCpt: string;
  autoDispatchWebhookIds: string[];
  status: 'active' | 'inactive';
  hitCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AccessToken {
  id: string;
  label: string;
  tokenPrefix: string;
  tokenHash: string;
  scopes: TokenScope[];
  allowedEndpointIds: string[];
  expiresAt: string | null;
  lastUsedAt: string | null;
  revoked: boolean;
  createdAt: string;
}

export interface IngestedRequest {
  id: string;
  endpointId: string | null;
  endpointName: string;
  method: HttpMethod | string;
  path: string;
  headers: Record<string, string>;
  query: Record<string, string>;
  rawBody: unknown;
  ipAddress: string;
  authStatus: 'authenticated' | 'unauthorized' | 'public' | 'schema_error' | 'rate_limited';
  statusCode: number;
  latencyMs: number;
  transformStatus: 'pending' | 'transformed' | 'failed' | 'skipped';
  cptRecordId: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface VisualFieldMapping {
  id: string;
  sourcePath: string;
  targetField: string;
  transformFn: FieldTransformFn;
  defaultValue: string;
}

export interface TransformRule {
  id: string;
  name: string;
  description: string;
  mode: TransformMode;
  presetKey: PresetKey;
  fieldMappings: VisualFieldMapping[];
  templateJson: string;
  scriptCode: string;
  titleTemplate: string;
  targetCptSlug: string;
  defaultPostStatus: 'publish' | 'draft' | 'pending';
  createdAt: string;
  updatedAt: string;
}

export interface CptEntry {
  id: string;
  wpPostId: number;
  postType: string;
  postTitle: string;
  postStatus: 'publish' | 'draft' | 'pending';
  sourceRequestId: string | null;
  transformId: string | null;
  transformedPayload: Record<string, unknown>;
  metaFields: Record<string, string | number | boolean>;
  createdAt: string;
  updatedAt: string;
}

export interface WebhookTarget {
  id: string;
  name: string;
  url: string;
  method: 'POST' | 'PUT' | 'PATCH';
  secret: string;
  headers: Record<string, string>;
  payloadTemplate: string;
  maxRetries: number;
  timeoutMs: number;
  status: 'active' | 'inactive';
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  webhookId: string;
  webhookName: string;
  cptEntryId: string | null;
  targetUrl: string;
  method: string;
  requestHeaders: Record<string, string>;
  requestPayload: unknown;
  status: 'delivered' | 'retrying' | 'failed';
  responseCode: number | null;
  responseBody: string | null;
  attemptCount: number;
  maxRetries: number;
  nextRetryAt: string | null;
  latencyMs: number | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TargetSiteSettings {
  mode: 'local_runtime' | 'remote_wordpress';
  remoteSiteUrl: string;
  remoteUsername: string;
  hasRemoteAppPassword: boolean;
  defaultCorsOrigins: string[];
  logRetentionDays: number;
}

export interface AnalyticsSummary {
  totalRequests: number;
  authenticatedRequests: number;
  unauthorizedRequests: number;
  authPassRate: number;
  avgLatencyMs: number;
  totalCptEntries: number;
  totalDeliveries: number;
  successfulDeliveries: number;
  retryingDeliveries: number;
  failedDeliveries: number;
  deliverySuccessRate: number;
  requestsByEndpoint: Array<{
    endpointId: string;
    name: string;
    route: string;
    hits: number;
  }>;
  statusDistribution: Array<{
    bucket: string;
    count: number;
  }>;
  cptBreakdown: Array<{
    postType: string;
    count: number;
  }>;
}

export interface PluginFileSpec {
  path: string;
  category: 'bootstrap' | 'engine' | 'includes' | 'rest' | 'backend' | 'cli' | 'config';
  description: string;
  content: string;
}

export interface TransformPreviewResult {
  success: boolean;
  postTitle: string;
  postType: string;
  postStatus: 'publish' | 'draft' | 'pending';
  transformedPayload: Record<string, unknown>;
  metaFields: Record<string, string | number | boolean>;
  error?: string;
}
