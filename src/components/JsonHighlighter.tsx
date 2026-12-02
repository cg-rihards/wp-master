import { Check, Copy, Sparkles } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

type TokenKind = 'key' | 'string' | 'number' | 'boolean' | 'null' | 'punctuation' | 'merge' | 'text';

interface JsonToken {
  kind: TokenKind;
  value: string;
}

function tokenizeJsonLine(line: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  // Matches JSON keys, strings (including {{merge_tags}}), numbers, booleans, null, or punctuation
  const regex =
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?|\{\{[^}]+\}\}|[{}\[\],:])/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: line.slice(lastIndex, match.index) });
    }

    const raw = match[0];
    if (raw.startsWith('"')) {
      if (match[2]) {
        // Object key with trailing colon: split key and colon
        const colonIdx = raw.lastIndexOf(':');
        const keyPart = raw.slice(0, colonIdx);
        const colonPart = raw.slice(colonIdx);
        tokens.push({ kind: 'key', value: keyPart });
        tokens.push({ kind: 'punctuation', value: colonPart });
      } else if (/\{\{[^}]+\}\}/.test(raw)) {
        // Split string around {{merge_tags}}
        const parts = raw.split(/(\{\{[^}]+\}\})/g);
        for (const p of parts) {
          if (!p) continue;
          tokens.push({
            kind: /^\{\{[^}]+\}\}$/.test(p) ? 'merge' : 'string',
            value: p,
          });
        }
      } else {
        tokens.push({ kind: 'string', value: raw });
      }
    } else if (/^\{\{[^}]+\}\}$/.test(raw)) {
      tokens.push({ kind: 'merge', value: raw });
    } else if (raw === 'true' || raw === 'false') {
      tokens.push({ kind: 'boolean', value: raw });
    } else if (raw === 'null') {
      tokens.push({ kind: 'null', value: raw });
    } else if (/^-?\d/.test(raw)) {
      tokens.push({ kind: 'number', value: raw });
    } else {
      tokens.push({ kind: 'punctuation', value: raw });
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < line.length) {
    tokens.push({ kind: 'text', value: line.slice(lastIndex) });
  }

  return tokens;
}

function tokenClass(kind: TokenKind, theme: 'dark' | 'light'): string {
  if (theme === 'dark') {
    switch (kind) {
      case 'key':
        return 'text-[#72AEE6]';
      case 'string':
        return 'text-[#A6E22E]';
      case 'merge':
        return 'text-[#F6D365] font-semibold';
      case 'number':
        return 'text-[#AE81FF]';
      case 'boolean':
        return 'text-[#FD971F]';
      case 'null':
        return 'text-[#F92672]';
      case 'punctuation':
        return 'text-[#A7AAAD]';
      default:
        return 'text-[#F0F0F1]';
    }
  }

  switch (kind) {
    case 'key':
      return 'text-[#135E96] font-medium';
    case 'string':
      return 'text-[#007017]';
    case 'merge':
      return 'text-[#996800] bg-[#FCF9E8] font-semibold';
    case 'number':
      return 'text-[#6D28D9]';
    case 'boolean':
      return 'text-[#B45309]';
    case 'null':
      return 'text-[#B91C1C]';
    case 'punctuation':
      return 'text-[#646970]';
    default:
      return 'text-[#1D2327]';
  }
}

function HighlightedLines({
  text,
  theme,
}: {
  text: string;
  theme: 'dark' | 'light';
}) {
  const lines = useMemo(() => text.split('\n'), [text]);

  return (
    <>
      {lines.map((line, idx) => {
        const tokens = tokenizeJsonLine(line);
        return (
          <div key={idx} className="leading-[1.55] min-h-[1.55em]">
            {tokens.length === 0 ? (
              <span>&nbsp;</span>
            ) : (
              tokens.map((tok, tIdx) => (
                <span key={tIdx} className={tokenClass(tok.kind, theme)}>
                  {tok.value}
                </span>
              ))
            )}
          </div>
        );
      })}
    </>
  );
}

