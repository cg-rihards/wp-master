import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AnalyticsSummary,
  CptEntry,
  EndpointConfig,
  HttpMethod,
  IngestedRequest,
  TransformRule,
  WebhookTarget,
} from './src/shared/types.ts';
import { buildWordPressPluginFiles, generatePluginZipBuffer } from './src/server/pluginGenerator.ts';
import { validateOutboundUrl } from './src/server/ssrfGuard.ts';
import { generateScopedToken, getStore, hashToken, resetStore, saveStore } from './src/server/store.ts';
import { executeTransformRule, PRESET_SAMPLE_PAYLOADS } from './src/server/transformEngine.ts';
import { dispatchToWebhook, retryDeliveryById, startRetryWorker } from './src/server/webhookDispatcher.ts';

interface RawBodyRequest extends Request {
  rawBodyText?: string;
}

const rateBuckets = new Map<string, { count: number; windowStart: number }>();

function checkRateLimit(endpointId: string, limitPerMin: number): boolean {
  if (!limitPerMin || limitPerMin <= 0) return true;
  const now = Date.now();
  const bucket = rateBuckets.get(endpointId);
  if (!bucket || now - bucket.windowStart >= 60000) {
    rateBuckets.set(endpointId, { count: 1, windowStart: now });
    return true;
  }
  if (bucket.count >= limitPerMin) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function matchRoutePattern(patternRoute: string, actualSubpath: string): boolean {
  const normPattern = '/' + patternRoute.replace(/^\/+|\/+$/g, '');
  const normActual = '/' + actualSubpath.replace(/^\/+|\/+$/g, '');
  if (normPattern === normActual) return true;

  // Support Express-style :param and WP regex (?P<name>...) segments
  const regexStr = normPattern
    .replace(/\(\?P<[^>]+>([^)]+)\)/g, '($1)')
    .replace(/:([a-zA-Z0-9_]+)/g, '([^/]+)');
  try {
    const regex = new RegExp(`^${regexStr}$`);
    return regex.test(normActual);
  } catch {
    return false;
  }
}

