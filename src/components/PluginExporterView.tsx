import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { adminApi } from '../client/api.ts';
import type { PluginFileSpec } from '../shared/types.ts';
import { JsonCodeView } from './JsonHighlighter.tsx';

export function PluginExporterView() {
  const [files, setFiles] = useState<PluginFileSpec[]>([]);
  const [activePath, setActivePath] = useState<string>('wp-rest-api-manager.php');
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    adminApi
      .getPluginFiles()
      .then((res) => {
        setFiles(res.files);
        if (res.files.length > 0) {
          setActivePath(res.files[0].path);
        }
      })
      .finally(() => setLoading(false));
  }, []);

  const activeFile = files.find((f) => f.path === activePath) || files[0];

  const handleCopyFile = async () => {
    if (!activeFile) return;
    await navigator.clipboard.writeText(activeFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#C3C4C7] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#1D2327]">
            PSR-4 WordPress Plugin Build &amp; ZIP Exporter
          </h2>
          <p className="text-xs text-[#50575E]">
            Includes context-aware autoloading, custom <code className="font-mono">dbDelta()</code>{' '}
            tables, CORS handler, SHA-256 Bearer auth, CPT registration, WP-Cron retries, WP-CLI
            commands, and your live exported endpoint/transform config.
          </p>
        </div>
        <a
          href="/api/admin/plugin/download"
          download="wp-rest-api-manager.zip"
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" /> Download Plugin (.zip)
        </a>
      </div>

      {loading ? (
        <div className="bg-white border border-[#C3C4C7] p-8 text-center text-sm text-[#50575E]">
          Generating PSR-4 plugin files...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* File Explorer */}
          <div className="lg:col-span-4 bg-white border border-[#C3C4C7] overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[#DCDCDE] bg-[#F6F7F7] text-xs font-semibold text-[#1D2327]">
              wp-rest-api-manager/ ({files.length} files)
            </div>
            <div className="divide-y divide-[#F0F0F1] max-h-[600px] overflow-y-auto">
              {files.map((file) => (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setActivePath(file.path)}
                  className={`w-full text-left px-3.5 py-2.5 flex items-start gap-2.5 transition-colors ${
                    activeFile?.path === file.path ? 'bg-[#F0F6FC]' : 'hover:bg-[#F6F7F7]'
                  }`}
                >
                  <FileCode2 className="w-4 h-4 text-[#2271B1] mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-medium text-[#1D2327] truncate">
                      {file.path}
                    </div>
                    <div className="text-[11px] text-[#50575E] truncate">{file.category}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Code Viewer */}
          <div className="lg:col-span-8 bg-white border border-[#C3C4C7] flex flex-col">
            {activeFile && (
              <>
                <div className="px-4 py-2.5 border-b border-[#DCDCDE] bg-[#F6F7F7] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <code className="font-mono text-xs font-semibold text-[#1D2327]">
                      {activeFile.path}
                    </code>
                    <p className="text-[11px] text-[#50575E] truncate">{activeFile.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyFile}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-[#C3C4C7] bg-white hover:bg-[#F0F0F1] shrink-0"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-[#00A32A]" /> : <Copy className="w-3.5 h-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                {activeFile.path.endsWith('.json') ? (
                  <JsonCodeView
                    value={activeFile.content}
                    theme="dark"
                    maxHeightClass="max-h-[580px]"
                    showCopy={false}
                  />
                ) : (
                  <pre className="p-4 text-xs font-mono bg-[#1D2327] text-[#F0F0F1] overflow-auto max-h-[580px] leading-relaxed">
                    {activeFile.content}
                  </pre>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
