import React, { useEffect, useRef, useState } from 'react';
import Editor, { type OnMount } from '@monaco-editor/react';
import { Check, Copy, Search } from 'lucide-react';
import { CodeHighlight } from '@/components/motion';
import { useTheme } from '@/context/ThemeContext';

interface CodeViewerProps {
  filePath: string;
  language: string;
  content: string;
  highlightStart?: number | null;
  highlightEnd?: number | null;
}

const MONACO_LANG_MAP: Record<string, string> = {
  python: 'python',
  javascript: 'javascript',
  typescript: 'typescript',
  tsx: 'typescript',
  java: 'java',
  c: 'c',
  cpp: 'cpp',
  html: 'html',
  css: 'css',
  json: 'json',
  yaml: 'yaml',
  toml: 'ini',
  markdown: 'markdown',
  sql: 'sql',
  bash: 'shell',
  powershell: 'powershell',
  xml: 'xml',
};

export const CodeViewer: React.FC<CodeViewerProps> = ({
  filePath,
  language,
  content,
  highlightStart,
  highlightEnd,
}) => {
  const { theme } = useTheme();
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const decorationsRef = useRef<string[]>([]);
  const [copied, setCopied] = useState(false);

  const applyHighlight = () => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco) return;

    if (highlightStart && highlightStart >= 1) {
      const end = Math.max(highlightStart, highlightEnd || highlightStart);
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, [
        {
          range: new monaco.Range(highlightStart, 1, end, 1),
          options: {
            isWholeLine: true,
            className: 'cc-cited-line',
            linesDecorationsClassName: 'cc-cited-line-glyph',
          },
        },
      ]);
      editor.revealLineInCenter(highlightStart);
    } else {
      decorationsRef.current = editor.deltaDecorations(decorationsRef.current, []);
    }
  };

  const handleMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    applyHighlight();
  };

  useEffect(() => {
    applyHighlight();
  }, [filePath, highlightStart, highlightEnd, content]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const triggerSearch = () => {
    editorRef.current?.focus();
    editorRef.current?.trigger('codecraft', 'actions.find', null);
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="px-3.5 py-2.5 border-b border-[var(--cc-glass-border)] flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-mono text-cc-text truncate">{filePath}</span>
          <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-white/5 border border-[var(--cc-glass-border)] text-cc-cyan shrink-0">
            {language}
          </span>
          {highlightStart ? (
            <CodeHighlight
              filePath={filePath}
              startLine={highlightStart}
              endLine={highlightEnd}
            />
          ) : null}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={triggerSearch}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-cc-text-secondary hover:text-cc-text hover:bg-white/10 transition-colors"
            title="Find in file (Ctrl+F)"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Find</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs text-cc-text-secondary hover:text-cc-text hover:bg-white/10 transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied' : 'Copy'}</span>
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-[380px]">
        <Editor
          height="100%"
          language={MONACO_LANG_MAP[language] || 'plaintext'}
          value={content}
          theme={theme === 'dark' ? 'vs-dark' : 'light'}
          onMount={handleMount}
          options={{
            readOnly: true,
            minimap: { enabled: false },
            fontSize: 13,
            fontFamily: "'JetBrains Mono', monospace",
            scrollBeyondLastLine: false,
            wordWrap: 'on',
            automaticLayout: true,
            padding: { top: 12, bottom: 12 },
          }}
        />
      </div>
    </div>
  );
};
