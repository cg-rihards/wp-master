import { Plus, RefreshCw, Send, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { WebhookDelivery, WebhookTarget } from '../shared/types.ts';
import { JsonCodeEditor, JsonCodeView } from './JsonHighlighter.tsx';

interface WebhooksViewProps {
  webhooks: WebhookTarget[];
  deliveries: WebhookDelivery[];
  onCreateWebhook: (payload: Partial<WebhookTarget>) => Promise<void>;
  onDeleteWebhook: (id: string) => Promise<void>;
  onTestWebhook: (id: string) => Promise<void>;
  onRetryDelivery: (id: string) => Promise<void>;
}

export function WebhooksView({
  webhooks,
  deliveries,
  onCreateWebhook,
  onDeleteWebhook,
  onTestWebhook,
  onRetryDelivery,
}: WebhooksViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('sandbox://echo');
  const [method, setMethod] = useState<'POST' | 'PUT' | 'PATCH'>('POST');
  const [secret, setSecret] = useState('');
  const [maxRetries, setMaxRetries] = useState(3);
  const [timeoutMs, setTimeoutMs] = useState(5000);
  const [payloadTemplate, setPayloadTemplate] = useState('');
  const [inspectedDelivery, setInspectedDelivery] = useState<WebhookDelivery | null>(null);
  const [saving, setSaving] = useState(false);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onCreateWebhook({
        name,
        url,
        method,
        secret,
        maxRetries,
        timeoutMs,
        payloadTemplate,
      });
      setModalOpen(false);
      setName('');
      setSecret('');
      setPayloadTemplate('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Webhook Targets */}
      <div className="space-y-3">
        <div className="bg-white border border-[#C3C4C7] p-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#1D2327]">
              Outbound Webhook Subscriptions
            </h2>
            <p className="text-xs text-[#50575E]">
              Supports HMAC-SHA256 signing, custom payload templates, and exponential backoff retries
              (10s → 30s → 90s).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Add Webhook Target
          </button>
        </div>

        <div className="bg-white border border-[#C3C4C7] overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#C3C4C7] bg-[#F6F7F7] text-[#1D2327]">
                <th className="py-2.5 px-4 font-semibold">Webhook Name &amp; URL</th>
                <th className="py-2.5 px-3 font-semibold">Method</th>
                <th className="py-2.5 px-3 font-semibold text-right">Retries</th>
                <th className="py-2.5 px-3 font-semibold text-right">Timeout</th>
                <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F0F1]">
              {webhooks.map((wh) => (
                <tr key={wh.id} className="hover:bg-[#F6F7F7]">
                  <td className="py-3 px-4">
                    <div className="font-semibold text-[#1D2327]">{wh.name}</div>
                    <code className="font-mono text-[11px] text-[#2271B1]">{wh.url}</code>
                  </td>
                  <td className="py-3 px-3 font-mono font-medium">{wh.method}</td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {wh.maxRetries}x
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {wh.timeoutMs} ms
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onTestWebhook(wh.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-[#2271B1] text-[#2271B1] hover:bg-[#2271B1] hover:text-white transition-colors"
                      >
                        <Send className="w-3 h-3" /> Test Dispatch
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWebhook(wh.id)}
                        className="p-1.5 border border-[#C3C4C7] text-[#D63638] hover:bg-[#F0F0F1]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delivery & Retry Queue Log */}
      <div className="bg-white border border-[#C3C4C7]">
        <div className="px-4 py-3 border-b border-[#DCDCDE] bg-[#F6F7F7] flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1D2327]">
            Delivery History &amp; Retry Queue
          </h2>
          <span className="text-xs text-[#50575E] tabular-nums">{deliveries.length} events</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#C3C4C7] bg-[#F6F7F7] text-[#1D2327]">
                <th className="py-2.5 px-4 font-semibold">Timestamp</th>
                <th className="py-2.5 px-3 font-semibold">Target</th>
                <th className="py-2.5 px-3 font-semibold">Status</th>
                <th className="py-2.5 px-3 font-semibold text-right">Attempt</th>
                <th className="py-2.5 px-3 font-semibold text-right">HTTP</th>
                <th className="py-2.5 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F0F1]">
              {deliveries.map((del) => (
                <tr key={del.id} className="hover:bg-[#F6F7F7]">
                  <td className="py-3 px-4 font-mono tabular-nums text-[#50575E] whitespace-nowrap">
                    {del.createdAt.slice(0, 19).replace('T', ' ')}
                  </td>
                  <td className="py-3 px-3">
                    <div className="font-semibold text-[#1D2327]">{del.webhookName}</div>
                    <div className="font-mono text-[11px] text-[#50575E]">
                      {del.cptEntryId ? `CPT ${del.cptEntryId}` : 'Manual test'} · {del.targetUrl}
                    </div>
                  </td>
                  <td className="py-3 px-3">
                    <span
                      className={`font-medium ${
                        del.status === 'delivered'
                          ? 'text-[#00A32A]'
                          : del.status === 'retrying'
                            ? 'text-[#996800]'
                            : 'text-[#D63638]'
                      }`}
                    >
                      {del.status}
                    </span>
                    {del.nextRetryAt && (
                      <div className="text-[11px] font-mono text-[#50575E]">
                        Next retry {del.nextRetryAt.slice(11, 19)}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {del.attemptCount}/{del.maxRetries}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {del.responseCode ?? '—'}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setInspectedDelivery(del)}
                        className="px-2 py-1 border border-[#C3C4C7] hover:bg-[#F0F0F1]"
                      >
                        Payload
                      </button>
                      {del.status !== 'delivered' && (
                        <button
                          type="button"
                          onClick={() => onRetryDelivery(del.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-[#2271B1] text-[#2271B1] hover:bg-[#2271B1] hover:text-white"
                        >
                          <RefreshCw className="w-3 h-3" /> Retry Now
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Webhook Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#C3C4C7] w-full max-w-xl">
            <div className="px-5 py-3.5 border-b border-[#DCDCDE] flex items-center justify-between bg-[#F6F7F7]">
              <h3 className="text-sm font-semibold text-[#1D2327]">Add Outbound Webhook</h3>
              <button type="button" onClick={() => setModalOpen(false)}>
                <X className="w-4 h-4 text-[#50575E]" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-[#1D2327] mb-1">Webhook Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., CRM Sync Endpoint"
                  className="w-full px-3 py-1.5 border border-[#8C8F94] text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1D2327] mb-1">
                  Destination URL (use public https:// or sandbox://echo / sandbox://echo-fail)
                </label>
                <input
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="w-full px-3 py-1.5 border border-[#8C8F94] font-mono text-sm"
                />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-[#1D2327] mb-1">Method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as 'POST' | 'PUT' | 'PATCH')}
                    className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white"
                  >
                    <option value="POST">POST</option>
                    <option value="PUT">PUT</option>
                    <option value="PATCH">PATCH</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#1D2327] mb-1">Max Retries</label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 border border-[#8C8F94] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#1D2327] mb-1">Timeout (ms)</label>
                  <input
                    type="number"
                    min={1000}
                    max={30000}
                    value={timeoutMs}
                    onChange={(e) => setTimeoutMs(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 border border-[#8C8F94] font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#1D2327] mb-1">
                  HMAC Signing Secret (optional, auto-generated if empty)
                </label>
                <input
                  type="password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  className="w-full px-3 py-1.5 border border-[#8C8F94] font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1D2327] mb-1">
                  Custom JSON Payload Template (optional, supports context merge tags like{' '}
                  <code className="font-mono">{'{{post.title}}'}</code>)
                </label>
                <JsonCodeEditor
                  value={payloadTemplate}
                  onChange={setPayloadTemplate}
                  rows={6}
                  theme="dark"
                  allowMergeTags
                  placeholder='{\n  "event": "cpt_dispatched",\n  "title": "{{post.title}}",\n  "site": "{{site_url}}",\n  "data": {{data}}\n}'
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[#DCDCDE]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-3 py-1.5 border border-[#C3C4C7]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-1.5 bg-[#2271B1] text-white font-medium hover:bg-[#135E96]"
                >
                  {saving ? 'Saving...' : 'Save Webhook'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delivery Payload Inspector */}
      {inspectedDelivery && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white border border-[#C3C4C7] w-full max-w-2xl max-h-[85vh] flex flex-col">
            <div className="px-4 py-3 border-b border-[#DCDCDE] flex items-center justify-between bg-[#F6F7F7]">
              <span className="text-sm font-semibold text-[#1D2327]">
                Webhook Delivery: {inspectedDelivery.webhookName}
              </span>
              <button type="button" onClick={() => setInspectedDelivery(null)}>
                <X className="w-4 h-4 text-[#50575E]" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              {inspectedDelivery.errorMessage && (
                <div className="p-2.5 border border-[#D63638] bg-[#FCF0F1] text-[#D63638]">
                  {inspectedDelivery.errorMessage}
                </div>
              )}
              <div>
                <p className="font-semibold mb-1">Request Headers</p>
                <JsonCodeView
                  value={inspectedDelivery.requestHeaders}
                  theme="light"
                  maxHeightClass="max-h-40"
                />
              </div>
              <div>
                <p className="font-semibold mb-1">Dispatched Payload</p>
                <JsonCodeView
                  value={inspectedDelivery.requestPayload}
                  theme="dark"
                  maxHeightClass="max-h-60"
                />
              </div>
              {inspectedDelivery.responseBody && (
                <div>
                  <p className="font-semibold mb-1">
                    Response Body (HTTP {inspectedDelivery.responseCode})
                  </p>
                  <JsonCodeView
                    value={inspectedDelivery.responseBody}
                    theme="light"
                    maxHeightClass="max-h-40"
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
