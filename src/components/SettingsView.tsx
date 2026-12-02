import { Globe, RotateCcw, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { adminApi } from '../client/api.ts';
import type { TargetSiteSettings } from '../shared/types.ts';

interface SettingsViewProps {
  settings: TargetSiteSettings;
  onSaveSettings: (payload: Partial<TargetSiteSettings>) => Promise<void>;
  onCleanupLogs: (days: number) => Promise<void>;
  onResetSeed: () => Promise<void>;
}

export function SettingsView({
  settings,
  onSaveSettings,
  onCleanupLogs,
  onResetSeed,
}: SettingsViewProps) {
  const [mode, setMode] = useState(settings.mode);
  const [remoteSiteUrl, setRemoteSiteUrl] = useState(settings.remoteSiteUrl);
  const [remoteUsername, setRemoteUsername] = useState(settings.remoteUsername);
  const [defaultCorsText, setDefaultCorsText] = useState(settings.defaultCorsOrigins.join(', '));
  const [logRetentionDays, setLogRetentionDays] = useState(settings.logRetentionDays);
  const [testingRemote, setTestingRemote] = useState(false);
  const [remoteResult, setRemoteResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        mode,
        remoteSiteUrl,
        remoteUsername,
        defaultCorsOrigins: defaultCorsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        logRetentionDays,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTestRemote = async () => {
    setTestingRemote(true);
    setRemoteResult(null);
    try {
      const res = await adminApi.testRemoteSite(remoteSiteUrl);
      setRemoteResult({ ok: res.ok, message: res.message });
    } catch (err) {
      setRemoteResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingRemote(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <form onSubmit={handleSave} className="bg-white border border-[#C3C4C7] p-5 space-y-5 text-xs">
        <div className="border-b border-[#DCDCDE] pb-3">
          <h2 className="text-sm font-semibold text-[#1D2327]">
            Target Runtime &amp; Global CORS Settings
          </h2>
          <p className="text-[#50575E] mt-0.5">
            Choose whether the control plane manages the built-in Express WP-API runtime or verifies
            connectivity to a remote WordPress installation running the exported plugin.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label
            className={`p-3.5 border cursor-pointer ${
              mode === 'local_runtime'
                ? 'border-[#2271B1] bg-[#F0F6FC]'
                : 'border-[#DCDCDE] hover:bg-[#F6F7F7]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1D2327]">Built-in Sandbox Gateway</span>
              <input
                type="radio"
                name="runtimeMode"
                checked={mode === 'local_runtime'}
                onChange={() => setMode('local_runtime')}
              />
            </div>
            <p className="mt-1 text-[#50575E]">
              Live Express <code className="font-mono">/wp-json/</code> server with token auth,
              CORS, 3-mode transforms, CPT store, and webhook retries.
            </p>
          </label>

          <label
            className={`p-3.5 border cursor-pointer ${
              mode === 'remote_wordpress'
                ? 'border-[#2271B1] bg-[#F0F6FC]'
                : 'border-[#DCDCDE] hover:bg-[#F6F7F7]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#1D2327]">External WordPress Site</span>
              <input
                type="radio"
                name="runtimeMode"
                checked={mode === 'remote_wordpress'}
                onChange={() => setMode('remote_wordpress')}
              />
            </div>
            <p className="mt-1 text-[#50575E]">
              Verify remote <code className="font-mono">/wp-json/wpam-admin/v1/</code> availability
              after installing the exported plugin ZIP.
            </p>
          </label>
        </div>

        {mode === 'remote_wordpress' && (
          <div className="p-4 border border-[#DCDCDE] bg-[#F6F7F7] space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[#1D2327] mb-1">
                  WordPress Site URL
                </label>
                <input
                  value={remoteSiteUrl}
                  onChange={(e) => setRemoteSiteUrl(e.target.value)}
                  placeholder="https://your-wordpress-site.com"
                  className="w-full px-3 py-1.5 border border-[#8C8F94] bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#1D2327] mb-1">
                  WP Admin Username
                </label>
                <input
                  value={remoteUsername}
                  onChange={(e) => setRemoteUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full px-3 py-1.5 border border-[#8C8F94] bg-white"
                />
              </div>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={testingRemote || !remoteSiteUrl.trim()}
                onClick={handleTestRemote}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#2271B1] text-[#2271B1] bg-white hover:bg-[#2271B1] hover:text-white disabled:opacity-60"
              >
                <Globe className="w-3.5 h-3.5" />
                {testingRemote ? 'Checking...' : 'Test /wp-json/ Connectivity'}
              </button>
              {remoteResult && (
                <span className={remoteResult.ok ? 'text-[#00A32A] font-medium' : 'text-[#D63638] font-medium'}>
                  {remoteResult.message}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#DCDCDE]">
          <div>
            <label className="block font-semibold text-[#1D2327] mb-1">
              Default CORS Allowed Origins (comma-separated)
            </label>
            <input
              value={defaultCorsText}
              onChange={(e) => setDefaultCorsText(e.target.value)}
              className="w-full px-3 py-1.5 border border-[#8C8F94] font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#1D2327] mb-1">
              Log Retention Period (days)
            </label>
            <input
              type="number"
              min={1}
              max={365}
              value={logRetentionDays}
              onChange={(e) => setLogRetentionDays(Number(e.target.value))}
              className="w-full px-3 py-1.5 border border-[#8C8F94] font-mono"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-[#2271B1] text-white font-medium hover:bg-[#135E96]"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </form>

      {/* Maintenance Actions */}
      <div className="bg-white border border-[#C3C4C7] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
        <div>
          <h3 className="text-sm font-semibold text-[#1D2327]">Maintenance &amp; Store Controls</h3>
          <p className="text-[#50575E]">
            Prune historical request/delivery logs or restore the initial sample endpoints and CPT
            entries.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onCleanupLogs(logRetentionDays)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#C3C4C7] text-[#1D2327] hover:bg-[#F0F0F1]"
          >
            <Trash2 className="w-3.5 h-3.5" /> Prune Logs (&gt;{logRetentionDays}d)
          </button>
          <button
            type="button"
            onClick={onResetSeed}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#D63638] text-[#D63638] hover:bg-[#FCF0F1]"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset Sample Store
          </button>
        </div>
      </div>
    </div>
  );
}