interface JsonCodeViewProps {
  value: unknown;
  theme?: 'dark' | 'light';
  maxHeightClass?: string;
  showCopy?: boolean;
  showLineNumbers?: boolean;
}

export function JsonCodeView({
  value,
  theme = 'light',
  maxHeightClass = 'max-h-72',
  showCopy = true,
  showLineNumbers = true,
}: JsonCodeViewProps) {
  const [copied, setCopied] = useState(false);

  const formatted = useMemo(() => {
    if (typeof value === 'string') {
      try {
        return JSON.stringify(JSON.parse(value), null, 2);
      } catch {
        return value;
      }
    }
    try {
      return JSON.stringify(value ?? {}, null, 2);
    } catch {
      return String(value ?? '');
    }
  }, [value]);

  const lineCount = useMemo(() => formatted.split('\n').length, [formatted]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(formatted);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const bgCls =
    theme === 'dark'
      ? 'bg-[#1D2327] text-[#F0F0F1] border-[#2C3338]'
      : 'bg-[#F6F7F7] text-[#1D2327] border-[#DCDCDE]';
  const gutterCls =
    theme === 'dark'
      ? 'bg-[#161B1E] text-[#8C8F94] border-[#2C3338]'
      : 'bg-[#EFEFF1] text-[#646970] border-[#DCDCDE]';

  return (
    <div className={`relative border ${bgCls} font-mono text-xs overflow-hidden`}>
      {showCopy && (
        <button
          type="button"
          onClick={handleCopy}
          title="Copy JSON"
          className={`absolute top-1.5 right-2 z-10 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] border transition-colors ${
            theme === 'dark'
              ? 'bg-[#2C3338] border-[#50575E] text-[#F0F0F1] hover:bg-[#3C434A]'
              : 'bg-white border-[#C3C4C7] text-[#1D2327] hover:bg-[#F0F0F1]'
          }`}
        >
          {copied ? <Check className="w-3 h-3 text-[#00A32A]" /> : <Copy className="w-3 h-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      )}
      <div className={`overflow-auto ${maxHeightClass} flex`}>
        {showLineNumbers && (
          <div
            aria-hidden="true"
            className={`select-none px-2.5 py-2.5 text-right border-r tabular-nums shrink-0 ${gutterCls}`}
          >
            {Array.from({ length: lineCount }, (_, i) => (
              <div key={i} className="leading-[1.55] min-h-[1.55em]">
                {i + 1}
              </div>
            ))}
          </div>
        )}
        <pre className="p-2.5 flex-1 min-w-0 whitespace-pre">
          <HighlightedLines text={formatted} theme={theme} />
        </pre>
      </div>
    </div>
  );
}

interface JsonCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  onCursorFocus?: (el: HTMLTextAreaElement) => void;
  rows?: number;
  theme?: 'dark' | 'light';
  placeholder?: string;
  allowMergeTags?: boolean;
}

export function JsonCodeEditor({
  value,
  onChange,
  onCursorFocus,
  rows = 12,
  theme = 'dark',
  placeholder,
  allowMergeTags = false,
}: JsonCodeEditorProps) {
  const preRef = useRef<HTMLPreElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const validation = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) return { valid: true, message: 'Empty' };
    // When merge tags are allowed in JSON templates (e.g. {{timestamp}} unquoted or quoted), validate after substituting dummy literals
    const testCandidate = allowMergeTags
      ? trimmed.replace(/"\{\{[^}]+\}\}"/g, '"_tag_"').replace(/\{\{[^}]+\}\}/g, '0')
      : trimmed;
    try {
      JSON.parse(testCandidate);
      return { valid: true, message: 'Valid JSON' };
    } catch (err) {
      return {
        valid: false,
        message: err instanceof Error ? err.message : 'Invalid JSON',
      };
    }
  }, [value, allowMergeTags]);

  const lines = useMemo(() => (value || ' ').split('\n'), [value]);
  const heightPx = Math.max(120, rows * 20);

  const handleScroll = (e: React.UIEvent<HTMLTextAreaElement>) => {
    const { scrollTop, scrollLeft } = e.currentTarget;
    if (preRef.current) {
      preRef.current.scrollTop = scrollTop;
      preRef.current.scrollLeft = scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = scrollTop;
    }
  };

  const handleFormat = () => {
    try {
      const parsed = JSON.parse(value);
      onChange(JSON.stringify(parsed, null, 2));
    } catch {
      // Leave untouched if template contains unquoted merge tags or syntax error
    }
  };

  const containerCls =
    theme === 'dark'
      ? 'bg-[#1D2327] border-[#2C3338] text-[#F0F0F1]'
      : 'bg-white border-[#8C8F94] text-[#1D2327]';
  const toolbarCls =
    theme === 'dark'
      ? 'bg-[#161B1E] border-[#2C3338] text-[#A7AAAD]'
      : 'bg-[#F6F7F7] border-[#DCDCDE] text-[#50575E]';
  const gutterCls =
    theme === 'dark'
      ? 'bg-[#161B1E] border-[#2C3338] text-[#8C8F94]'
      : 'bg-[#F6F7F7] border-[#DCDCDE] text-[#646970]';

  return (
    <div className={`border ${containerCls} flex flex-col overflow-hidden`}>
      <div className={`px-2.5 py-1 border-b flex items-center justify-between text-[11px] ${toolbarCls}`}>
        <span
          className={
            validation.valid
              ? theme === 'dark'
                ? 'text-[#68DE7C]'
                : 'text-[#00A32A]'
              : 'text-[#F86368] font-medium truncate max-w-[70%]'
          }
        >
          {validation.valid ? validation.message : validation.message}
        </span>
        <button
          type="button"
          onClick={handleFormat}
          disabled={!validation.valid || allowMergeTags}
          title={allowMergeTags ? 'Formatting disabled when unquoted merge tags are used' : 'Format JSON'}
          className={`inline-flex items-center gap-1 px-2 py-0.5 border text-[11px] disabled:opacity-40 ${
            theme === 'dark'
              ? 'border-[#50575E] text-[#F0F0F1] hover:bg-[#2C3338]'
              : 'border-[#C3C4C7] bg-white text-[#1D2327] hover:bg-[#F0F0F1]'
          }`}
        >
          <Sparkles className="w-3 h-3" /> Format
        </button>
      </div>

      <div className="relative flex font-mono text-xs" style={{ height: `${heightPx}px` }}>
        <div
          ref={gutterRef}
          aria-hidden="true"
          className={`select-none px-2.5 py-2.5 text-right border-r tabular-nums overflow-hidden shrink-0 ${gutterCls}`}
        >
          {lines.map((_, i) => (
            <div key={i} className="leading-[1.55] min-h-[1.55em]">
              {i + 1}
            </div>
          ))}
        </div>

        <div className="relative flex-1 min-w-0 overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="absolute inset-0 m-0 p-2.5 overflow-hidden pointer-events-none whitespace-pre"
          >
            <HighlightedLines text={value || ''} theme={theme} />
          </pre>

          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onFocus={(e) => onCursorFocus?.(e.currentTarget)}
            onClick={(e) => onCursorFocus?.(e.currentTarget)}
            onKeyUp={(e) => onCursorFocus?.(e.currentTarget)}
            onScroll={handleScroll}
            spellCheck={false}
            placeholder={placeholder}
            wrap="off"
            className={`relative z-10 w-full h-full p-2.5 bg-transparent text-transparent resize-none focus:outline-none whitespace-pre overflow-auto font-mono text-xs leading-[1.55] ${
              theme === 'dark' ? 'caret-white' : 'caret-[#1D2327]'
            }`}
          />
        </div>
      </div>
    </div>
  );
}
