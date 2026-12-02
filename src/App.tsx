import {
  Activity,
  Database,
  FileArchive,
  Inbox,
  KeyRound,
  Menu,
  Play,
  Send,
  Settings,
  Sliders,
  Webhook,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { adminApi, type AdminStatePayload } from './client/api.ts';
import { CptStoreView } from './components/CptStoreView.tsx';
import { EndpointsView } from './components/EndpointsView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { PluginExporterView } from './components/PluginExporterView.tsx';
import { RequestTesterDrawer } from './components/RequestTesterDrawer.tsx';
import { RequestsView } from './components/RequestsView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { TokensView } from './components/TokensView.tsx';
import { TransformStudioView } from './components/TransformStudioView.tsx';
import { WebhooksView } from './components/WebhooksView.tsx';
import type { EndpointConfig, TokenScope, TransformRule, WebhookTarget } from './shared/types.ts';

type NavTab =
  | 'overview'
  | 'endpoints'
  | 'tokens'
  | 'requests'
  | 'transforms'
  | 'cpt'
  | 'webhooks'
  | 'plugin'
  | 'settings';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
  { id: 'overview', label: 'Analytics & Overview', icon: Activity },
  { id: 'endpoints', label: 'REST Endpoints', icon: Sliders },
  { id: 'tokens', label: 'Access Tokens', icon: KeyRound },
  { id: 'requests', label: 'Request Store', icon: Inbox },
  { id: 'transforms', label: 'Transform Studio', icon: Webhook },
  { id: 'cpt', label: 'CPT Output Store', icon: Database },
  { id: 'webhooks', label: 'Webhook Dispatch', icon: Send },
  { id: 'plugin', label: 'WP Plugin (.ZIP)', icon: FileArchive },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [state, setState] = useState<AdminStatePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [testerOpen, setTesterOpen] = useState(false);
  const [testerEndpointId, setTesterEndpointId] = useState<string | undefined>(undefined);
  const [focusedCptId, setFocusedCptId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const refreshState = useCallback(async () => {
    try {
      const next = await adminApi.getState();
      setState(next);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'Failed to load control plane.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshState();
  }, [refreshState]);

  const handleOpenTester = (endpointId?: string) => {
    setTesterEndpointId(endpointId);
    setTesterOpen(true);
  };

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label || 'Overview';

  return (
    <div className="min-h-screen flex bg-[#F0F0F1] text-[#1D2327]">
      {/* Mobile Sidebar Backdrop */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Classic WordPress wp-admin Dark Navigation Rail */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[240px] bg-[#1D2327] text-[#F0F0F1] flex flex-col transition-transform duration-150 lg:static lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-12 px-4 flex items-center justify-between border-b border-[#2C3338]">
          <span className="font-display font-semibold text-sm tracking-tight text-white whitespace-nowrap">
            WP REST API Manager
          </span>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            className="lg:hidden text-[#A7AAAD] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 py-2 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                className={`w-full px-4 py-2.5 flex items-center gap-3 text-left text-[13px] transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-[#2271B1] text-white font-medium'
                    : 'text-[#F0F0F1] hover:bg-[#2C3338] hover:text-[#72AEE6]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#2C3338] text-[11px] text-[#A7AAAD] space-y-1">
          <div>
            Runtime:{' '}
            <span className="text-white font-medium">
              {state?.settings.mode === 'remote_wordpress' ? 'Remote WP' : 'Local Gateway'}
            </span>
          </div>
          <div className="font-mono tabular-nums">
            {state ? `${state.endpoints.length} routes · ${state.cptEntries.length} CPTs` : 'Loading...'}
          </div>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on Left, Single Primary CTA on Right */}
        <header className="h-12 bg-white border-b border-[#C3C4C7] px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1 text-[#1D2327]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-[#50575E] truncate">
              <span>wp-admin</span>
              <span className="mx-1.5">/</span>
              <span>REST API Manager</span>
              <span className="mx-1.5">/</span>
              <span className="font-semibold text-[#1D2327]">{activeNavLabel}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleOpenTester()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" /> Test HTTP Request
          </button>
        </header>

        {/* WP Admin Dismissible Notice */}
        {notice && (
          <div
            className={`mx-4 lg:mx-6 mt-4 px-4 py-2.5 border bg-white flex items-center justify-between text-xs ${
              notice.type === 'success'
                ? 'border-[#00A32A] text-[#1D2327]'
                : 'border-[#D63638] text-[#D63638]'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-[#50575E] hover:text-[#1D2327] ml-4"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active View Viewport */}
        <main className="flex-1 p-4 lg:p-6">
          {loading || !state ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-24 bg-white border border-[#C3C4C7] animate-pulse" />
                ))}
              </div>
              <div className="h-64 bg-white border border-[#C3C4C7] animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewView
                  state={state}
                  onNavigate={(t) => setActiveTab(t as NavTab)}
                  onOpenTester={handleOpenTester}
                  onRetryDelivery={async (id) => {
                    const updated = await adminApi.retryDelivery(id);
                    await refreshState();
                    showNotice(
                      updated.status === 'delivered' ? 'success' : 'error',
                      `Delivery retry ${updated.status} (Attempt ${updated.attemptCount}/${updated.maxRetries})`
                    );
                  }}
                />
              )}

              {activeTab === 'endpoints' && (
                <EndpointsView
                  endpoints={state.endpoints}
                  transforms={state.transforms}
                  webhooks={state.webhooks}
                  onSaveEndpoint={async (payload: Partial<EndpointConfig>, editId?: string) => {
                    if (editId) {
                      await adminApi.updateEndpoint(editId, payload);
                      showNotice('success', 'Endpoint configuration updated.');
                    } else {
                      await adminApi.createEndpoint(payload);
                      showNotice('success', 'Custom REST endpoint registered.');
                    }
                    await refreshState();
                  }}
                  onDeleteEndpoint={async (id) => {
                    await adminApi.deleteEndpoint(id);
                    await refreshState();
                    showNotice('success', 'Endpoint removed.');
                  }}
                  onToggleStatus={async (ep) => {
                    const nextStatus = ep.status === 'active' ? 'inactive' : 'active';
                    await adminApi.updateEndpoint(ep.id, { status: nextStatus });
                    await refreshState();
                    showNotice('success', `Endpoint "${ep.name}" set to ${nextStatus}.`);
                  }}
                  onOpenTester={(id) => handleOpenTester(id)}
                />
              )}

              {activeTab === 'tokens' && (
                <TokensView
                  tokens={state.tokens}
                  endpoints={state.endpoints}
                  onCreateToken={async (payload: {
                    label: string;
                    scopes: TokenScope[];
                    allowedEndpointIds: string[];
                    expiresInDays: number | null;
                  }) => {
                    const res = await adminApi.createToken(payload);
                    await refreshState();
                    showNotice('success', 'Scoped Bearer access token created.');
                    return res.rawToken;
                  }}
                  onToggleRevoke={async (id) => {
                    const res = await adminApi.toggleRevokeToken(id);
                    await refreshState();
                    showNotice('success', res.revoked ? 'Token revoked.' : 'Token restored.');
                  }}
                  onDeleteToken={async (id) => {
                    await adminApi.deleteToken(id);
                    await refreshState();
                    showNotice('success', 'Token deleted.');
                  }}
                />
              )}

              {activeTab === 'requests' && (
                <RequestsView
                  requests={state.requests}
                  transforms={state.transforms}
                  onTransformRequest={async (reqId, transformId) => {
                    const entry = await adminApi.transformRequestToCpt(reqId, transformId);
                    await refreshState();
                    showNotice('success', `Saved transformed payload to ${entry.postType} (#${entry.wpPostId}).`);
                  }}
                  onOpenTester={() => handleOpenTester()}
                  onInspectCpt={(cptId) => {
                    setFocusedCptId(cptId);
                    setActiveTab('cpt');
                  }}
                />
              )}

              {activeTab === 'transforms' && (
                <TransformStudioView
                  transforms={state.transforms}
                  requests={state.requests}
                  presetSamples={state.presetSamples}
                  onSaveTransform={async (rule: Partial<TransformRule>, editId?: string) => {
                    const saved = editId
                      ? await adminApi.updateTransform(editId, rule)
                      : await adminApi.createTransform(rule);
                    await refreshState();
                    showNotice('success', `Transform rule "${saved.name}" saved.`);
                    return saved;
                  }}
                  onDeleteTransform={async (id) => {
                    await adminApi.deleteTransform(id);
                    await refreshState();
                    showNotice('success', 'Transform rule deleted.');
                  }}
                  onRunTransformOnRequest={async (requestId, transformId) => {
                    const entry = await adminApi.transformRequestToCpt(requestId, transformId);
                    await refreshState();
                    showNotice('success', `Created CPT entry #${entry.wpPostId} (${entry.postType}).`);
                  }}
                />
              )}

              {activeTab === 'cpt' && (
                <CptStoreView
                  cptEntries={state.cptEntries}
                  webhooks={state.webhooks}
                  focusedCptId={focusedCptId}
                  onDispatchEntry={async (cptId, webhookId) => {
                    const delivery = await adminApi.dispatchCptEntry(cptId, webhookId);
                    await refreshState();
                    showNotice(
                      delivery.status === 'delivered' ? 'success' : 'error',
                      `Webhook dispatch ${delivery.status} (HTTP ${delivery.responseCode ?? 'err'}).`
                    );
                  }}
                  onDeleteEntry={async (cptId) => {
                    await adminApi.deleteCptEntry(cptId);
                    await refreshState();
                    showNotice('success', 'CPT entry deleted.');
                  }}
                />
              )}

              {activeTab === 'webhooks' && (
                <WebhooksView
                  webhooks={state.webhooks}
                  deliveries={state.deliveries}
                  onCreateWebhook={async (payload: Partial<WebhookTarget>) => {
                    await adminApi.createWebhook(payload);
                    await refreshState();
                    showNotice('success', 'Outbound webhook target created.');
                  }}
                  onDeleteWebhook={async (id) => {
                    await adminApi.deleteWebhook(id);
                    await refreshState();
                    showNotice('success', 'Webhook target removed.');
                  }}
                  onTestWebhook={async (id) => {
                    const delivery = await adminApi.testWebhook(id);
                    await refreshState();
                    showNotice(
                      delivery.status === 'delivered' ? 'success' : 'error',
                      `Test dispatch ${delivery.status} (HTTP ${delivery.responseCode ?? 'err'}).`
                    );
                  }}
                  onRetryDelivery={async (id) => {
                    const updated = await adminApi.retryDelivery(id);
                    await refreshState();
                    showNotice(
                      updated.status === 'delivered' ? 'success' : 'error',
                      `Manual retry ${updated.status} (Attempt ${updated.attemptCount}/${updated.maxRetries}).`
                    );
                  }}
                />
              )}

              {activeTab === 'plugin' && <PluginExporterView />}

              {activeTab === 'settings' && (
                <SettingsView
                  settings={state.settings}
                  onSaveSettings={async (payload) => {
                    await adminApi.updateSettings(payload);
                    await refreshState();
                    showNotice('success', 'Settings saved.');
                  }}
                  onCleanupLogs={async (days) => {
                    const res = await adminApi.cleanupLogs(days);
                    await refreshState();
                    showNotice(
                      'success',
                      `Pruned ${res.removedRequests} requests and ${res.removedDeliveries} deliveries.`
                    );
                  }}
                  onResetSeed={async () => {
                    await adminApi.resetSeed();
                    await refreshState();
                    showNotice('success', 'Sample store restored.');
                  }}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Live /wp-json/ Request Tester Drawer */}
      {state && (
        <RequestTesterDrawer
          open={testerOpen}
          endpoints={state.endpoints}
          presetSamples={state.presetSamples}
          initialEndpointId={testerEndpointId}
          onClose={() => setTesterOpen(false)}
          onMintQuickToken={async (endpointId) => {
            const res = await adminApi.createToken({
              label: `Tester Token (${new Date().toLocaleTimeString()})`,
              scopes: ['ingest', 'read_cpt', 'dispatch'],
              allowedEndpointIds: [endpointId],
              expiresInDays: 7,
            });
            await refreshState();
            return res.rawToken;
          }}
          onRequestCompleted={refreshState}
        />
      )}
    </div>
  );
}
