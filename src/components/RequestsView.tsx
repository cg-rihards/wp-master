import { Eye, Play, Wand2, X } from 'lucide-react';
import { useState } from 'react';
import type { IngestedRequest, TransformRule } from '../shared/types.ts';

interface RequestsViewProps {
  requests: IngestedRequest[];
  transforms: TransformRule[];
  onTransformRequest: (requestId: string, transformId: string) => Promise<void>;
  onOpenTester: () => void;
  onInspectCpt: (cptId: string) => void;
}

export function RequestsView({
  requests,
  transforms,
  onTransformRequest,
  onOpenTester,
  onInspectCpt,
}: RequestsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | '2xx' | 'error'>('all');
  const [selected, setSelected] = useState<IngestedRequest | null>(null);
  const [chosenTransformId, setChosenTransformId] = useState<string>(transforms[0]?.id || '');
  const [running, setRunning] = useState(false);

  const filtered = requests.filter((req) => {
    const matchesSearch =
      req.endpointName.toLowerCase().includes(search.toLowerCase()) ||
      req.path.toLowerCase().includes(search.toLowerCase()) ||
      req.ipAddress.includes(search);
    const matchesStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === '2xx'
          ? req.statusCode >= 200 && req.statusCode < 300
          : req.statusCode >= 400;
    return matchesSearch && matchesStatus;
  });

  const handleTransform = async (reqId: string) => {
    if (!chosenTransformId) return;
    setRunning(true);
    try {
      await onTransformRequest(reqId, chosenTransformId);
      setSelected(null);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#C3C4C7] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ingested requests by route, endpoint, or IP..."
            className="w-full max-w-sm px-3 py-1.5 text-sm border border-[#8C8F94]"
          />
          <div className="flex items-center gap-1 p-1 bg-[#F0F0F1] border border-[#DCDCDE]">
            {(['all', '2xx', 'error'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setStatusFilter(mode)}
                className={`px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === mode
                    ? 'bg-white text-[#1D2327] border border-[#C3C4C7]'
                    : 'text-[#50575E] hover:text-[#1D2327]'
                }`}
              >
                {mode === 'all' ? 'All Requests' : mode === '2xx' ? '2xx Success' : '4xx / 5xx Errors'}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenTester}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] whitespace-nowrap shrink-0"
        >
          <Play className="w-3.5 h-3.5" /> Live HTTP Request Tester
        </button>
      </div>

      <div className="bg-white border border-[#C3C4C7] overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#C3C4C7] bg-[#F6F7F7] text-[#1D2327]">
              <th className="py-2.5 px-4 font-semibold">Timestamp</th>
              <th className="py-2.5 px-3 font-semibold">Method &amp; Route</th>
              <th className="py-2.5 px-3 font-semibold">Auth Status</th>
              <th className="py-2.5 px-3 font-semibold text-right">HTTP</th>
              <th className="py-2.5 px-3 font-semibold">Transform / CPT</th>
              <th className="py-2.5 px-3 font-semibold text-right">Latency</th>
              <th className="py-2.5 px-4 font-semibold text-right">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#F0F0F1]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-sm text-[#50575E]">
                  No stored HTTP requests match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((req) => (
                <tr key={req.id} className="hover:bg-[#F6F7F7]">
                  <td className="py-3 px-4 font-mono tabular-nums text-[#50575E] whitespace-nowrap">
                    {req.createdAt.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-[#1D2327]">{req.endpointName}</div>
                    <code className="font-mono text-[11px] text-[#2271B1]">
                      {req.method} {req.path}
                    </code>
                    <div className="text-[11px] text-[#50575E] font-mono">IP {req.ipAddress}</div>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`font-medium ${
                        req.authStatus === 'authenticated' || req.authStatus === 'public'
                          ? 'text-[#00A32A]'
                          : 'text-[#D63638]'
                      }`}
                    >
                      {req.authStatus}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1D2327]">
                    {req.statusCode}
                  </td>
                  <td className="py-3 px-3">
                    <div className="text-[#1D2327]">{req.transformStatus}</div>
                    {req.cptRecordId && (
                      <button
                        type="button"
                        onClick={() => onInspectCpt(req.cptRecordId!)}
                        className="font-mono text-[11px] text-[#2271B1] hover:underline"
                      >
                        View {req.cptRecordId}
                      </button>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#50575E]">
                    {req.latencyMs} ms
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(req);
                        if (!chosenTransformId && transforms[0]) {
                          setChosenTransformId(transforms[0].id);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-[#C3C4C7] text-[#1D2327] hover:bg-[#F0F0F1]"
                    >
                      <Eye className="w-3.5 h-3.5" /> Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Request Payload Inspector Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#C3C4C7] w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="px-5 py-3.5 border-b border-[#DCDCDE] flex items-center justify-between bg-[#F6F7F7]">
              <div>
                <h3 className="text-sm font-semibold text-[#1D2327]">
                  Stored HTTP Request: {selected.endpointName}
                </h3>
                <p className="text-xs font-mono text-[#50575E]">
                  {selected.method} {selected.path} · HTTP {selected.statusCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="p-1 text-[#50575E] hover:text-[#1D2327]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {selected.errorMessage && (
                <div className="p-3 border border-[#D63638] bg-[#FCF0F1] text-[#D63638]">
                  {selected.errorMessage}
                </div>
              )}

              <div>
                <p className="font-semibold text-[#1D2327] mb-1">Headers</p>
                <pre className="p-3 bg-[#F6F7F7] border border-[#DCDCDE] font-mono overflow-x-auto">
                  {JSON.stringify(selected.headers, null, 2)}
                </pre>
              </div>

              <div>
                <p className="font-semibold text-[#1D2327] mb-1">Raw Request Body</p>
                <pre className="p-3 bg-[#F6F7F7] border border-[#DCDCDE] font-mono overflow-x-auto max-h-64">
                  {JSON.stringify(selected.rawBody, null, 2)}
                </pre>
              </div>

              <div className="pt-3 border-t border-[#DCDCDE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1">
                  <select
                    value={chosenTransformId}
                    onChange={(e) => setChosenTransformId(e.target.value)}
                    className="flex-1 max-w-xs px-2.5 py-1.5 border border-[#8C8F94] bg-white text-xs"
                  >
                    {transforms.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.name} ({tr.targetCptSlug})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={running || !chosenTransformId}
                    onClick={() => handleTransform(selected.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] disabled:opacity-60"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    {running ? 'Transforming...' : 'Transform & Save as CPT'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="px-3 py-1.5 text-xs border border-[#C3C4C7] text-[#1D2327] hover:bg-[#F0F0F1]"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
