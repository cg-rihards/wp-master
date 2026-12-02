import { Edit3, Play, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type {
  AuthSchemaField,
  AuthType,
  EndpointConfig,
  HttpMethod,
  TransformRule,
  WebhookTarget,
} from '../shared/types.ts';

interface EndpointsViewProps {
  endpoints: EndpointConfig[];
  transforms: TransformRule[];
  webhooks: WebhookTarget[];
  onSaveEndpoint: (payload: Partial<EndpointConfig>, editId?: string) => Promise<void>;
  onDeleteEndpoint: (id: string) => Promise<void>;
  onToggleStatus: (ep: EndpointConfig) => Promise<void>;
  onOpenTester: (endpointId: string) => void;
}

const ALL_METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export function EndpointsView({
  endpoints,
  transforms,
  webhooks,
  onSaveEndpoint,
  onDeleteEndpoint,
  onToggleStatus,
  onOpenTester,
}: EndpointsViewProps) {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<EndpointConfig | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Form state
  const [name, setName] = useState('');
  const [namespace, setNamespace] = useState('wpam/v1');
  const [route, setRoute] = useState('/ingest/custom');
  const [methods, setMethods] = useState<HttpMethod[]>(['POST']);
  const [authType, setAuthType] = useState<AuthType>('bearer_token');
  const [requiredCapability, setRequiredCapability] = useState('manage_options');
  const [hmacHeader, setHmacHeader] = useState('X-WPAM-Signature');
  const [hmacSecret, setHmacSecret] = useState('');
  const [authSchema, setAuthSchema] = useState<AuthSchemaField[]>([]);
  const [corsEnabled, setCorsEnabled] = useState(true);
  const [allowedOriginsText, setAllowedOriginsText] = useState('https://app.claritygrowth.co.uk');
  const [allowCredentials, setAllowCredentials] = useState(false);
  const [rateLimitPerMin, setRateLimitPerMin] = useState(60);
  const [transformId, setTransformId] = useState<string>('');
  const [targetCpt, setTargetCpt] = useState('wpam_record');
  const [autoDispatchWebhookIds, setAutoDispatchWebhookIds] = useState<string[]>([]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setNamespace('wpam/v1');
    setRoute('/ingest/custom');
    setMethods(['POST']);
    setAuthType('bearer_token');
    setRequiredCapability('manage_options');
    setHmacHeader('X-WPAM-Signature');
    setHmacSecret('');
    setAuthSchema([{ name: 'event', location: 'body', type: 'string', required: true }]);
    setCorsEnabled(true);
    setAllowedOriginsText('https://app.claritygrowth.co.uk');
    setAllowCredentials(false);
    setRateLimitPerMin(60);
    setTransformId(transforms[0]?.id || '');
    setTargetCpt('wpam_record');
    setAutoDispatchWebhookIds([]);
    setModalOpen(true);
  };

  const openEdit = (ep: EndpointConfig) => {
    setEditing(ep);
    setName(ep.name);
    setNamespace(ep.namespace);
    setRoute(ep.route);
    setMethods(ep.methods);
    setAuthType(ep.authType);
    setRequiredCapability(ep.requiredCapability || 'manage_options');
    setHmacHeader(ep.hmacHeader || 'X-WPAM-Signature');
    setHmacSecret('');
    setAuthSchema(ep.authSchema);
    setCorsEnabled(ep.corsPolicy.enabled);
    setAllowedOriginsText(ep.corsPolicy.allowedOrigins.join(', '));
    setAllowCredentials(ep.corsPolicy.allowCredentials);
    setRateLimitPerMin(ep.rateLimitPerMin);
    setTransformId(ep.transformId || '');
    setTargetCpt(ep.targetCpt || 'wpam_record');
    setAutoDispatchWebhookIds(ep.autoDispatchWebhookIds || []);
    setModalOpen(true);
  };

  const handleToggleMethod = (m: HttpMethod) => {
    setMethods((prev) =>
      prev.includes(m) ? (prev.length > 1 ? prev.filter((x) => x !== m) : prev) : [...prev, m]
    );
  };

  const handleAddSchemaField = () => {
    setAuthSchema((prev) => [
      ...prev,
      { name: '', location: 'body', type: 'string', required: true },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const origins = allowedOriginsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await onSaveEndpoint(
        {
          name,
          namespace,
          route,
          methods,
          authType,
          requiredCapability,
          hmacHeader,
          hmacSecret: hmacSecret || undefined,
          authSchema: authSchema.filter((f) => f.name.trim()),
          corsPolicy: {
            enabled: corsEnabled,
            allowedOrigins: origins,
            allowedMethods: methods,
            allowedHeaders: ['Authorization', 'Content-Type', 'X-WPAM-Signature'],
            allowCredentials,
            maxAgeSeconds: 3600,
          },
          rateLimitPerMin,
          transformId: transformId || null,
          targetCpt,
          autoDispatchWebhookIds,
        },
        editing?.id
      );
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const filtered = endpoints.filter(
    (ep) =>
      ep.name.toLowerCase().includes(search.toLowerCase()) ||
      ep.route.toLowerCase().includes(search.toLowerCase()) ||
      ep.namespace.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#C3C4C7] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-1">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter routes by name, namespace, or path..."
            className="w-full max-w-md px-3 py-1.5 text-sm border border-[#8C8F94] bg-white focus:outline-none focus:border-[#2271B1]"
          />
          <span className="text-xs text-[#50575E] tabular-nums whitespace-nowrap">
            {filtered.length} endpoints
          </span>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" /> Register Endpoint
        </button>
      </div>

      <div className="bg-white border border-[#C3C4C7] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#C3C4C7] bg-[#F6F7F7] text-[#1D2327]">
              <th className="py-2.5 px-4 font-semibold">Endpoint &amp; Route</th>
              <th className="py-2.5 px-3 font-semibold">Methods</th>
              <th className="py-2.5 px-3 font-semibold">Auth &amp; Schema</th>
              <th className="py-2.5 px-3 font-semibold">Pipeline Target</th>
              <th className="py-2.5 px-3 font-semibold text-right">Hits</th>
              <th className="py-2.5 px-3 font-semibold">Status</th>
              <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F0F1]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 px-4 text-center text-sm text-[#50575E]">
                  No endpoints match your filter. Click Register Endpoint to create a custom route.
                </td>
              </tr>
            ) : (
              filtered.map((ep) => {
                const linkedTransform = transforms.find((t) => t.id === ep.transformId);
                return (
                  <tr key={ep.id} className="hover:bg-[#F6F7F7]">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#1D2327] text-sm">{ep.name}</div>
                      <code className="font-mono text-xs text-[#2271B1]">
                        /wp-json/{ep.namespace}
                        {ep.route}
                      </code>
                      <div className="mt-0.5 text-[11px] text-[#50575E]">
                        CORS: {ep.corsPolicy.enabled ? `${ep.corsPolicy.allowedOrigins.length} origin(s)` : 'Disabled'}
                        <span className="mx-1.5">·</span>
                        Limit: {ep.rateLimitPerMin}/min
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono font-medium text-[#1D2327]">
                      {ep.methods.join(' / ')}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-[#1D2327]">{ep.authType}</div>
                      <div className="text-[11px] text-[#50575E] tabular-nums">
                        {ep.authSchema.length} schema field(s)
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="text-[#1D2327]">
                        CPT: <code className="font-mono">{ep.targetCpt}</code>
                      </div>
                      <div className="text-[11px] text-[#50575E] truncate max-w-[180px]">
                        {linkedTransform ? linkedTransform.name : 'Raw store only'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#1D2327]">
                      {ep.hitCount}
                    </td>
                    <td className="py-3 px-3">
                      <button
                        type="button"
                        onClick={() => onToggleStatus(ep)}
                        className={`text-xs font-medium underline-offset-2 hover:underline ${
                          ep.status === 'active' ? 'text-[#00A32A]' : 'text-[#50575E]'
                        }`}
                      >
                        {ep.status === 'active' ? 'Active' : 'Paused'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenTester(ep.id)}
                          title="Test endpoint"
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs border border-[#2271B1] text-[#2271B1] hover:bg-[#2271B1] hover:text-white transition-colors"
                        >
                          <Play className="w-3 h-3" /> Test
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(ep)}
                          title="Edit endpoint"
                          className="p-1.5 border border-[#C3C4C7] text-[#1D2327] hover:bg-[#F0F0F1]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEndpoint(ep.id)}
                          title="Delete endpoint"
                          className="p-1.5 border border-[#C3C4C7] text-[#D63638] hover:bg-[#F0F0F1]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#C3C4C7] w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#DCDCDE] flex items-center justify-between bg-[#F6F7F7]">
              <h3 className="text-base font-semibold text-[#1D2327]">
                {editing ? `Edit Endpoint: ${editing.name}` : 'Register Custom REST Endpoint'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-[#50575E] hover:text-[#1D2327]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-5 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                    Endpoint Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Shopify Order Webhook"
                    className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                    Rate Limit (Requests / Minute)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={rateLimitPerMin}
                    onChange={(e) => setRateLimitPerMin(Number(e.target.value))}
                    className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                    REST Namespace
                  </label>
                  <input
                    required
                    value={namespace}
                    onChange={(e) => setNamespace(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                    Route Path
                  </label>
                  <input
                    required
                    value={route}
                    onChange={(e) => setRoute(e.target.value)}
                    placeholder="/orders/(?P<id>\d+)"
                    className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D2327] mb-1.5">
                  Allowed HTTP Methods
                </label>
                <div className="flex flex-wrap gap-2">
                  {ALL_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleToggleMethod(m)}
                      className={`px-3 py-1 text-xs font-mono border transition-colors ${
                        methods.includes(m)
                          ? 'bg-[#2271B1] text-white border-[#2271B1]'
                          : 'bg-white text-[#1D2327] border-[#C3C4C7] hover:bg-[#F6F7F7]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#DCDCDE]">
                <div>
                  <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                    Incoming Authentication Method
                  </label>
                  <select
                    value={authType}
                    onChange={(e) => setAuthType(e.target.value as AuthType)}
                    className="w-full px-3 py-1.5 border border-[#8C8F94] bg-white text-sm"
                  >
                    <option value="bearer_token">Scoped Bearer Token</option>
                    <option value="hmac_sha256">HMAC-SHA256 Payload Signature</option>
                    <option value="wp_capability">WordPress Capability Check</option>
                    <option value="none">Public (Schema Validation Only)</option>
                  </select>
                </div>

                {authType === 'wp_capability' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                      Required WordPress Capability
                    </label>
                    <input
                      value={requiredCapability}
                      onChange={(e) => setRequiredCapability(e.target.value)}
                      className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm font-mono"
                    />
                  </div>
                )}

                {authType === 'hmac_sha256' && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                        Signature Header Name
                      </label>
                      <input
                        value={hmacHeader}
                        onChange={(e) => setHmacHeader(e.target.value)}
                        className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm font-mono"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                        HMAC Shared Secret {editing ? '(leave blank to keep existing)' : ''}
                      </label>
                      <input
                        type="password"
                        value={hmacSecret}
                        onChange={(e) => setHmacSecret(e.target.value)}
                        placeholder="Enter shared webhook verification secret"
                        className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm font-mono"
                      />
                    </div>
                  </>
                )}
              </div>

              {/* Auth Schema Builder */}
              <div className="pt-2 border-t border-[#DCDCDE] space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-[#1D2327]">
                    Incoming Request Schema Validation
                  </label>
                  <button
                    type="button"
                    onClick={handleAddSchemaField}
                    className="text-xs font-medium text-[#2271B1] hover:underline"
                  >
                    + Add Schema Field
                  </button>
                </div>
                {authSchema.length === 0 ? (
                  <p className="text-xs text-[#50575E]">No required schema fields enforced.</p>
                ) : (
                  <div className="space-y-2">
                    {authSchema.map((field, idx) => (
                      <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          value={field.name}
                          onChange={(e) =>
                            setAuthSchema((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, name: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Field key"
                          className="col-span-4 px-2 py-1 border border-[#8C8F94] text-xs font-mono"
                        />
                        <select
                          value={field.location}
                          onChange={(e) =>
                            setAuthSchema((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, location: e.target.value as AuthSchemaField['location'] }
                                  : item
                              )
                            )
                          }
                          className="col-span-3 px-2 py-1 border border-[#8C8F94] text-xs bg-white"
                        >
                          <option value="body">Body</option>
                          <option value="header">Header</option>
                          <option value="query">Query</option>
                        </select>
                        <select
                          value={field.type}
                          onChange={(e) =>
                            setAuthSchema((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, type: e.target.value as AuthSchemaField['type'] }
                                  : item
                              )
                            )
                          }
                          className="col-span-2 px-2 py-1 border border-[#8C8F94] text-xs bg-white"
                        >
                          <option value="string">string</option>
                          <option value="number">number</option>
                          <option value="object">object</option>
                          <option value="array">array</option>
                        </select>
                        <label className="col-span-2 flex items-center gap-1 text-xs text-[#1D2327]">
                          <input
                            type="checkbox"
                            checked={field.required}
                            onChange={(e) =>
                              setAuthSchema((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, required: e.target.checked } : item
                                )
                              )
                            }
                          />
                          Req
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setAuthSchema((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="col-span-1 text-[#D63638] text-xs hover:underline"
                        >
                          Del
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Transform & CPT + Auto Dispatch */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#DCDCDE]">
                <div>
                  <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                    Linked Transform Rule
                  </label>
                  <select
                    value={transformId}
                    onChange={(e) => setTransformId(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#8C8F94] bg-white text-sm"
                  >
                    <option value="">None (Store raw request only)</option>
                    {transforms.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.name} ({tr.mode})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1D2327] mb-1">
                    Destination WordPress CPT Slug
                  </label>
                  <input
                    value={targetCpt}
                    onChange={(e) => setTargetCpt(e.target.value)}
                    className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1D2327] mb-1.5">
                  Auto-Dispatch CPT Payload to Webhooks
                </label>
                <div className="flex flex-wrap gap-3">
                  {webhooks.map((wh) => (
                    <label key={wh.id} className="inline-flex items-center gap-1.5 text-xs">
                      <input
                        type="checkbox"
                        checked={autoDispatchWebhookIds.includes(wh.id)}
                        onChange={(e) =>
                          setAutoDispatchWebhookIds((prev) =>
                            e.target.checked
                              ? [...prev, wh.id]
                              : prev.filter((id) => id !== wh.id)
                          )
                        }
                      />
                      <span>{wh.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* CORS Policy */}
              <div className="pt-2 border-t border-[#DCDCDE] space-y-2">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#1D2327]">
                    <input
                      type="checkbox"
                      checked={corsEnabled}
                      onChange={(e) => setCorsEnabled(e.target.checked)}
                    />
                    Enable Per-Endpoint CORS Policy
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-[#50575E]">
                    <input
                      type="checkbox"
                      checked={allowCredentials}
                      onChange={(e) => setAllowCredentials(e.target.checked)}
                    />
                    Allow Credentials
                  </label>
                </div>
                {corsEnabled && (
                  <input
                    value={allowedOriginsText}
                    onChange={(e) => setAllowedOriginsText(e.target.value)}
                    placeholder="https://app.example.com, https://admin.example.com"
                    className="w-full px-3 py-1.5 border border-[#8C8F94] text-xs font-mono"
                  />
                )}
              </div>

              <div className="pt-3 border-t border-[#DCDCDE] flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-1.5 text-xs font-medium border border-[#C3C4C7] text-[#1D2327] hover:bg-[#F0F0F1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editing ? 'Update Endpoint' : 'Create Endpoint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
