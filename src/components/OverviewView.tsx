import { ArrowRight, RefreshCw } from 'lucide-react';
import type { AdminStatePayload } from '../client/api.ts';

interface OverviewViewProps {
  state: AdminStatePayload;
  onNavigate: (tab: string) => void;
  onOpenTester: (endpointId?: string) => void;
  onRetryDelivery: (deliveryId: string) => Promise<void>;
}

export function OverviewView({
  state,
  onNavigate,
  onOpenTester,
  onRetryDelivery,
}: OverviewViewProps) {
  const { analytics, requests, deliveries } = state;
  const maxHits = Math.max(1, ...analytics.requestsByEndpoint.map((e) => e.hits));

  return (
    <div className="space-y-6">
      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#C3C4C7] p-4">
          <p className="text-xs font-medium text-[#50575E]">Ingested Requests</p>
          <p className="mt-1 text-2xl font-semibold text-[#1D2327] font-mono tabular-nums">
            {analytics.totalRequests}
          </p>
          <p className="mt-1 text-xs text-[#50575E] tabular-nums">
            Avg latency {analytics.avgLatencyMs} ms
          </p>
        </div>

        <div className="bg-white border border-[#C3C4C7] p-4">
          <p className="text-xs font-medium text-[#50575E]">Auth Pass Rate</p>
          <p className="mt-1 text-2xl font-semibold text-[#1D2327] font-mono tabular-nums">
            {analytics.authPassRate}%
          </p>
          <p className="mt-1 text-xs text-[#50575E] tabular-nums">
            {analytics.unauthorizedRequests} rejected attempts
          </p>
        </div>

        <div className="bg-white border border-[#C3C4C7] p-4">
          <p className="text-xs font-medium text-[#50575E]">Stored CPT Records</p>
          <p className="mt-1 text-2xl font-semibold text-[#1D2327] font-mono tabular-nums">
            {analytics.totalCptEntries}
          </p>
          <p className="mt-1 text-xs text-[#50575E] tabular-nums">
            Across {analytics.cptBreakdown.length} custom post types
          </p>
        </div>

        <div className="bg-white border border-[#C3C4C7] p-4">
          <p className="text-xs font-medium text-[#50575E]">Webhook Delivery Rate</p>
          <p className="mt-1 text-2xl font-semibold text-[#1D2327] font-mono tabular-nums">
            {analytics.deliverySuccessRate}%
          </p>
          <p className="mt-1 text-xs text-[#50575E] tabular-nums">
            {analytics.retryingDeliveries} retrying · {analytics.failedDeliveries} failed
          </p>
        </div>
      </div>

      {/* Endpoint Throughput + Status / CPT Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-[#C3C4C7]">
          <div className="px-4 py-3 border-b border-[#DCDCDE] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1D2327]">Traffic by Custom Endpoint</h2>
            <button
              type="button"
              onClick={() => onNavigate('endpoints')}
              className="text-xs font-medium text-[#2271B1] hover:text-[#135E96] flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Manage Endpoints <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="p-4 space-y-3">
            {analytics.requestsByEndpoint.length === 0 ? (
              <p className="text-sm text-[#50575E]">No endpoints configured yet.</p>
            ) : (
              analytics.requestsByEndpoint.map((ep) => {
                const pct = Math.round((ep.hits / maxHits) * 100);
                return (
                  <div key={ep.endpointId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-4">
                      <div className="min-w-0 truncate">
                        <span className="font-medium text-[#1D2327]">{ep.name}</span>
                        <span className="mx-1.5 text-[#8C8F94]">·</span>
                        <code className="font-mono text-[#50575E]">{ep.route}</code>
                      </div>
                      <span className="font-mono tabular-nums text-[#1D2327] shrink-0">
                        {ep.hits} hits
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#F0F0F1] overflow-hidden">
                      <div
                        className="h-full bg-[#2271B1] transition-all duration-200"
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="bg-white border border-[#C3C4C7]">
          <div className="px-4 py-3 border-b border-[#DCDCDE]">
            <h2 className="text-sm font-semibold text-[#1D2327]">HTTP Status &amp; CPT Distribution</h2>
          </div>
          <div className="p-4 space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#50575E]">Response Status Codes</p>
              <div className="divide-y divide-[#F0F0F1] border border-[#DCDCDE]">
                {analytics.statusDistribution.map((row) => (
                  <div
                    key={row.bucket}
                    className="px-3 py-2 flex items-center justify-between text-xs"
                  >
                    <span className="font-mono font-medium text-[#1D2327]">{row.bucket}</span>
                    <span className="font-mono tabular-nums text-[#50575E]">{row.count}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-[#50575E]">CPT Storage Breakdown</p>
              <div className="divide-y divide-[#F0F0F1] border border-[#DCDCDE]">
                {analytics.cptBreakdown.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-[#50575E]">No CPT entries saved yet.</div>
                ) : (
                  analytics.cptBreakdown.map((item) => (
                    <div
                      key={item.postType}
                      className="px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <code className="font-mono text-[#1D2327]">{item.postType}</code>
                      <span className="font-mono tabular-nums text-[#50575E]">
                        {item.count} posts
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Recent Ingested Requests + Webhook Retry Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-[#C3C4C7]">
          <div className="px-4 py-3 border-b border-[#DCDCDE] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1D2327]">Recent HTTP Ingestion Log</h2>
            <button
              type="button"
              onClick={() => onOpenTester()}
              className="px-2.5 py-1 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] transition-colors whitespace-nowrap shrink-0"
            >
              Send Test Request
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCDCDE] bg-[#F6F7F7] text-[#50575E]">
                  <th className="py-2 px-3 font-medium">Endpoint</th>
                  <th className="py-2 px-3 font-medium">Auth</th>
                  <th className="py-2 px-3 font-medium text-right">Status</th>
                  <th className="py-2 px-3 font-medium text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F1]">
                {requests.slice(0, 6).map((req) => (
                  <tr key={req.id} className="hover:bg-[#F6F7F7]">
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#1D2327] truncate max-w-[200px]">
                        {req.endpointName}
                      </div>
                      <div className="font-mono text-[11px] text-[#50575E] truncate max-w-[200px]">
                        {req.method} {req.path}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[#50575E]">
                      <span
                        className={
                          req.authStatus === 'unauthorized'
                            ? 'text-[#D63638] font-medium'
                            : 'text-[#00A32A] font-medium'
                        }
                      >
                        {req.authStatus}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#1D2327]">
                      {req.statusCode}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#50575E]">
                      {req.latencyMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-[#C3C4C7]">
          <div className="px-4 py-3 border-b border-[#DCDCDE] flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1D2327]">Outbound Webhook Deliveries</h2>
            <button
              type="button"
              onClick={() => onNavigate('webhooks')}
              className="text-xs font-medium text-[#2271B1] hover:text-[#135E96] flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              View Queue <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DCDCDE] bg-[#F6F7F7] text-[#50575E]">
                  <th className="py-2 px-3 font-medium">Target</th>
                  <th className="py-2 px-3 font-medium">State</th>
                  <th className="py-2 px-3 font-medium text-right">Attempts</th>
                  <th className="py-2 px-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F0F1]">
                {deliveries.slice(0, 6).map((del) => (
                  <tr key={del.id} className="hover:bg-[#F6F7F7]">
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-[#1D2327] truncate max-w-[180px]">
                        {del.webhookName}
                      </div>
                      <div className="font-mono text-[11px] text-[#50575E] truncate max-w-[180px]">
                        {del.targetUrl}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={
                          del.status === 'delivered'
                            ? 'text-[#00A32A] font-medium'
                            : del.status === 'retrying'
                              ? 'text-[#996800] font-medium'
                              : 'text-[#D63638] font-medium'
                        }
                      >
                        {del.status} {del.responseCode ? `(${del.responseCode})` : ''}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#50575E]">
                      {del.attemptCount}/{del.maxRetries}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      {del.status !== 'delivered' ? (
                        <button
                          type="button"
                          onClick={() => onRetryDelivery(del.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-[#C3C4C7] text-[#2271B1] hover:bg-[#F6F7F7]"
                        >
                          <RefreshCw className="w-3 h-3" /> Retry
                        </button>
                      ) : (
                        <span className="text-[#50575E] font-mono tabular-nums">
                          {del.latencyMs ?? 0} ms
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
