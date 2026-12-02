import { KeyRound, Play, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { EndpointConfig, HttpMethod, PresetKey } from '../shared/types.ts';

interface RequestTesterDrawerProps {
  open: boolean;
  endpoints: EndpointConfig[];
  presetSamples: Record<PresetKey, Record<string, unknown>>;
  initialEndpointId?: string;
  onClose: () => void;
  onMintQuickToken: (endpointId: string) => Promise<string>;
  onRequestCompleted: () => Promise<void>;
}

export function RequestTesterDrawer({
  open,
  endpoints,
  presetSamples,
  initialEndpointId,
  onClose,
  onMintQuickToken,
  onRequestCompleted,
}: RequestTesterDrawerProps) {
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>(
    initialEndpointId || endpoints[0]?.id || ''
  );
  const [method, setMethod] = useState<HttpMethod>('POST');
  const [bearerToken, setBearerToken] = useState('');
  const [extraHeadersText, setExtraHeadersText] = useState('{}');
  const [bodyText, setBodyText] = useState(() =>
    JSON.stringify(presetSamples.stripe_payment, null, 2)
  );
  const [sending, setSending] = useState(false);
  const [minting, setMinting] = useState(false);
  const [responseOutput, setResponseOutput] = useState<{
    status: number;
    latencyMs: number;
    body: unknown;
  } | null>(null);

  useEffect(() => {
    if (initialEndpointId) {
      setSelectedEndpointId(initialEndpointId);
    } else if (!selectedEndpointId && endpoints[0]) {
      setSelectedEndpointId(endpoints[0].id);
    }
  }, [initialEndpointId, endpoints, selectedEndpointId]);

  const activeEndpoint = endpoints.find((e) => e.id === selectedEndpointId) || endpoints[0];

  useEffect(() => {
    if (!activeEndpoint) return;
    setMethod(activeEndpoint.methods[0] || 'POST');
    if (activeEndpoint.route.includes('stripe')) {
      setBodyText(JSON.stringify(presetSamples.stripe_payment, null, 2));
    } else if (activeEndpoint.route.includes('leads')) {
      setBodyText(
        JSON.stringify(
          {
            email: 'alex.mercer@northstar.dev',
            fullName: 'Alex Mercer',
            company: 'Northstar Systems',
            score: 94,
          },
          null,
          2
        )
      );
    } else if (activeEndpoint.route.includes('github')) {
      setBodyText(JSON.stringify(presetSamples.github_release, null, 2));
    }
  }, [activeEndpoint?.id, presetSamples]);

  if (!open) return null;

  const handleMintToken = async () => {
    if (!activeEndpoint) return;
    setMinting(true);
    try {
      const raw = await onMintQuickToken(activeEndpoint.id);
      setBearerToken(raw);
    } finally {
      setMinting(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEndpoint) return;
    setSending(true);
    setResponseOutput(null);

    const targetPath = `/wp-json/${activeEndpoint.namespace}${activeEndpoint.route}`;
    const started = performance.now();

    try {
      let extraHeaders: Record<string, string> = {};
      try {
        extraHeaders = JSON.parse(extraHeadersText || '{}');
      } catch {
        extraHeaders = {};
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...extraHeaders,
      };
      if (bearerToken.trim()) {
        headers.Authorization = `Bearer ${bearerToken.trim()}`;
      }

      const res = await fetch(targetPath, {
        method,
        headers,
        body: method === 'GET' ? undefined : bodyText,
      });
      const json = await res.json().catch(() => ({}));
      setResponseOutput({
        status: res.status,
        latencyMs: Math.round(performance.now() - started),
        body: json,
      });
      await onRequestCompleted();
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex justify-end">
      <div className="w-full max-w-2xl bg-white border-l border-[#C3C4C7] h-full flex flex-col">
        <div className="px-5 py-3.5 border-b border-[#DCDCDE] bg-[#F6F7F7] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[#1D2327]">
              Live HTTP Request Tester (/wp-json/)
            </h3>
            <p className="text-xs text-[#50575E]">
              Fires a real HTTP request through auth, schema validation, transform engine, CPT
              store, and webhooks.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#50575E] hover:text-[#1D2327]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSend} className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-semibold text-[#1D2327] mb-1">Target Endpoint</label>
              <select
                value={activeEndpoint?.id || ''}
                onChange={(e) => setSelectedEndpointId(e.target.value)}
                className="w-full px-3 py-1.5 border border-[#8C8F94] bg-white text-xs"
              >
                {endpoints.map((ep) => (
                  <option key={ep.id} value={ep.id}>
                    {ep.name} — /wp-json/{ep.namespace}
                    {ep.route}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[#1D2327] mb-1">HTTP Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as HttpMethod)}
                className="w-full px-3 py-1.5 border border-[#8C8F94] bg-white font-mono text-xs"
              >
                {(activeEndpoint?.methods || ['POST']).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {activeEndpoint?.authType === 'bearer_token' && (
            <div className="p-3 border border-[#DCDCDE] bg-[#F6F7F7] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="font-semibold text-[#1D2327]">
                  Authorization Bearer Token
                </label>
                <button
                  type="button"
                  disabled={minting}
                  onClick={handleMintToken}
                  className="inline-flex items-center gap-1 text-[#2271B1] font-medium hover:underline"
                >
                  <KeyRound className="w-3 h-3" />
                  {minting ? 'Minting...' : 'Mint & Fill Test Token'}
                </button>
              </div>
              <input
                value={bearerToken}
                onChange={(e) => setBearerToken(e.target.value)}
                placeholder="Paste wpam_live_... token or click Mint & Fill Test Token"
                className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white font-mono text-xs"
              />
            </div>
          )}

          <div>
            <label className="block font-semibold text-[#1D2327] mb-1">
              Additional Request Headers (JSON)
            </label>
            <textarea
              rows={2}
              value={extraHeadersText}
              onChange={(e) => setExtraHeadersText(e.target.value)}
              spellCheck={false}
              className="w-full p-2 border border-[#8C8F94] font-mono"
            />
          </div>

          {method !== 'GET' && (
            <div>
              <label className="block font-semibold text-[#1D2327] mb-1">JSON Request Body</label>
              <textarea
                rows={10}
                value={bodyText}
                onChange={(e) => setBodyText(e.target.value)}
                spellCheck={false}
                className="w-full p-3 border border-[#8C8F94] font-mono bg-[#F6F7F7]"
              />
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={sending || !activeEndpoint}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#2271B1] text-white font-medium hover:bg-[#135E96] disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              {sending ? 'Sending HTTP Request...' : 'Send Request to /wp-json/'}
            </button>
          </div>

          {responseOutput && (
            <div className="border-t border-[#DCDCDE] pt-4 space-y-2">
              <div className="flex items-center justify-between">
                <span
                  className={`font-semibold ${
                    responseOutput.status >= 200 && responseOutput.status < 300
                      ? 'text-[#00A32A]'
                      : 'text-[#D63638]'
                  }`}
                >
                  Response HTTP {responseOutput.status}
                </span>
                <span className="font-mono tabular-nums text-[#50575E]">
                  {responseOutput.latencyMs} ms
                </span>
              </div>
              <pre className="p-3 bg-[#1D2327] text-[#F0F0F1] font-mono overflow-x-auto max-h-60">
                {JSON.stringify(responseOutput.body, null, 2)}
              </pre>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
