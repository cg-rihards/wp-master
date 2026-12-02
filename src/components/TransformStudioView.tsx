import { Play, Plus, Save, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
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
    setTemplateJson('{\n  "syncedAt": "{{datetime}}"\n}');
    setScriptCode(
      `return {\n  postTitle: payload.title || 'Custom CPT Entry',\n  meta: { wpam_custom: true },\n  data: payload\n};`
    );
    setTitleTemplate('{{contact.email}}');
    setTargetCptSlug('wpam_record');
    setDefaultPostStatus('publish');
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
    }, 220);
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

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#F0F0F1] border border-[#DCDCDE]">
            {(
              [
                { id: 'visual', label: '1. Visual Mapper' },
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
          <label className="block font-semibold text-[#1D2327] mb-1">CPT Post Title Template</label>
          <input
            value={titleTemplate}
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

      {/* 3-Column Split Studio: Sample Input | Mode Editor | Live Transformed Output */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Raw Input Payload */}
        <div className="xl:col-span-4 bg-white border border-[#C3C4C7] flex flex-col">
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
              className="max-w-[170px] px-2 py-1 border border-[#8C8F94] bg-white text-[11px]"
            >
              <option value="">Load stored request...</option>
              {requests.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.endpointName} ({r.statusCode})
                </option>
              ))}
            </select>
          </div>
          <textarea
            value={sampleJsonText}
            onChange={(e) => setSampleJsonText(e.target.value)}
            spellCheck={false}
            rows={18}
            className="flex-1 w-full p-3 font-mono text-xs bg-white focus:outline-none resize-none"
          />
        </div>

        {/* Center: Mode-Specific Transformation Controls */}
        <div className="xl:col-span-4 bg-white border border-[#C3C4C7] flex flex-col">
          <div className="px-4 py-2.5 border-b border-[#DCDCDE] bg-[#F6F7F7]">
            <span className="text-xs font-semibold text-[#1D2327]">
              {mode === 'visual'
                ? 'Visual Field Mapper & JSON Template'
                : mode === 'script'
                  ? 'Sandboxed JS Transform Script'
                  : 'Third-Party Webhook Preset'}
            </span>
          </div>

          <div className="p-4 flex-1 overflow-y-auto space-y-4 text-xs">
            {mode === 'visual' && (
              <>
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#1D2327]">JSONPath Field Mappings</span>
                  <button
                    type="button"
                    onClick={() =>
                      setFieldMappings((prev) => [
                        ...prev,
                        {
                          id: `m_${Date.now()}`,
                          sourcePath: '$.',
                          targetField: '',
                          transformFn: 'none',
                          defaultValue: '',
                        },
                      ])
                    }
                    className="text-[#2271B1] font-medium hover:underline"
                  >
                    + Add Mapping
                  </button>
                </div>

                <div className="space-y-2.5">
                  {fieldMappings.map((m, idx) => (
                    <div key={m.id} className="p-2.5 border border-[#DCDCDE] bg-[#F6F7F7] space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          value={m.sourcePath}
                          onChange={(e) =>
                            setFieldMappings((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, sourcePath: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Source $.data.email"
                          className="px-2 py-1 border border-[#8C8F94] bg-white font-mono"
                        />
                        <input
                          value={m.targetField}
                          onChange={(e) =>
                            setFieldMappings((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, targetField: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Target contact.email"
                          className="px-2 py-1 border border-[#8C8F94] bg-white font-mono"
                        />
                      </div>
                      <div className="flex items-center gap-2">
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
                          className="px-2 py-1 border border-[#8C8F94] bg-white"
                        >
                          <option value="none">No coercion</option>
                          <option value="lowercase">lowercase</option>
                          <option value="uppercase">UPPERCASE</option>
                          <option value="number">number</option>
                          <option value="boolean">boolean</option>
                          <option value="iso_date">ISO date</option>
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
                          placeholder="Fallback default"
                          className="flex-1 px-2 py-1 border border-[#8C8F94] bg-white"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setFieldMappings((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-[#D63638] hover:underline"
                        >
                          Del
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <label className="block font-semibold text-[#1D2327] mb-1">
                    Base Template JSON (supports {'{{datetime}}'}, {'{{field}}'})
                  </label>
                  <textarea
                    value={templateJson}
                    onChange={(e) => setTemplateJson(e.target.value)}
                    rows={5}
                    spellCheck={false}
                    className="w-full p-2.5 border border-[#8C8F94] font-mono"
                  />
                </div>
              </>
            )}

            {mode === 'script' && (
              <div className="space-y-2 h-full flex flex-col">
                <p className="text-[#50575E]">
                  Receives <code className="font-mono">payload</code> and{' '}
                  <code className="font-mono">helpers.getPath()</code>. Return{' '}
                  <code className="font-mono">{'{ postTitle, meta, data }'}</code>.
                </p>
                <textarea
                  value={scriptCode}
                  onChange={(e) => setScriptCode(e.target.value)}
                  rows={15}
                  spellCheck={false}
                  className="flex-1 w-full p-3 border border-[#8C8F94] font-mono text-xs bg-[#1D2327] text-[#F0F0F1] focus:outline-none"
                />
              </div>
            )}

            {mode === 'preset' && (
              <div className="space-y-2.5">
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

        {/* Right: Live CPT Output Preview */}
        <div className="xl:col-span-4 bg-white border border-[#C3C4C7] flex flex-col">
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

          <div className="p-4 flex-1 overflow-y-auto space-y-3 text-xs">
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
                  <p className="font-semibold text-[#1D2327] mb-1">Post Meta Fields</p>
                  <pre className="p-2.5 bg-[#F6F7F7] border border-[#DCDCDE] font-mono overflow-x-auto">
                    {JSON.stringify(preview.metaFields, null, 2)}
                  </pre>
                </div>

                <div>
                  <p className="font-semibold text-[#1D2327] mb-1">Clean Transformed JSON</p>
                  <pre className="p-2.5 bg-[#F6F7F7] border border-[#DCDCDE] font-mono overflow-x-auto max-h-64">
                    {JSON.stringify(preview.transformedPayload, null, 2)}
                  </pre>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
