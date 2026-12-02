import { Send, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CptEntry, WebhookTarget } from '../shared/types.ts';
import { JsonCodeView } from './JsonHighlighter.tsx';

interface CptStoreViewProps {
  cptEntries: CptEntry[];
  webhooks: WebhookTarget[];
  focusedCptId: string | null;
  onDispatchEntry: (cptId: string, webhookId: string) => Promise<void>;
  onDeleteEntry: (cptId: string) => Promise<void>;
}

export function CptStoreView({
  cptEntries,
  webhooks,
  focusedCptId,
  onDispatchEntry,
  onDeleteEntry,
}: CptStoreViewProps) {
  const postTypes = Array.from(new Set(cptEntries.map((c) => c.postType)));
  const [filterType, setFilterType] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CptEntry | null>(
    cptEntries.find((c) => c.id === focusedCptId) || cptEntries[0] || null
  );
  const [targetWebhookId, setTargetWebhookId] = useState<string>(webhooks[0]?.id || '');
  const [dispatching, setDispatching] = useState(false);

  useEffect(() => {
    if (focusedCptId) {
      const match = cptEntries.find((c) => c.id === focusedCptId);
      if (match) setSelected(match);
    }
  }, [focusedCptId, cptEntries]);

  const filtered = cptEntries.filter((entry) => {
    const matchesType = filterType === 'all' || entry.postType === filterType;
    const matchesSearch =
      entry.postTitle.toLowerCase().includes(search.toLowerCase()) ||
      entry.postType.toLowerCase().includes(search.toLowerCase()) ||
      String(entry.wpPostId).includes(search);
    return matchesType && matchesSearch;
  });

  const handleDispatch = async () => {
    if (!selected || !targetWebhookId) return;
    setDispatching(true);
    try {
      await onDispatchEntry(selected.id, targetWebhookId);
    } finally {
      setDispatching(false);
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
            placeholder="Search CPT entries by post title, ID, or slug..."
            className="w-full max-w-sm px-3 py-1.5 text-sm border border-[#8C8F94]"
          />
          <div className="flex items-center gap-1 p-1 bg-[#F0F0F1] border border-[#DCDCDE]">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`px-3 py-1 text-xs font-medium ${
                filterType === 'all'
                  ? 'bg-white text-[#1D2327] border border-[#C3C4C7]'
                  : 'text-[#50575E]'
              }`}
            >
              All CPTs
            </button>
            {postTypes.map((pt) => (
              <button
                key={pt}
                type="button"
                onClick={() => setFilterType(pt)}
                className={`px-3 py-1 text-xs font-mono ${
                  filterType === pt
                    ? 'bg-white text-[#1D2327] border border-[#C3C4C7]'
                    : 'text-[#50575E]'
                }`}
              >
                {pt}
              </button>
            ))}
          </div>
        </div>
        <span className="text-xs text-[#50575E] tabular-nums">{filtered.length} records</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left CPT Table */}
        <div className="lg:col-span-7 bg-white border border-[#C3C4C7] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#C3C4C7] bg-[#F6F7F7] text-[#1D2327]">
                <th className="py-2.5 px-3 font-semibold">WP ID</th>
                <th className="py-2.5 px-3 font-semibold">Post Title &amp; Type</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold text-right">Created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F0F1]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-sm text-[#50575E]">
                    No Custom Post Type entries stored yet.
                  </td>
                </tr>
              ) : (
                filtered.map((entry) => (
                  <tr
                    key={entry.id}
                    onClick={() => setSelected(entry)}
                    className={`cursor-pointer ${
                      selected?.id === entry.id ? 'bg-[#F0F6FC]' : 'hover:bg-[#F6F7F7]'
                    }`}
                  >
                    <td className="py-3 px-3 font-mono tabular-nums text-[#50575E]">
                      #{entry.wpPostId}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#1D2327]">{entry.postTitle}</div>
                      <code className="font-mono text-[11px] text-[#2271B1]">
                        {entry.postType}
                      </code>
                    </td>
                    <td className="py-3 px-3 text-[#00A32A] font-medium">{entry.postStatus}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#50575E]">
                      {entry.createdAt.slice(0, 10)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Right CPT Detail & Outbound Dispatch Panel */}
        <div className="lg:col-span-5 bg-white border border-[#C3C4C7] flex flex-col">
          {!selected ? (
            <div className="p-8 text-center text-sm text-[#50575E]">
              Select a CPT entry to inspect its clean JSON payload and dispatch it via webhook.
            </div>
          ) : (
            <>
              <div className="px-4 py-3 border-b border-[#DCDCDE] bg-[#F6F7F7] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#1D2327] truncate">
                    {selected.postTitle}
                  </div>
                  <div className="text-xs font-mono text-[#50575E]">
                    ID #{selected.wpPostId} · {selected.postType} · {selected.postStatus}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onDeleteEntry(selected.id);
                    setSelected(null);
                  }}
                  className="p-1.5 border border-[#C3C4C7] text-[#D63638] hover:bg-white shrink-0"
                  title="Delete CPT entry"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="p-4 space-y-4 text-xs flex-1 overflow-y-auto">
                <div className="p-3 border border-[#DCDCDE] bg-[#F6F7F7] space-y-2">
                  <p className="font-semibold text-[#1D2327]">
                    Dispatch CPT Record as Outbound HTTP Payload
                  </p>
                  <div className="flex items-center gap-2">
                    <select
                      value={targetWebhookId}
                      onChange={(e) => setTargetWebhookId(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 border border-[#8C8F94] bg-white text-xs"
                    >
                      {webhooks.map((wh) => (
                        <option key={wh.id} value={wh.id}>
                          {wh.name} ({wh.method})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={dispatching || !targetWebhookId}
                      onClick={handleDispatch}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] disabled:opacity-60 whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {dispatching ? 'Sending...' : 'Dispatch'}
                    </button>
                  </div>
                </div>

                <div>
                  <p className="font-semibold text-[#1D2327] mb-1">Clean Transformed JSON</p>
                  <JsonCodeView
                    value={selected.transformedPayload}
                    theme="dark"
                    maxHeightClass="max-h-64"
                  />
                </div>

                <div>
                  <p className="font-semibold text-[#1D2327] mb-1">WordPress Post Meta</p>
                  <JsonCodeView
                    value={selected.metaFields}
                    theme="light"
                    maxHeightClass="max-h-48"
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
