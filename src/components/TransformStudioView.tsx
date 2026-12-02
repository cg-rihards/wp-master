import { ArrowRight, Play, Plus, Save, Tag, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { adminApi } from '../client/api.ts';
import type {
  FieldTransformFn,
  IngestedRequest,
  PresetKey,
  TransformMode,
  TransformPreviewResult,
  TransformRule,
  VisualFieldMapping,
} from '../shared/types.ts';
import { JsonCodeEditor, JsonCodeView } from './JsonHighlighter.tsx';

interface TransformStudioViewProps {
  transforms: TransformRule[];
  requests: IngestedRequest[];
  presetSamples: Record<PresetKey, Record<string, unknown>>;
  onSaveTransform: (rule: Partial<TransformRule>, editId?: string) => Promise<TransformRule>;
  onDeleteTransform: (id: string) => Promise<void>;
  onRunTransformOnRequest: (requestId: string, transformId: string) => Promise<void>;
}

const PRESET_OPTIONS: Array<{ key: PresetKey; label: string; desc: string }> = [
  { key: 'stripe_payment', label: 'Stripe Payment Intent', desc: 'Cents-to-currency, customer email & transaction ID' },
  { key: 'shopify_order', label: 'Shopify Order Webhook', desc: 'Order number, totals, line items & financial status' },
  { key: 'github_release', label: 'GitHub Release Event', desc: 'Repo slug, release tag, author & URL' },
  { key: 'hubspot_contact', label: 'HubSpot Contact Lead', desc: 'Full name, email, company & lifecycle stage' },
  { key: 'slack_event', label: 'Slack Event Callback', desc: 'Channel, user ID, message text & timestamp' },
];

const WP_CONTEXT_TAGS: Array<{ tag: string; desc: string }> = [
  { tag: 'datetime', desc: 'ISO-8601 UTC timestamp' },
  { tag: 'timestamp', desc: 'Unix epoch seconds' },
  { tag: 'request_id', desc: 'Generated UUID v4' },
  { tag: 'site_url', desc: 'WordPress site_url()' },
  { tag: 'site_name', desc: 'Blog name' },
  { tag: 'admin_email', desc: 'Site admin email' },
  { tag: 'user_email', desc: 'Current WP user email' },
  { tag: 'post.type', desc: 'Target CPT slug' },
];

interface DetectedPath {
  path: string;
  preview: string;
}

function collectPayloadPaths(obj: unknown, prefix = '', depth = 0): DetectedPath[] {
  if (depth > 4 || obj === null || obj === undefined) return [];
  const results: DetectedPath[] = [];

  if (Array.isArray(obj)) {
    if (obj.length > 0) {
      results.push(...collectPayloadPaths(obj[0], prefix ? `${prefix}.0` : '0', depth + 1));
    }
    return results;
  }

  if (typeof obj === 'object') {
    for (const [key, val] of Object.entries(obj as Record<string, unknown>)) {
      const nextPath = prefix ? `${prefix}.${key}` : key;
      if (val === null || typeof val !== 'object') {
        const str = String(val ?? '');
        results.push({
          path: nextPath,
          preview: str.length > 26 ? `${str.slice(0, 26)}…` : str,
        });
      } else {
        results.push(...collectPayloadPaths(val, nextPath, depth + 1));
      }
      if (results.length >= 24) break;
    }
  }

  return results;
}

export function TransformStudioView({
  transforms,
  requests,
  presetSamples,
  onSaveTransform,
  onDeleteTransform,
  onRunTransformOnRequest,
}: TransformStudioViewProps) {
  const [selectedRuleId, setSelectedRuleId] = useState<string>(transforms[0]?.id || 'new');
  const [name, setName] = useState(transforms[0]?.name || 'New Transform Rule');
  const [description, setDescription] = useState(transforms[0]?.description || '');
  const [mode, setMode] = useState<TransformMode>(transforms[0]?.mode || 'visual');
  const [presetKey, setPresetKey] = useState<PresetKey>(transforms[0]?.presetKey || 'stripe_payment');
  const [fieldMappings, setFieldMappings] = useState<VisualFieldMapping[]>(
    transforms[0]?.fieldMappings || []
  );
  const [templateJson, setTemplateJson] = useState(
    transforms[0]?.templateJson || '{\n  "ingestedAt": "{{datetime}}"\n}'
  );
  const [scriptCode, setScriptCode] = useState(
    transforms[0]?.scriptCode ||
      `return {\n  postTitle: payload.name || 'Transformed Entry',\n  meta: { wpam_source: 'script' },\n  data: payload\n};`
  );
  const [titleTemplate, setTitleTemplate] = useState(transforms[0]?.titleTemplate || '');
  const [targetCptSlug, setTargetCptSlug] = useState(transforms[0]?.targetCptSlug || 'wpam_record');
  const [defaultPostStatus, setDefaultPostStatus] = useState<'publish' | 'draft' | 'pending'>(
    transforms[0]?.defaultPostStatus || 'publish'
  );

  const [sampleJsonText, setSampleJsonText] = useState(() =>
    JSON.stringify(requests[0]?.rawBody || presetSamples.stripe_payment, null, 2)
  );
  const [selectedRequestId, setSelectedRequestId] = useState<string>(requests[0]?.id || '');
  const [preview, setPreview] = useState<TransformPreviewResult | null>(null);
  const [saving, setSaving] = useState(false);

  // Tracks which text field receives clicked merge tags
  const [insertTarget, setInsertTarget] = useState<'template' | 'title' | 'mapping'>('template');
  const templateElRef = useRef<HTMLTextAreaElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const detectedPaths = useMemo(() => {
    try {
      const parsed = JSON.parse(sampleJsonText);
      return collectPayloadPaths(parsed);
    } catch {
      return [];
    }
  }, [sampleJsonText]);

  const loadRuleIntoEditor = (rule: TransformRule) => {
    setSelectedRuleId(rule.id);
    setName(rule.name);
    setDescription(rule.description);
    setMode(rule.mode);
    setPresetKey(rule.presetKey);
    setFieldMappings(rule.fieldMappings);
    setTemplateJson(rule.templateJson);
    setScriptCode(
      rule.scriptCode ||
        `return {\n  postTitle: payload.email || 'Transformed Record',\n  meta: { wpam_mode: 'script' },\n  data: payload\n};`
    );
    setTitleTemplate(rule.titleTemplate);
    setTargetCptSlug(rule.targetCptSlug);
    setDefaultPostStatus(rule.defaultPostStatus);
  };

  const handleNewRule = () => {
    setSelectedRuleId('new');
    setName('Custom Payload Mapper');
    setDescription('');
    setMode('visual');
    setPresetKey('stripe_payment');
    setFieldMappings([
      {
        id: `m_${Date.now()}`,
        sourcePath: '$.email',
        targetField: 'contact.email',
        transformFn: 'lowercase',
        defaultValue: '',
      },
    ]);
    setTemplateJson('{\n  "syncedAt": "{{datetime}}",\n  "site": "{{site_name}}"\n}');
    setScriptCode(
      `return {\n  postTitle: payload.title || 'Custom CPT Entry',\n  meta: { wpam_custom: true },\n  data: payload\n};`
    );
    setTitleTemplate('{{contact.email}}');
    setTargetCptSlug('wpam_record');
    setDefaultPostStatus('publish');
  };

  const handleInsertMergeTag = (rawTag: string, asMappingPath = false) => {
    const token = `{{${rawTag}}}`;

    if (asMappingPath || insertTarget === 'mapping') {
      const cleanField = rawTag.split('.').slice(-1)[0] || 'field';
      setFieldMappings((prev) => [
        ...prev,
        {
          id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          sourcePath: `$.${rawTag}`,
          targetField: `mapped.${cleanField}`,
          transformFn: 'none',
          defaultValue: '',
        },
      ]);
      return;
    }

    if (insertTarget === 'title') {
      const el = titleInputRef.current;
      if (el) {
        const start = el.selectionStart ?? titleTemplate.length;
        const end = el.selectionEnd ?? titleTemplate.length;
        const next = titleTemplate.slice(0, start) + token + titleTemplate.slice(end);
        setTitleTemplate(next);
      } else {
        setTitleTemplate((prev) => (prev ? `${prev} ${token}` : token));
      }
      return;
    }

    // Default: insert into Base Template JSON at cursor
    const el = templateElRef.current;
    if (el) {
      const start = el.selectionStart ?? templateJson.length;
      const end = el.selectionEnd ?? templateJson.length;
      const next = templateJson.slice(0, start) + token + templateJson.slice(end);
      setTemplateJson(next);
    } else {
      setTemplateJson((prev) =>
        prev.trim()
          ? prev.replace(/\}\s*$/, `,\n  "${rawTag.replace(/\./g, '_')}": "${token}"\n}`)
          : `{\n  "${rawTag.replace(/\./g, '_')}": "${token}"\n}`
      );
    }
  };

  const runLivePreview = async () => {
    try {
      const parsedSample = JSON.parse(sampleJsonText);
      const draftRule: TransformRule = {
        id: selectedRuleId,
        name,
        description,
        mode,
        presetKey,
        fieldMappings,
        templateJson,
        scriptCode,
        titleTemplate,
        targetCptSlug,
        defaultPostStatus,
        createdAt: '',
        updatedAt: '',
      };
      const res = await adminApi.previewTransform(draftRule, parsedSample);
      setPreview(res);
    } catch (err) {
      setPreview({
        success: false,
        postTitle: '',
        postType: targetCptSlug,
        postStatus: defaultPostStatus,
        transformedPayload: {},
        metaFields: {},
        error: err instanceof Error ? err.message : 'Invalid sample JSON.',
      });
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      runLivePreview();
    }, 200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mode,
    presetKey,
    fieldMappings,
    templateJson,
    scriptCode,
    titleTemplate,
    targetCptSlug,
    defaultPostStatus,
    sampleJsonText,
  ]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const saved = await onSaveTransform(
        {
          name,
          description,
          mode,
          presetKey,
          fieldMappings,
          templateJson,
          scriptCode,
          titleTemplate,
          targetCptSlug,
          defaultPostStatus,
        },
        selectedRuleId === 'new' ? undefined : selectedRuleId
      );
      setSelectedRuleId(saved.id);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Rule Selector + Mode Tabs */}
      <div className="bg-white border border-[#C3C4C7] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedRuleId}
            onChange={(e) => {
              if (e.target.value === 'new') {
                handleNewRule();
              } else {
                const found = transforms.find((t) => t.id === e.target.value);
                if (found) loadRuleIntoEditor(found);
              }
            }}
            className="px-3 py-1.5 border border-[#8C8F94] bg-white text-sm font-medium min-w-[240px]"
          >
            {transforms.map((tr) => (
              <option key={tr.id} value={tr.id}>
                {tr.name} ({tr.mode})
              </option>
            ))}
            <option value="new">+ Create New Transform Rule</option>
          </select>

          <button
            type="button"
            onClick={handleNewRule}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#C3C4C7] hover:bg-[#F0F0F1]"
          >
            <Plus className="w-3.5 h-3.5" /> New
          </button>

          {selectedRuleId !== 'new' && (
            <button
              type="button"
              onClick={() => onDeleteTransform(selectedRuleId)}
              className="p-1.5 border border-[#C3C4C7] text-[#D63638] hover:bg-[#F0F0F1]"
              title="Delete rule"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F0F0F1] border border-[#DCDCDE]">
            {(
              [
                { id: 'visual', label: '1. Visual Mapper & JSON Template' },
                { id: 'script', label: '2. Code Editor' },
                { id: 'preset', label: '3. Preset Templates' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMode(tab.id)}
                className={`px-3 py-1 text-xs font-medium whitespace-nowrap ${
                  mode === tab.id
                    ? 'bg-white text-[#1D2327] border border-[#C3C4C7]'
                    : 'text-[#50575E] hover:text-[#1D2327]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96] disabled:opacity-60 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save Rule'}
          </button>
        </div>
      </div>

      {/* Metadata & CPT Target Config */}
      <div className="bg-white border border-[#C3C4C7] p-4 grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
        <div>
          <label className="block font-semibold text-[#1D2327] mb-1">Rule Name</label>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-2.5 py-1.5 border border-[#8C8F94]"
          />
        </div>
        <div>
          <label className="block font-semibold text-[#1D2327] mb-1">Target WordPress CPT</label>
          <input
            value={targetCptSlug}
            onChange={(e) => setTargetCptSlug(e.target.value)}
            placeholder="wpam_order"
            className="w-full px-2.5 py-1.5 border border-[#8C8F94] font-mono"
          />
        </div>
        <div>
          <label className="block font-semibold text-[#1D2327] mb-1">
            CPT Post Title Template
          </label>
          <input
            ref={titleInputRef}
            value={titleTemplate}
            onFocus={() => setInsertTarget('title')}
            onChange={(e) => setTitleTemplate(e.target.value)}
            placeholder="Lead: {{fullName}} ({{company}})"
            className="w-full px-2.5 py-1.5 border border-[#8C8F94] font-mono"
          />
        </div>
        <div>
          <label className="block font-semibold text-[#1D2327] mb-1">Default Post Status</label>
          <select
            value={defaultPostStatus}
            onChange={(e) =>
              setDefaultPostStatus(e.target.value as 'publish' | 'draft' | 'pending')
            }
            className="w-full px-2.5 py-1.5 border border-[#8C8F94] bg-white"
          >
            <option value="publish">publish</option>
            <option value="draft">draft</option>
            <option value="pending">pending</option>
          </select>
        </div>
      </div>

      {/* Balanced 2-Zone Split: Left (7 cols) Transform Workbench | Right (5 cols) Source Payload + Live Preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Spacious Transformation Workbench */}
        <div className="xl:col-span-7 space-y-4">
          {/* Context-Aware Dynamic Merge Tags Panel */}
          <div className="bg-white border border-[#C3C4C7]">
            <div className="px-4 py-2.5 border-b border-[#DCDCDE] bg-[#F6F7F7] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Tag className="w-3.5 h-3.5 text-[#2271B1]" />
                <span className="text-xs font-semibold text-[#1D2327]">
                  Context-Aware Merge Tags
                </span>
                <span className="text-[11px] text-[#50575E]">
                  Click to insert into target
                </span>
              </div>
              <div className="flex items-center gap-1 p-0.5 bg-[#F0F0F1] border border-[#DCDCDE] text-[11px]">
                {(
                  [
                    { id: 'template', label: 'Base JSON' },
                    { id: 'title', label: 'Title Template' },
                    { id: 'mapping', label: '+ Visual Row' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInsertTarget(t.id)}
                    className={`px-2 py-0.5 font-medium ${
                      insertTarget === t.id
                        ? 'bg-white text-[#1D2327] border border-[#C3C4C7]'
                        : 'text-[#50575E]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-3 space-y-3 text-xs">
              <div>
                <p className="text-[11px] font-semibold text-[#50575E] mb-1.5">
                  Detected from Source HTTP Payload ({detectedPaths.length} paths)
                </p>
                {detectedPaths.length === 0 ? (
                  <p className="text-[11px] text-[#50575E]">
                    Enter valid JSON in Source Raw HTTP Payload to detect dynamic merge tags.
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                    {detectedPaths.map((item) => (
                      <button
                        key={item.path}
                        type="button"
                        onClick={() => handleInsertMergeTag(item.path)}
                        title={`Value: ${item.preview}`}
                        className="inline-flex items-center gap-1.5 px-2 py-1 border border-[#C3C4C7] bg-[#F6F7F7] hover:border-[#2271B1] hover:bg-[#F0F6FC] font-mono text-[11px] text-[#1D2327] transition-colors"
                      >
                        <span className="text-[#2271B1]">{`{{${item.path}}}`}</span>
                        <span className="text-[#646970] truncate max-w-[110px]">
                          = {item.preview}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[#F0F0F1]">
                <p className="text-[11px] font-semibold text-[#50575E] mb-1.5">
                  WordPress &amp; Runtime Context Tags (supports pipes: {'{{email | lowercase}}'})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {WP_CONTEXT_TAGS.map((item) => (
                    <button
                      key={item.tag}
                      type="button"
                      onClick={() => handleInsertMergeTag(item.tag)}
                      title={item.desc}
                      className="px-2 py-1 border border-[#DCDCDE] bg-white hover:border-[#2271B1] hover:bg-[#F0F6FC] font-mono text-[11px] text-[#135E96]"
                    >
                      {`{{${item.tag}}}`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Mode Editor Card */}
          <div className="bg-white border border-[#C3C4C7]">
            <div className="px-4 py-2.5 border-b border-[#DCDCDE] bg-[#F6F7F7] flex items-center justify-between">
              <span className="text-xs font-semibold text-[#1D2327]">
                {mode === 'visual'
                  ? 'Visual Field Mapper & JSON Template'
                  : mode === 'script'
                    ? 'Sandboxed JS Transform Script'
                    : 'Third-Party Webhook Preset'}
              </span>
              {mode === 'visual' && (
                <button
                  type="button"
                  onClick={() =>
                    setFieldMappings((prev) => [
                      ...prev,
                      {
                        id: `m_${Date.now()}`,
                        sourcePath: detectedPaths[0]?.path ? `$.${detectedPaths[0].path}` : '$.',
                        targetField: '',
                        transformFn: 'none',
                        defaultValue: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[#2271B1] text-white hover:bg-[#135E96]"
                >
                  <Plus className="w-3 h-3" /> Add Field Mapping
                </button>
              )}
            </div>

            <div className="p-4 space-y-4 text-xs">
              {mode === 'visual' && (
                <>
                  {fieldMappings.length === 0 ? (
                    <div className="p-4 border border-dashed border-[#C3C4C7] text-center text-[#50575E]">
                      No visual field mappings yet. Click Add Field Mapping or click a detected
                      payload tag with &quot;+ Visual Row&quot; selected above.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="hidden md:grid grid-cols-12 gap-2 px-2 text-[11px] font-semibold text-[#50575E]">
                        <div className="col-span-4">Source JSONPath / Tag</div>
                        <div className="col-span-3">Target CPT Key</div>
                        <div className="col-span-2">Coercion</div>
                        <div className="col-span-2">Fallback</div>
                        <div className="col-span-1 text-right">Del</div>
                      </div>

                      <datalist id="wpam-source-paths">
                        {detectedPaths.map((d) => (
                          <option key={d.path} value={`$.${d.path}`} />
                        ))}
                      </datalist>

                      {fieldMappings.map((m, idx) => (
                        <div
                          key={m.id}
                          className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-2 border border-[#DCDCDE] bg-[#F6F7F7]"
                        >
                          <div className="md:col-span-4 flex items-center gap-1.5">
                            <input
                              list="wpam-source-paths"
                              value={m.sourcePath}
                              onChange={(e) =>
                                setFieldMappings((prev) =>
                                  prev.map((item, i) =>
                                    i === idx ? { ...item, sourcePath: e.target.value } : item
                                  )
                                )
                              }
                              placeholder="$.data.email or {{email}}"
                              className="w-full px-2 py-1.5 border border-[#8C8F94] bg-white font-mono text-xs"
                            />
                            <ArrowRight className="w-3.5 h-3.5 text-[#8C8F94] hidden md:block shrink-0" />
                          </div>
                          <input
                            value={m.targetField}
                            onChange={(e) =>
                              setFieldMappings((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, targetField: e.target.value } : item
                                )
                              )
                            }
                            placeholder="contact.email"
                            className="md:col-span-3 px-2 py-1.5 border border-[#8C8F94] bg-white font-mono text-xs"
                          />
                          <select
                            value={m.transformFn}
                            onChange={(e) =>
                              setFieldMappings((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? { ...item, transformFn: e.target.value as FieldTransformFn }
                                    : item
                                )
                              )
                            }
                            className="md:col-span-2 px-2 py-1.5 border border-[#8C8F94] bg-white text-xs"
                          >
                            <option value="none">Raw</option>
                            <option value="lowercase">lowercase</option>
                            <option value="uppercase">UPPER</option>
                            <option value="number">Number</option>
                            <option value="boolean">Boolean</option>
                            <option value="iso_date">ISO Date</option>
                            <option value="json_stringify">JSON String</option>
                          </select>
                          <input
                            value={m.defaultValue}
                            onChange={(e) =>
                              setFieldMappings((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, defaultValue: e.target.value } : item
                                )
                              )
                            }
                            placeholder="Default"
                            className="md:col-span-2 px-2 py-1.5 border border-[#8C8F94] bg-white text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setFieldMappings((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="md:col-span-1 flex justify-end text-[#D63638] hover:text-[#B32D2E]"
                            title="Remove mapping"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-1.5 pt-2 border-t border-[#DCDCDE]">
                    <div className="flex items-center justify-between">
                      <label className="font-semibold text-[#1D2327]">
                        Base JSON Template (Merge Tags Highlighted)
                      </label>
                      <span className="text-[11px] text-[#50575E]">
                        Merged before Visual Field Mappings apply
                      </span>
                    </div>
                    <JsonCodeEditor
                      value={templateJson}
                      onChange={setTemplateJson}
                      onCursorFocus={(el) => {
                        templateElRef.current = el;
                        setInsertTarget('template');
                      }}
                      rows={8}
                      theme="dark"
                      allowMergeTags
                      placeholder='{\n  "ingestedAt": "{{datetime}}",\n  "email": "{{email | lowercase}}"\n}'
                    />
                  </div>
                </>
              )}

              {mode === 'script' && (
                <div className="space-y-2">
                  <p className="text-[#50575E]">
                    Receives <code className="font-mono">payload</code>,{' '}
                    <code className="font-mono">helpers.getPath()</code>, and{' '}
                    <code className="font-mono">helpers.mergeTags()</code>. Return{' '}
                    <code className="font-mono">{'{ postTitle, meta, data }'}</code>.
                  </p>
                  <textarea
                    value={scriptCode}
                    onChange={(e) => setScriptCode(e.target.value)}
                    rows={16}
                    spellCheck={false}
                    className="w-full p-3 border border-[#2C3338] font-mono text-xs bg-[#1D2327] text-[#F0F0F1] focus:outline-none"
                  />
                </div>
              )}

              {mode === 'preset' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {PRESET_OPTIONS.map((opt) => (
                    <label
                      key={opt.key}
                      className={`block p-3 border cursor-pointer transition-colors ${
                        presetKey === opt.key
                          ? 'border-[#2271B1] bg-[#F0F6FC]'
                          : 'border-[#DCDCDE] hover:bg-[#F6F7F7]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#1D2327]">{opt.label}</span>
                        <input
                          type="radio"
                          name="presetKey"
                          checked={presetKey === opt.key}
                          onChange={() => {
                            setPresetKey(opt.key);
                            setSampleJsonText(JSON.stringify(presetSamples[opt.key], null, 2));
                          }}
                        />
                      </div>
                      <p className="mt-1 text-[#50575E]">{opt.desc}</p>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Highlighted Source Raw HTTP Payload + Live CPT Output Preview */}
        <div className="xl:col-span-5 space-y-4">
          <div className="bg-white border border-[#C3C4C7]">
            <div className="px-4 py-2.5 border-b border-[#DCDCDE] bg-[#F6F7F7] flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1D2327]">Source Raw HTTP Payload</span>
              <select
                value={selectedRequestId}
                onChange={(e) => {
                  setSelectedRequestId(e.target.value);
                  const found = requests.find((r) => r.id === e.target.value);
                  if (found) {
                    setSampleJsonText(JSON.stringify(found.rawBody, null, 2));
                  }
                }}
                className="max-w-[190px] px-2 py-1 border border-[#8C8F94] bg-white text-[11px]"
              >
                <option value="">Load stored request...</option>
                {requests.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.endpointName} ({r.statusCode})
                  </option>
                ))}
              </select>
            </div>
            <JsonCodeEditor
              value={sampleJsonText}
              onChange={setSampleJsonText}
              rows={11}
              theme="dark"
            />
          </div>

          <div className="bg-white border border-[#C3C4C7] flex flex-col">
            <div className="px-4 py-2.5 border-b border-[#DCDCDE] bg-[#F6F7F7] flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#1D2327]">
                Live WordPress CPT Output Preview
              </span>
              {selectedRequestId && selectedRuleId !== 'new' && (
                <button
                  type="button"
                  onClick={() => onRunTransformOnRequest(selectedRequestId, selectedRuleId)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#2271B1] text-white hover:bg-[#135E96]"
                >
                  <Play className="w-3 h-3" /> Save to CPT Store
                </button>
              )}
            </div>

            <div className="p-4 space-y-3 text-xs">
              {!preview ? (
                <p className="text-[#50575E]">Computing preview...</p>
              ) : !preview.success ? (
                <div className="p-3 border border-[#D63638] bg-[#FCF0F1] text-[#D63638]">
                  {preview.error}
                </div>
              ) : (
                <>
                  <div className="border border-[#DCDCDE] bg-[#F6F7F7] p-3 space-y-1">
                    <div className="text-[#50575E]">
                      CPT: <code className="font-mono text-[#1D2327]">{preview.postType}</code>
                      <span className="mx-1.5">·</span>
                      Status: <span className="font-medium text-[#1D2327]">{preview.postStatus}</span>
                    </div>
                    <div className="font-semibold text-sm text-[#1D2327]">{preview.postTitle}</div>
                  </div>

                  <div>
                    <p className="font-semibold text-[#1D2327] mb-1">Clean Transformed JSON</p>
                    <JsonCodeView
                      value={preview.transformedPayload}
                      theme="dark"
                      maxHeightClass="max-h-60"
                    />
                  </div>

                  <div>
                    <p className="font-semibold text-[#1D2327] mb-1">WordPress Post Meta Fields</p>
                    <JsonCodeView
                      value={preview.metaFields}
                      theme="light"
                      maxHeightClass="max-h-40"
                    />
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
