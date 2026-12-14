import React, { useEffect, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Bot, Code2, FileCode2, Link2, Sparkles } from 'lucide-react';
import { GlassButton, LoadingState } from '@/components/ui/GlassPrimitives';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { chatService, extractErrorMessage } from '@/services';
import type { FileContentResponse, FileSymbolItem } from '@/types';

interface AIInsightsPanelProps {
  repoId: string;
  fileData: FileContentResponse | null;
  onJumpToLines: (start: number, end: number) => void;
  onSelectRelatedFile: (path: string) => void;
  onAskInMentor: (prompt: string) => void;
}

export const AIInsightsPanel: React.FC<AIInsightsPanelProps> = ({
  repoId,
  fileData,
  onJumpToLines,
  onSelectRelatedFile,
  onAskInMentor,
}) => {
  const { getCached, setCached } = useAnalysisCache();
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explainedTarget, setExplainedTarget] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!fileData) {
      setExplanation(null);
      setExplainedTarget(null);
      setError(null);
      return;
    }
    const cached = getCached<{ target: string; explanation: string }>(
      `fileExplain:last:${repoId}:${fileData.path}`
    );
    if (cached) {
      setExplanation(cached.explanation);
      setExplainedTarget(cached.target);
      setError(null);
    } else {
      setExplanation(null);
      setExplainedTarget(null);
      setError(null);
    }
  }, [repoId, fileData?.path, getCached]);

  const handleExplain = async (symbol?: FileSymbolItem) => {
    if (!fileData) return;
    const targetName = symbol ? symbol.qualified_name : fileData.path;
    const itemKey = `fileExplain:${repoId}:${fileData.path}:${targetName}`;
    const cached = getCached<string>(itemKey);
    if (cached) {
      setExplainedTarget(targetName);
      setExplanation(cached);
      setCached(`fileExplain:last:${repoId}:${fileData.path}`, {
        target: targetName,
        explanation: cached,
      });
      setError(null);
      return;
    }
    setExplaining(true);
    setError(null);
    setExplainedTarget(targetName);
    try {
      const res = await chatService.explainCode(repoId, {
        file_path: fileData.path,
        symbol_name: symbol?.qualified_name,
        start_line: symbol?.start_line,
        end_line: symbol?.end_line,
      });
      setExplanation(res.explanation);
      setCached(itemKey, res.explanation);
      setCached(`fileExplain:last:${repoId}:${fileData.path}`, {
        target: targetName,
        explanation: res.explanation,
      });
    } catch (err) {
      setError(extractErrorMessage(err, 'Could not generate explanation.'));
    } finally {
      setExplaining(false);
    }
  };

  if (!fileData) {
    return (
      <div className="p-4 text-xs text-cc-muted">
        Select a file from the Repository Explorer to inspect symbols, imports, dependencies, and AI insights.
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto p-3.5 space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cc-cyan">
            <Sparkles className="w-3.5 h-3.5" />
            AI File Insights
          </span>
          <span className="text-[11px] font-mono text-cc-muted">{fileData.line_count} lines</span>
        </div>

        <div className="flex gap-2">
          <GlassButton
            size="sm"
            loading={explaining}
            onClick={() => handleExplain()}
            className="flex-1"
          >
            <Bot className="w-3.5 h-3.5" />
            Explain File
          </GlassButton>
          <GlassButton
            variant="secondary"
            size="sm"
            onClick={() => onAskInMentor(`Explain ${fileData.path} and how it connects to the rest of the repository.`)}
          >
            Mentor
          </GlassButton>
        </div>
      </div>

      {/* Symbols */}
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-cc-muted">
          Symbols ({fileData.symbols.length})
        </p>
        {fileData.symbols.length === 0 ? (
          <p className="text-xs text-cc-muted">No functions or classes extracted in this file.</p>
        ) : (
          <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
            {fileData.symbols.map((sym) => (
              <div
                key={sym.id}
                className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] px-2.5 py-2 flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => onJumpToLines(sym.start_line, sym.end_line)}
                  className="text-left min-w-0 flex-1 hover:text-cc-cyan transition-colors"
                >
                  <p className="text-xs font-mono font-medium text-cc-text truncate">
                    {sym.qualified_name}
                  </p>
                  <p className="text-[10px] text-cc-muted">
                    {sym.symbol_type} • L{sym.start_line}-{sym.end_line}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => handleExplain(sym)}
                  className="text-[11px] px-2 py-1 rounded-lg bg-cc-cyan/10 text-cc-cyan hover:bg-cc-cyan/20 shrink-0"
                  title="Explain symbol with Nemotron 3.5 Super VL 120B"
                >
                  Explain
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Imports */}
      {fileData.imports.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-cc-muted">
            Imports ({fileData.imports.length})
          </p>
          <div className="flex flex-wrap gap-1.5">
            {fileData.imports.slice(0, 14).map((imp, idx) => (
              <span
                key={`${imp}-${idx}`}
                className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white/5 border border-[var(--cc-glass-border)] text-cc-text-secondary max-w-full truncate"
              >
                {imp}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Related Files */}
      {fileData.related_files.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-cc-muted">
            Related Files
          </p>
          <div className="space-y-1">
            {fileData.related_files.map((rf) => (
              <button
                key={rf}
                type="button"
                onClick={() => onSelectRelatedFile(rf)}
                className="w-full flex items-center gap-2 text-left text-xs font-mono text-cc-text-secondary hover:text-cc-cyan rounded-lg px-2 py-1 hover:bg-white/5 transition-colors truncate"
              >
                <Link2 className="w-3 h-3 shrink-0" />
                <span className="truncate">{rf}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* AI Explanation output */}
      {explaining && <LoadingState message={`Analyzing ${explainedTarget}...`} />}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}
      {!explaining && explanation && (
        <div className="rounded-xl bg-white/[0.04] border border-cc-cyan/25 p-3 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-cc-cyan">
            <Code2 className="w-3.5 h-3.5" />
            <span className="truncate">{explainedTarget}</span>
          </div>
          <div className="cc-markdown text-xs">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{explanation}</ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  );
};