function applyEndpointCors(req: Request, res: Response, endpoint: EndpointConfig | undefined): void {
  const origin = req.headers.origin;
  if (!origin || !endpoint?.corsPolicy?.enabled) return;

  const allowed = endpoint.corsPolicy.allowedOrigins || [];
  const isWildcardAllowed = allowed.includes('*') && !endpoint.corsPolicy.allowCredentials;
  const isExplicitlyAllowed = allowed.includes(origin);

  if (isWildcardAllowed || isExplicitlyAllowed) {
    res.setHeader('Access-Control-Allow-Origin', isWildcardAllowed ? '*' : origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader(
      'Access-Control-Allow-Methods',
      (endpoint.corsPolicy.allowedMethods || ['GET', 'POST', 'OPTIONS']).join(', ')
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      (endpoint.corsPolicy.allowedHeaders || ['Authorization', 'Content-Type']).join(', ')
    );
    if (endpoint.corsPolicy.allowCredentials && isExplicitlyAllowed) {
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Access-Control-Max-Age', String(endpoint.corsPolicy.maxAgeSeconds || 3600));
  }
}

function computeAnalytics(): AnalyticsSummary {
  const store = getStore();
  const totalRequests = store.requests.length;
  const authenticatedRequests = store.requests.filter(
    (r) => r.authStatus === 'authenticated' || r.authStatus === 'public'
  ).length;
  const unauthorizedRequests = store.requests.filter((r) => r.authStatus === 'unauthorized').length;
  const authPassRate =
    totalRequests > 0 ? Math.round((authenticatedRequests / totalRequests) * 1000) / 10 : 100;
  const avgLatencyMs =
    totalRequests > 0
      ? Math.round(store.requests.reduce((acc, r) => acc + (r.latencyMs || 0), 0) / totalRequests)
      : 0;

  const totalDeliveries = store.deliveries.length;
  const successfulDeliveries = store.deliveries.filter((d) => d.status === 'delivered').length;
  const retryingDeliveries = store.deliveries.filter((d) => d.status === 'retrying').length;
  const failedDeliveries = store.deliveries.filter((d) => d.status === 'failed').length;
  const deliverySuccessRate =
    totalDeliveries > 0 ? Math.round((successfulDeliveries / totalDeliveries) * 1000) / 10 : 100;

  const requestsByEndpoint = store.endpoints.map((ep) => ({
    endpointId: ep.id,
    name: ep.name,
    route: `/wp-json/${ep.namespace}${ep.route}`,
    hits: store.requests.filter((r) => r.endpointId === ep.id).length || ep.hitCount,
  }));

  const statusBuckets: Record<string, number> = { '2xx': 0, '4xx': 0, '5xx': 0 };
  for (const r of store.requests) {
    if (r.statusCode >= 200 && r.statusCode < 300) statusBuckets['2xx'] += 1;
    else if (r.statusCode >= 400 && r.statusCode < 500) statusBuckets['4xx'] += 1;
    else if (r.statusCode >= 500) statusBuckets['5xx'] += 1;
  }

  const cptMap = new Map<string, number>();
  for (const entry of store.cptEntries) {
    cptMap.set(entry.postType, (cptMap.get(entry.postType) || 0) + 1);
  }

  return {
    totalRequests,
    authenticatedRequests,
    unauthorizedRequests,
    authPassRate,
    avgLatencyMs,
    totalCptEntries: store.cptEntries.length,
    totalDeliveries,
    successfulDeliveries,
    retryingDeliveries,
    failedDeliveries,
    deliverySuccessRate,
    requestsByEndpoint,
    statusDistribution: Object.entries(statusBuckets).map(([bucket, count]) => ({ bucket, count })),
    cptBreakdown: Array.from(cptMap.entries()).map(([postType, count]) => ({ postType, count })),
  };
}

function sanitizeEndpointForClient(ep: EndpointConfig): EndpointConfig {
  return {
    ...ep,
    hmacSecret: ep.hmacSecret ? '••••••••' : '',
  };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(
    express.json({
      limit: '2mb',
      verify: (req: RawBodyRequest, _res, buf) => {
        req.rawBodyText = buf.toString('utf8');
      },
    })
  );

  // =========================================================================
  // 1. LIVE WORDPRESS REST GATEWAY (/wp-json/*)
  // =========================================================================
  app.all('/wp-json/*', async (req: RawBodyRequest, res: Response) => {
    const startedAt = Date.now();
    const store = getStore();
    const fullSubpath = '/' + (req.params[0] || '');

    // Find matching endpoint by namespace + route
    const endpoint = store.endpoints.find((ep) => {
      const nsPrefix = '/' + ep.namespace.replace(/^\/+|\/+$/g, '');
      if (!fullSubpath.startsWith(nsPrefix)) return false;
      const remainder = fullSubpath.slice(nsPrefix.length) || '/';
      return matchRoutePattern(ep.route, remainder);
    });

    if (!endpoint) {
      res.status(404).json({
        code: 'rest_no_route',
        message: `No route was found matching the URL and request method: ${fullSubpath}`,
        data: { status: 404 },
      });
      return;
    }

    applyEndpointCors(req, res, endpoint);
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    if (endpoint.status !== 'active') {
      res.status(503).json({
        code: 'wpam_endpoint_disabled',
        message: 'This custom endpoint is currently paused.',
        data: { status: 503 },
      });
      return;
    }

    const reqMethod = req.method.toUpperCase() as HttpMethod;
    if (!endpoint.methods.includes(reqMethod)) {
      res.status(405).json({
        code: 'rest_method_not_allowed',
        message: `Method ${reqMethod} not allowed. Supported: ${endpoint.methods.join(', ')}`,
      });
      return;
    }

    const headersCopy: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (k.toLowerCase() === 'authorization') {
        headersCopy[k] = 'Bearer ••••••••';
      } else if (typeof v === 'string') {
        headersCopy[k] = v;
      } else if (Array.isArray(v)) {
        headersCopy[k] = v.join(', ');
      }
    }

    const queryCopy: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.query)) {
      queryCopy[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }

    const clientIp =
      (typeof req.headers['x-forwarded-for'] === 'string'
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : req.socket.remoteAddress) || '127.0.0.1';

    const recordRejected = (
      authStatus: IngestedRequest['authStatus'],
      statusCode: number,
      errorMessage: string
    ) => {
      const logEntry: IngestedRequest = {
        id: `req_${crypto.randomUUID().slice(0, 10)}`,
        endpointId: endpoint.id,
        endpointName: endpoint.name,
        method: reqMethod,
        path: req.path,
        headers: headersCopy,
        query: queryCopy,
        rawBody: req.body ?? {},
        ipAddress: clientIp,
        authStatus,
        statusCode,
        latencyMs: Math.max(1, Date.now() - startedAt),
        transformStatus: 'skipped',
        cptRecordId: null,
        errorMessage,
        createdAt: new Date().toISOString(),
      };
      store.requests.unshift(logEntry);
      if (store.requests.length > 300) store.requests = store.requests.slice(0, 300);
      saveStore(store);
      return logEntry;
    };

    // Rate limit check
    if (!checkRateLimit(endpoint.id, endpoint.rateLimitPerMin)) {
      recordRejected('rate_limited', 429, `Rate limit exceeded (${endpoint.rateLimitPerMin} req/min).`);
      res.status(429).json({
        code: 'wpam_rate_limited',
        message: 'Too many requests for this endpoint.',
      });
      return;
    }

    // Auth validation
    let resolvedAuthStatus: IngestedRequest['authStatus'] = 'authenticated';
    if (endpoint.authType === 'none') {
      resolvedAuthStatus = 'public';
    } else if (endpoint.authType === 'wp_capability') {
      const simCap = String(req.headers['x-wp-capability'] || '');
      if (simCap !== (endpoint.requiredCapability || 'manage_options')) {
        recordRejected(
          'unauthorized',
          403,
          `Missing required WordPress capability header X-WP-Capability: ${endpoint.requiredCapability || 'manage_options'}`
        );
        res.status(403).json({
          code: 'rest_forbidden',
          message: 'Sorry, you are not allowed to do that.',
        });
        return;
      }
    } else if (endpoint.authType === 'hmac_sha256') {
      const sigHeader = String(req.headers[(endpoint.hmacHeader || 'x-wpam-signature').toLowerCase()] || '');
      const secret = endpoint.hmacSecret || '';
      if (!secret || !sigHeader) {
        recordRejected('unauthorized', 401, 'Missing HMAC signature header or configured endpoint secret.');
        res.status(401).json({ code: 'wpam_invalid_hmac', message: 'Invalid HMAC signature.' });
        return;
      }
      const expected = `sha256=${crypto
        .createHmac('sha256', secret)
        .update(req.rawBodyText || JSON.stringify(req.body || {}))
        .digest('hex')}`;
      const sigBuf = Buffer.from(sigHeader);
      const expBuf = Buffer.from(expected);
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        recordRejected('unauthorized', 401, 'HMAC-SHA256 signature verification failed.');
        res.status(401).json({ code: 'wpam_invalid_hmac', message: 'Signature mismatch.' });
        return;
      }
    } else {
      // bearer_token
      const authHeader = String(req.headers.authorization || '');
      const match = authHeader.match(/^Bearer\s+(.+)$/i);
      if (!match) {
        recordRejected('unauthorized', 401, 'Missing Bearer access token in Authorization header.');
        res.status(401).json({
          code: 'wpam_missing_token',
          message: 'Bearer access token required.',
        });
        return;
      }
      const presentedHash = hashToken(match[1].trim());
      const tokenIdx = store.tokens.findIndex((t) => t.tokenHash === presentedHash && !t.revoked);
      if (tokenIdx === -1) {
        recordRejected('unauthorized', 401, 'Bearer token is invalid or revoked.');
        res.status(401).json({ code: 'wpam_invalid_token', message: 'Invalid or revoked access token.' });
        return;
      }
      const token = store.tokens[tokenIdx];
      if (token.expiresAt && new Date(token.expiresAt).getTime() < Date.now()) {
        recordRejected('unauthorized', 401, 'Bearer token has expired.');
        res.status(401).json({ code: 'wpam_expired_token', message: 'Access token expired.' });
        return;
      }
      if (token.allowedEndpointIds.length > 0 && !token.allowedEndpointIds.includes(endpoint.id)) {
        recordRejected('unauthorized', 403, 'Token is not scoped for this endpoint.');
        res.status(403).json({ code: 'wpam_scope_denied', message: 'Token lacks access to this endpoint.' });
        return;
      }
      store.tokens[tokenIdx].lastUsedAt = new Date().toISOString();
    }

    // Incoming auth schema check
    const bodyObj = (typeof req.body === 'object' && req.body !== null ? req.body : {}) as Record<
      string,
      unknown
    >;
    for (const field of endpoint.authSchema) {
      if (!field.required) continue;
      let exists = false;
      if (field.location === 'header') {
        exists = Boolean(req.headers[field.name.toLowerCase()]);
      } else if (field.location === 'query') {
        exists = field.name in req.query;
      } else {
        exists = field.name in bodyObj && bodyObj[field.name] !== undefined && bodyObj[field.name] !== '';
      }
      if (!exists) {
        const msg = `Schema validation failed: missing required ${field.location} field "${field.name}".`;
        recordRejected('schema_error', 422, msg);
        res.status(422).json({ code: 'wpam_schema_invalid', message: msg });
        return;
      }
    }

    // Store ingested request
    const requestId = `req_${crypto.randomUUID().slice(0, 10)}`;
    let transformStatus: IngestedRequest['transformStatus'] = 'pending';
    let cptRecord: CptEntry | null = null;
    let transformError: string | null = null;

    if (endpoint.transformId) {
      const rule = store.transforms.find((t) => t.id === endpoint.transformId);
      if (rule) {
        const result = executeTransformRule(
          { ...rule, targetCptSlug: endpoint.targetCpt || rule.targetCptSlug },
          req.body ?? {}
        );
        if (result.success) {
          const wpPostId = store.nextWpPostId++;
          const nowIso = new Date().toISOString();
          cptRecord = {
            id: `cpt_${wpPostId}`,
            wpPostId,
            postType: result.postType,
            postTitle: result.postTitle,
            postStatus: result.postStatus,
            sourceRequestId: requestId,
            transformId: rule.id,
            transformedPayload: result.transformedPayload,
            metaFields: result.metaFields,
            createdAt: nowIso,
            updatedAt: nowIso,
          };
          store.cptEntries.unshift(cptRecord);
          transformStatus = 'transformed';
        } else {
          transformStatus = 'failed';
          transformError = result.error || 'Transform failed.';
        }
      }
    } else {
      transformStatus = 'skipped';
    }

    const latencyMs = Math.max(2, Date.now() - startedAt);
    const ingested: IngestedRequest = {
      id: requestId,
      endpointId: endpoint.id,
      endpointName: endpoint.name,
      method: reqMethod,
      path: req.path,
      headers: headersCopy,
      query: queryCopy,
      rawBody: req.body ?? {},
      ipAddress: clientIp,
      authStatus: resolvedAuthStatus,
      statusCode: 201,
      latencyMs,
      transformStatus,
      cptRecordId: cptRecord?.id ?? null,
      errorMessage: transformError,
      createdAt: new Date().toISOString(),
    };

    endpoint.hitCount += 1;
    store.requests.unshift(ingested);
    if (store.requests.length > 300) store.requests = store.requests.slice(0, 300);
    saveStore(store);

    // Auto-dispatch to attached webhooks
    const dispatchedIds: string[] = [];
    if (cptRecord && endpoint.autoDispatchWebhookIds.length > 0) {
      for (const whId of endpoint.autoDispatchWebhookIds) {
        const wh = store.webhooks.find((w) => w.id === whId && w.status === 'active');
        if (wh) {
          const delivery = await dispatchToWebhook(wh, cptRecord);
          dispatchedIds.push(delivery.id);
        }
      }
    }

    res.status(201).json({
      success: true,
      requestId,
      authStatus: resolvedAuthStatus,
      transformStatus,
      cptEntry: cptRecord
        ? {
            id: cptRecord.id,
            wpPostId: cptRecord.wpPostId,
            postType: cptRecord.postType,
            postTitle: cptRecord.postTitle,
          }
        : null,
      dispatchedWebhookDeliveries: dispatchedIds,
      latencyMs,
    });
  });

  // =========================================================================
  // 2. ADMIN CONTROL PLANE API (/api/admin/*)
  // =========================================================================
  app.get('/api/admin/state', (_req, res) => {
    const store = getStore();
    res.json({
      endpoints: store.endpoints.map(sanitizeEndpointForClient),
      tokens: store.tokens.map(({ tokenHash: _hash, ...rest }) => rest),
      requests: store.requests,
      transforms: store.transforms,
      cptEntries: store.cptEntries,
      webhooks: store.webhooks.map((w) => ({ ...w, secret: w.secret ? '••••••••' : '' })),
      deliveries: store.deliveries,
      settings: store.settings,
      analytics: computeAnalytics(),
      presetSamples: PRESET_SAMPLE_PAYLOADS,
    });
  });

  // Endpoints CRUD
  app.post('/api/admin/endpoints', (req, res) => {
    const store = getStore();
    const body = req.body as Partial<EndpointConfig>;
    if (!body.name?.trim() || !body.route?.trim()) {
      res.status(400).json({ error: 'Endpoint name and route are required.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const created: EndpointConfig = {
      id: `ep_${crypto.randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      namespace: (body.namespace || 'wpam/v1').replace(/^\/+|\/+$/g, ''),
      route: '/' + body.route.trim().replace(/^\/+/, ''),
      methods: body.methods?.length ? body.methods : ['POST'],
      authType: body.authType || 'bearer_token',
      requiredCapability: body.requiredCapability || 'manage_options',
      hmacHeader: body.hmacHeader || 'X-WPAM-Signature',
      hmacSecret: body.hmacSecret || '',
      authSchema: body.authSchema || [],
      corsPolicy: body.corsPolicy || {
        enabled: true,
        allowedOrigins: store.settings.defaultCorsOrigins,
        allowedMethods: ['POST', 'GET'],
        allowedHeaders: ['Authorization', 'Content-Type'],
        allowCredentials: false,
        maxAgeSeconds: 3600,
      },
      rateLimitPerMin: Number(body.rateLimitPerMin ?? 60),
      cacheEnabled: Boolean(body.cacheEnabled),
      cacheTtlSeconds: Number(body.cacheTtlSeconds ?? 300),
      transformId: body.transformId ?? null,
      targetCpt: body.targetCpt || 'wpam_record',
      autoDispatchWebhookIds: body.autoDispatchWebhookIds || [],
      status: body.status || 'active',
      hitCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.endpoints.unshift(created);
    saveStore(store);
    res.status(201).json(sanitizeEndpointForClient(created));
  });

  app.put('/api/admin/endpoints/:id', (req, res) => {
    const store = getStore();
    const idx = store.endpoints.findIndex((e) => e.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Endpoint not found.' });
      return;
    }
    const existing = store.endpoints[idx];
    const body = req.body as Partial<EndpointConfig>;
    const updated: EndpointConfig = {
      ...existing,
      ...body,
      id: existing.id,
      namespace: (body.namespace ?? existing.namespace).replace(/^\/+|\/+$/g, ''),
      route: '/' + (body.route ?? existing.route).replace(/^\/+/, ''),
      hmacSecret:
        body.hmacSecret && body.hmacSecret !== '••••••••' ? body.hmacSecret : existing.hmacSecret,
      updatedAt: new Date().toISOString(),
    };
    store.endpoints[idx] = updated;
    saveStore(store);
    res.json(sanitizeEndpointForClient(updated));
  });

  app.delete('/api/admin/endpoints/:id', (req, res) => {
    const store = getStore();
    store.endpoints = store.endpoints.filter((e) => e.id !== req.params.id);
    saveStore(store);
    res.json({ ok: true });
  });

  // Access Tokens
  app.post('/api/admin/tokens', (req, res) => {
    const store = getStore();
    const { label, scopes, allowedEndpointIds, expiresInDays } = req.body as {
      label?: string;
      scopes?: EndpointConfig['methods'] | string[];
      allowedEndpointIds?: string[];
      expiresInDays?: number | null;
    };
    if (!label?.trim()) {
      res.status(400).json({ error: 'Token label is required.' });
      return;
    }
    const { raw, prefix, hash } = generateScopedToken();
    const expiresAt =
      expiresInDays && expiresInDays > 0
        ? new Date(Date.now() + expiresInDays * 86400000).toISOString()
        : null;

    const record = {
      id: `tok_${crypto.randomUUID().slice(0, 8)}`,
      label: label.trim(),
      tokenPrefix: prefix,
      tokenHash: hash,
      scopes: (Array.isArray(scopes) && scopes.length ? scopes : ['ingest', 'read_cpt']) as (
        | 'ingest'
        | 'read_cpt'
        | 'dispatch'
        | 'admin'
      )[],
      allowedEndpointIds: Array.isArray(allowedEndpointIds) ? allowedEndpointIds : [],
      expiresAt,
      lastUsedAt: null,
      revoked: false,
      createdAt: new Date().toISOString(),
    };
    store.tokens.unshift(record);
    saveStore(store);

    const { tokenHash: _hidden, ...publicRecord } = record;
    res.status(201).json({
      token: publicRecord,
      rawToken: raw,
    });
  });

  app.post('/api/admin/tokens/:id/revoke', (req, res) => {
    const store = getStore();
    const tok = store.tokens.find((t) => t.id === req.params.id);
    if (!tok) {
      res.status(404).json({ error: 'Token not found.' });
      return;
    }
    tok.revoked = !tok.revoked;
    saveStore(store);
    res.json({ ok: true, revoked: tok.revoked });
  });

  app.delete('/api/admin/tokens/:id', (req, res) => {
    const store = getStore();
    store.tokens = store.tokens.filter((t) => t.id !== req.params.id);
    saveStore(store);
    res.json({ ok: true });
  });

  // Transform Rules & Live Preview
  app.post('/api/admin/transforms/preview', (req, res) => {
    const { rule, samplePayload } = req.body as {
      rule: TransformRule;
      samplePayload: unknown;
    };
    const result = executeTransformRule(rule, samplePayload);
    res.json(result);
  });

  app.post('/api/admin/transforms', (req, res) => {
    const store = getStore();
    const body = req.body as Partial<TransformRule>;
    if (!body.name?.trim()) {
      res.status(400).json({ error: 'Transform rule name is required.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const created: TransformRule = {
      id: `tr_${crypto.randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      description: body.description || '',
      mode: body.mode || 'visual',
      presetKey: body.presetKey || 'stripe_payment',
      fieldMappings: body.fieldMappings || [],
      templateJson: body.templateJson || '',
      scriptCode: body.scriptCode || '',
      titleTemplate: body.titleTemplate || '',
      targetCptSlug: body.targetCptSlug || 'wpam_record',
      defaultPostStatus: body.defaultPostStatus || 'publish',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.transforms.unshift(created);
    saveStore(store);
    res.status(201).json(created);
  });

  app.put('/api/admin/transforms/:id', (req, res) => {
    const store = getStore();
    const idx = store.transforms.findIndex((t) => t.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Transform rule not found.' });
      return;
    }
    const existing = store.transforms[idx];
    const body = req.body as Partial<TransformRule>;
    const updated: TransformRule = {
      ...existing,
      ...body,
      id: existing.id,
      updatedAt: new Date().toISOString(),
    };
    store.transforms[idx] = updated;
    saveStore(store);
    res.json(updated);
  });

  app.delete('/api/admin/transforms/:id', (req, res) => {
    const store = getStore();
    store.transforms = store.transforms.filter((t) => t.id !== req.params.id);
    saveStore(store);
    res.json({ ok: true });
  });

  // Transform a stored HTTP request into a CPT entry on demand
  app.post('/api/admin/requests/:id/transform', (req, res) => {
    const store = getStore();
    const reqIdx = store.requests.findIndex((r) => r.id === req.params.id);
    if (reqIdx === -1) {
      res.status(404).json({ error: 'Stored request not found.' });
      return;
    }
    const storedReq = store.requests[reqIdx];
    const { transformId } = req.body as { transformId?: string };
    const rule = store.transforms.find((t) => t.id === transformId) || store.transforms[0];
    if (!rule) {
      res.status(400).json({ error: 'No transform rule available.' });
      return;
    }
    const result = executeTransformRule(rule, storedReq.rawBody);
    if (!result.success) {
      storedReq.transformStatus = 'failed';
      storedReq.errorMessage = result.error || 'Transform failed.';
      saveStore(store);
      res.status(422).json({ error: storedReq.errorMessage });
      return;
    }

    const wpPostId = store.nextWpPostId++;
    const nowIso = new Date().toISOString();
    const entry: CptEntry = {
      id: `cpt_${wpPostId}`,
      wpPostId,
      postType: result.postType,
      postTitle: result.postTitle,
      postStatus: result.postStatus,
      sourceRequestId: storedReq.id,
      transformId: rule.id,
      transformedPayload: result.transformedPayload,
      metaFields: result.metaFields,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    store.cptEntries.unshift(entry);
    storedReq.transformStatus = 'transformed';
    storedReq.cptRecordId = entry.id;
    storedReq.errorMessage = null;
    saveStore(store);
    res.status(201).json(entry);
  });

  // CPT Store & Outbound Dispatch
  app.post('/api/admin/cpt-entries/:id/dispatch', async (req, res) => {
    const store = getStore();
    const entry = store.cptEntries.find((c) => c.id === req.params.id);
    if (!entry) {
      res.status(404).json({ error: 'CPT entry not found.' });
      return;
    }
    const { webhookId } = req.body as { webhookId?: string };
    const webhook = store.webhooks.find((w) => w.id === webhookId);
    if (!webhook) {
      res.status(404).json({ error: 'Webhook target not found.' });
      return;
    }
    const delivery = await dispatchToWebhook(webhook, entry);
    res.status(201).json(delivery);
  });

  app.delete('/api/admin/cpt-entries/:id', (req, res) => {
    const store = getStore();
    store.cptEntries = store.cptEntries.filter((c) => c.id !== req.params.id);
    saveStore(store);
    res.json({ ok: true });
  });

  // Webhooks & Retries
  app.post('/api/admin/webhooks', (req, res) => {
    const store = getStore();
    const body = req.body as Partial<WebhookTarget>;
    if (!body.name?.trim() || !body.url?.trim()) {
      res.status(400).json({ error: 'Webhook name and URL are required.' });
      return;
    }
    const urlCheck = validateOutboundUrl(body.url);
    if (!urlCheck.valid || !urlCheck.normalizedUrl) {
      res.status(400).json({ error: urlCheck.error || 'Invalid webhook URL.' });
      return;
    }

    const created: WebhookTarget = {
      id: `wh_${crypto.randomUUID().slice(0, 8)}`,
      name: body.name.trim(),
      url: urlCheck.normalizedUrl,
      method: body.method || 'POST',
      secret: body.secret || `whsec_${crypto.randomBytes(12).toString('hex')}`,
      headers: body.headers || {},
      payloadTemplate: body.payloadTemplate || '',
      maxRetries: Math.min(5, Math.max(1, Number(body.maxRetries ?? 3))),
      timeoutMs: Math.min(30000, Math.max(1000, Number(body.timeoutMs ?? 5000))),
      status: body.status || 'active',
      createdAt: new Date().toISOString(),
    };
    store.webhooks.unshift(created);
    saveStore(store);
    res.status(201).json({ ...created, secret: '••••••••' });
  });

  app.put('/api/admin/webhooks/:id', (req, res) => {
    const store = getStore();
    const idx = store.webhooks.findIndex((w) => w.id === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Webhook not found.' });
      return;
    }
    const existing = store.webhooks[idx];
    const body = req.body as Partial<WebhookTarget>;
    let nextUrl = existing.url;
    if (body.url && body.url !== existing.url) {
      const check = validateOutboundUrl(body.url);
      if (!check.valid || !check.normalizedUrl) {
        res.status(400).json({ error: check.error || 'Invalid webhook URL.' });
        return;
      }
      nextUrl = check.normalizedUrl;
    }
    const updated: WebhookTarget = {
      ...existing,
      ...body,
      id: existing.id,
      url: nextUrl,
      secret: body.secret && body.secret !== '••••••••' ? body.secret : existing.secret,
    };
    store.webhooks[idx] = updated;
    saveStore(store);
    res.json({ ...updated, secret: updated.secret ? '••••••••' : '' });
  });

  app.delete('/api/admin/webhooks/:id', (req, res) => {
    const store = getStore();
    store.webhooks = store.webhooks.filter((w) => w.id !== req.params.id);
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/admin/webhooks/:id/test', async (req, res) => {
    const store = getStore();
    const wh = store.webhooks.find((w) => w.id === req.params.id);
    if (!wh) {
      res.status(404).json({ error: 'Webhook not found.' });
      return;
    }
    const latestCpt = store.cptEntries[0] || null;
    const delivery = await dispatchToWebhook(wh, latestCpt);
    res.status(201).json(delivery);
  });

  app.post('/api/admin/deliveries/:id/retry', async (req, res) => {
    const updated = await retryDeliveryById(req.params.id);
    if (!updated) {
      res.status(404).json({ error: 'Delivery record or target webhook not found.' });
      return;
    }
    res.json(updated);
  });

  // Plugin Builder & ZIP Download
  app.get('/api/admin/plugin/files', (_req, res) => {
    const store = getStore();
    res.json({ files: buildWordPressPluginFiles(store) });
  });

  app.get('/api/admin/plugin/download', async (_req, res) => {
    const store = getStore();
    const zipBuffer = await generatePluginZipBuffer(store);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="wp-rest-api-manager.zip"');
    res.send(zipBuffer);
  });

  // Settings & Remote WP Site Connectivity Test
  app.put('/api/admin/settings', (req, res) => {
    const store = getStore();
    const body = req.body as Partial<typeof store.settings>;
    store.settings = {
      ...store.settings,
      ...body,
    };
    saveStore(store);
    res.json(store.settings);
  });

  app.post('/api/admin/settings/test-remote', async (req, res) => {
    const { siteUrl } = req.body as { siteUrl?: string };
    const check = validateOutboundUrl(siteUrl || '');
    if (!check.valid || !check.normalizedUrl || check.isInternalEcho) {
      res.status(400).json({ ok: false, error: check.error || 'Enter a valid public https:// WordPress site URL.' });
      return;
    }
    const target = check.normalizedUrl.replace(/\/+$/, '') + '/wp-json/';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(target, { signal: controller.signal });
      const ok = resp.ok;
      res.json({
        ok,
        status: resp.status,
        endpoint: target,
        message: ok ? 'WordPress REST API index reachable.' : `Site returned HTTP ${resp.status}.`,
      });
    } catch (err) {
      res.json({
        ok: false,
        status: 0,
        endpoint: target,
        message: err instanceof Error ? err.message : 'Unable to reach remote WordPress REST API.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/admin/settings/cleanup-logs', (req, res) => {
    const store = getStore();
    const { olderThanDays } = req.body as { olderThanDays?: number };
    const days = Number(olderThanDays ?? store.settings.logRetentionDays ?? 30);
    const cutoff = Date.now() - Math.max(0, days) * 86400000;
    const beforeReq = store.requests.length;
    const beforeDel = store.deliveries.length;
    store.requests = store.requests.filter((r) => new Date(r.createdAt).getTime() >= cutoff);
    store.deliveries = store.deliveries.filter((d) => new Date(d.createdAt).getTime() >= cutoff);
    saveStore(store);
    res.json({
      removedRequests: beforeReq - store.requests.length,
      removedDeliveries: beforeDel - store.deliveries.length,
    });
  });

  app.post('/api/admin/settings/reset-seed', (_req, res) => {
    resetStore();
    res.json({ ok: true });
  });

  // =========================================================================
  // 3. VITE DEV MIDDLEWARE / STATIC PRODUCTION SERVING
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response, next: NextFunction) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        next();
      }
    });
  }

  startRetryWorker();

  app.listen(port, '0.0.0.0', () => {
    console.log(`WP REST API Manager server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
