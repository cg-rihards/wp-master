import { Check, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import type { AccessToken, EndpointConfig, TokenScope } from '../shared/types.ts';

interface TokensViewProps {
  tokens: Array<Omit<AccessToken, 'tokenHash'>>;
  endpoints: EndpointConfig[];
  onCreateToken: (payload: {
    label: string;
    scopes: TokenScope[];
    allowedEndpointIds: string[];
    expiresInDays: number | null;
  }) => Promise<string>;
  onToggleRevoke: (id: string) => Promise<void>;
  onDeleteToken: (id: string) => Promise<void>;
}

const ALL_SCOPES: TokenScope[] = ['ingest', 'read_cpt', 'dispatch', 'admin'];

export function TokensView({
  tokens,
  endpoints,
  onCreateToken,
  onToggleRevoke,
  onDeleteToken,
}: TokensViewProps) {
  const [label, setLabel] = useState('');
  const [scopes, setScopes] = useState<TokenScope[]>(['ingest', 'read_cpt']);
  const [allowedEndpointIds, setAllowedEndpointIds] = useState<string[]>([]);
  const [expiresInDays, setExpiresInDays] = useState<string>('90');
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [creating, setCreating] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;
    setCreating(true);
    try {
      const days = expiresInDays === 'never' ? null : Number(expiresInDays);
      const raw = await onCreateToken({
        label: label.trim(),
        scopes,
        allowedEndpointIds,
        expiresInDays: days,
      });
      setRevealedSecret(raw);
      setLabel('');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!revealedSecret) return;
    await navigator.clipboard.writeText(revealedSecret);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      {revealedSecret && (
        <div className="bg-white border border-[#00A32A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-xs font-semibold text-[#00A32A]">
              Access Token Created — Copy Now (Shown Once)
            </p>
            <code className="block font-mono text-xs bg-[#F6F7F7] px-3 py-1.5 border border-[#DCDCDE] break-all">
              {revealedSecret}
            </code>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96]"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy Token'}
            </button>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="px-2.5 py-1.5 text-xs border border-[#C3C4C7] text-[#50575E] hover:bg-[#F0F0F1]"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Mint Token Panel */}
      <form onSubmit={handleSubmit} className="bg-white border border-[#C3C4C7] p-4 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#DCDCDE] pb-2.5">
          <KeyRound className="w-4 h-4 text-[#2271B1]" />
          <h2 className="text-sm font-semibold text-[#1D2327]">Mint Scoped Bearer Token</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#1D2327] mb-1">
              Token Label
            </label>
            <input
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g., Zapier Webhook Client"
              className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1D2327] mb-1">Expiration</label>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
              className="w-full px-3 py-1.5 border border-[#8C8F94] bg-white text-sm"
            >
              <option value="30">30 days</option>
              <option value="90">90 days</option>
              <option value="365">1 year</option>
              <option value="never">No expiration</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#1D2327] mb-1">Scopes</label>
            <div className="flex flex-wrap gap-2 pt-1">
              {ALL_SCOPES.map((s) => (
                <label key={s} className="inline-flex items-center gap-1 text-xs font-mono">
                  <input
                    type="checkbox"
                    checked={scopes.includes(s)}
                    onChange={(e) =>
                      setScopes((prev) =>
                        e.target.checked ? [...prev, s] : prev.filter((x) => x !== s)
                      )
                    }
                  />
                  {s}
                </label>
              ))}
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#1D2327] mb-1">
            Restrict to Specific Endpoints (leave unchecked for all active endpoints)
          </label>
          <div className="flex flex-wrap gap-3">
            {endpoints.map((ep) => (
              <label key={ep.id} className="inline-flex items-center gap-1.5 text-xs">
                <input
                  type="checkbox"
                  checked={allowedEndpointIds.includes(ep.id)}
                  onChange={(e) =>
                    setAllowedEndpointIds((prev) =>
                      e.target.checked ? [...prev, ep.id] : prev.filter((id) => id !== ep.id)
                    )
                  }
                />
                <span>{ep.name}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] disabled:opacity-60"
          >
            <Plus className="w-3.5 h-3.5" /> {creating ? 'Generating...' : 'Generate Token'}
          </button>
        </div>
      </form>

      {/* Token Registry Table */}
      <div className="bg-white border border-[#C3C4C7] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#C3C4C7] bg-[#F6F7F7] text-[#1D2327]">
              <th className="py-2.5 px-4 font-semibold">Label &amp; Prefix</th>
              <th className="py-2.5 px-3 font-semibold">Scopes</th>
              <th className="py-2.5 px-3 font-semibold">Endpoint Scope</th>
              <th className="py-2.5 px-3 font-semibold">Last Used</th>
              <th className="py-2.5 px-3 font-semibold">Status</th>
              <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F0F1]">
            {tokens.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-sm text-[#50575E]">
                  No access tokens created yet.
                </td>
              </tr>
            ) : (
              tokens.map((tok) => (
                <tr key={tok.id} className="hover:bg-[#F6F7F7]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#1D2327]">{tok.label}</div>
                    <code className="font-mono text-[11px] text-[#50575E]">
                      {tok.tokenPrefix}••••••••
                    </code>
                  </td>
                  <td className="py-3 px-3 font-mono text-[#1D2327]">
                    {tok.scopes.join(' · ')}
                  </td>
                  <td className="py-3 px-3 text-[#50575E] tabular-nums">
                    {tok.allowedEndpointIds.length === 0
                      ? 'All endpoints'
                      : `${tok.allowedEndpointIds.length} endpoint(s)`}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-[#50575E]">
                    {tok.lastUsedAt ? tok.lastUsedAt.slice(0, 19).replace('T', ' ') : 'Never'}
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`font-medium ${
                        tok.revoked ? 'text-[#D63638]' : 'text-[#00A32A]'
                      }`}
                    >
                      {tok.revoked ? 'Revoked' : 'Active'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleRevoke(tok.id)}
                        className="px-2 py-1 text-xs border border-[#C3C4C7] text-[#1D2327] hover:bg-[#F0F0F1]"
                      >
                        {tok.revoked ? 'Restore' : 'Revoke'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteToken(tok.id)}
                        className="p-1.5 border border-[#C3C4C7] text-[#D63638] hover:bg-[#F0F0F1]"
                        title="Delete token"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
