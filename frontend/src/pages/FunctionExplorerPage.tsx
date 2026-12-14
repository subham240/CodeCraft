import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useNavigate } from 'react-router-dom';
import { Bot, ExternalLink, Search, Sparkles } from 'lucide-react';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  LoadingState,
} from '@/components/ui/GlassPrimitives';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { useRepos } from '@/context/RepoContext';
import { chatService, extractErrorMessage, functionService } from '@/services';
import type { FunctionItem } from '@/types';

export const FunctionExplorerPage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId } = useRepos();
  const { getCached, setCached } = useAnalysisCache();
  const navigate = useNavigate();

  const [functions, setFunctions] = useState<FunctionItem[]>([]);
  const [selected, setSelected] = useState<FunctionItem | null>(null);
  const [search, setSearch] = useState('');
  const [langFilter, setLangFilter] = useState('');
  const [fileFilter, setFileFilter] = useState('');
  const [loading, setLoading] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedRepoId || !selected) {
      setExplanation(null);
      return;
    }
    const cached = getCached<string>(
      `fn:explain:${selectedRepoId}:${selected.qualified_name}:${selected.start_line}`
    );
    setExplanation(cached || null);
  }, [selectedRepoId, selected?.id, getCached]);

  useEffect(() => {
    setFunctions([]);
    setSelected(null);
    setExplanation(null);
  }, [selectedRepoId]);

  useEffect(() => {
    if (!selectedRepoId) return;
    const isUnfiltered = !search && !langFilter && !fileFilter;
    if (isUnfiltered) {
      const cachedList = getCached<FunctionItem[]>(`fnList:${selectedRepoId}`);
      if (cachedList) {
        setFunctions(cachedList);
        const lastSelectedId = getCached<string>(`fn:lastSelected:${selectedRepoId}`);
        if (cachedList.length > 0) {
          setSelected(cachedList.find((i) => i.id === lastSelectedId) || cachedList[0]);
        }
        return;
      }
    }
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const items = await functionService.list(selectedRepoId, {
          search: search || undefined,
          language: langFilter || undefined,
          file_path: fileFilter || undefined,
        });
        if (!mounted) return;
        setFunctions(items);
        if (isUnfiltered) {
          setCached(`fnList:${selectedRepoId}`, items);
        }
        if (items.length > 0) {
          const lastSelectedId = getCached<string>(`fn:lastSelected:${selectedRepoId}`);
          setSelected((prev) =>
            (prev && items.some((i) => i.id === prev.id)
              ? prev
              : items.find((i) => i.id === lastSelectedId) || items[0])
          );
        } else {
          setSelected(null);
        }
      } catch (err) {
        if (mounted) setError(extractErrorMessage(err));
      } finally {
        if (mounted) setLoading(false);
      }
    };
    const timer = setTimeout(() => void load(), 180);
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [selectedRepoId, search, langFilter, fileFilter]);

  const availableLanguages = useMemo(
    () => Array.from(new Set(functions.map((f) => f.language))).sort(),
    [functions]
  );

  const handleExplainFunction = async () => {
    if (!selectedRepoId || !selected) return;
    const cacheKey = `fn:explain:${selectedRepoId}:${selected.qualified_name}:${selected.start_line}`;
    const cached = getCached<string>(cacheKey);
    if (cached) {
      setExplanation(cached);
      return;
    }
    setExplaining(true);
    setExplanation(null);
    setError(null);
    try {
      const res = await chatService.explainCode(selectedRepoId, {
        file_path: selected.file_path,
        symbol_name: selected.qualified_name,
        start_line: selected.start_line,
        end_line: selected.end_line,
      });
      setExplanation(res.explanation);
      setCached(cacheKey, res.explanation);
      setCached(`fn:lastSelected:${selectedRepoId}`, selected.id);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setExplaining(false);
    }
  };

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="No repositories connected"
        description="Connect and index a repository to inspect extracted functions and call sites."
        icon={<Sparkles className="w-6 h-6" />}
      />
    );
  }

  return (
    <div className="space-y-3">
      <GlassCard className="p-3.5 flex flex-wrap items-center gap-3">
        <select
          value={selectedRepoId || ''}
          onChange={(e) => setSelectedRepoId(e.target.value)}
          className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
        >
          {repositories.map((r) => (
            <option key={r.id} value={r.id}>
              {r.full_name}
            </option>
          ))}
        </select>

        <div className="flex-1 min-w-[200px]">
          <GlassInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search functions or classes..."
            icon={<Search className="w-4 h-4" />}
          />
        </div>

        <select
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value)}
          className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
        >
          <option value="">All Languages</option>
          {availableLanguages.map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>

        <div className="w-48">
          <GlassInput
            value={fileFilter}
            onChange={(e) => setFileFilter(e.target.value)}
            placeholder="Filter file path..."
          />
        </div>
      </GlassCard>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading Tree-sitter symbols..." />
      ) : functions.length === 0 ? (
        <EmptyState
          title="No symbols matched"
          description="Try clearing your filters or wait for repository indexing to finish."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
          {/* Symbol List */}
          <GlassCard className="lg:col-span-4 p-3 max-h-[calc(100vh-175px)] overflow-y-auto space-y-1.5">
            {functions.map((fn, idx) => {
              const isRelatedToSelected =
                selected &&
                selected.id !== fn.id &&
                (selected.calls.includes(fn.name) ||
                  selected.called_by.some((c) => c.name === fn.qualified_name));
              return (
              <motion.button
                key={fn.id}
                type="button"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: Math.min(idx * 0.015, 0.25), duration: 0.2 }}
                onClick={() => {
                  setSelected(fn);
                  setExplanation(null);
                }}
                className={`w-full text-left rounded-xl p-2.5 border transition-all ${
                  selected?.id === fn.id
                    ? 'bg-cc-cyan/15 border-cc-cyan/45 shadow-glow-cyan'
                    : isRelatedToSelected
                    ? 'bg-cc-teal/10 border-cc-teal/35'
                    : 'bg-white/[0.02] border-[var(--cc-glass-border)] hover:bg-white/[0.06]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-semibold text-cc-text truncate">
                    {fn.qualified_name}
                  </span>
                  <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-white/5 text-cc-cyan shrink-0">
                    {isRelatedToSelected ? 'related' : fn.symbol_type}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-cc-muted truncate mt-0.5">
                  {fn.file_path} · L{fn.start_line}-{fn.end_line}
                </p>
              </motion.button>
              );
            })}
          </GlassCard>

          {/* Selected Function Details */}
          <GlassCard className="lg:col-span-8 space-y-4 max-h-[calc(100vh-175px)] overflow-y-auto">
            {selected && (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-mono font-bold text-cc-text">
                        {selected.qualified_name}
                      </h3>
                      <span className="text-[11px] uppercase px-2 py-0.5 rounded-full bg-cc-cyan/15 text-cc-cyan border border-cc-cyan/30">
                        {selected.language}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-cc-text-secondary mt-0.5">
                      {selected.file_path} (Lines {selected.start_line}–{selected.end_line})
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <GlassButton
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        navigate(
                          `/repositories/${selectedRepoId}?file=${encodeURIComponent(selected.file_path)}&start=${selected.start_line}&end=${selected.end_line}`
                        )
                      }
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open in Editor
                    </GlassButton>
                    <GlassButton size="sm" loading={explaining} onClick={handleExplainFunction}>
                      <Bot className="w-3.5 h-3.5" />
                      Explain with AI
                    </GlassButton>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] p-3">
                    <p className="text-[11px] font-semibold uppercase text-cc-muted mb-1">Parameters</p>
                    <p className="text-xs font-mono text-cc-text">
                      {selected.parameters.length > 0 ? selected.parameters.join(', ') : 'None'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] p-3">
                    <p className="text-[11px] font-semibold uppercase text-cc-muted mb-1">Return Type</p>
                    <p className="text-xs font-mono text-cc-text">{selected.return_type || 'Inferred / Unannotated'}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] p-3">
                    <p className="text-[11px] font-semibold uppercase text-cc-muted mb-1.5">
                      Calls Made ({selected.calls.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selected.calls.length === 0 ? (
                        <span className="text-xs text-cc-muted">None detected</span>
                      ) : (
                        selected.calls.map((c) => (
                          <span key={c} className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/5 text-cc-text-secondary">
                            {c}()
                          </span>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] p-3">
                    <p className="text-[11px] font-semibold uppercase text-cc-muted mb-1.5">
                      Static Callers ({selected.called_by.length})
                    </p>
                    <div className="space-y-1">
                      {selected.called_by.length === 0 ? (
                        <span className="text-xs text-cc-muted">No internal callers matched statically</span>
                      ) : (
                        selected.called_by.map((caller, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() =>
                              navigate(
                                `/repositories/${selectedRepoId}?file=${encodeURIComponent(caller.file_path)}&start=${caller.start_line}`
                              )
                            }
                            className="w-full text-left text-[11px] font-mono text-cc-cyan hover:underline truncate block"
                          >
                            {caller.name} ({caller.file_path}:{caller.start_line})
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-semibold uppercase text-cc-muted mb-1.5">Source Code</p>
                  <pre className="rounded-xl bg-[var(--cc-code-bg)] border border-[var(--cc-glass-border)] p-3.5 text-xs font-mono text-cc-text overflow-x-auto max-h-72">
                    {selected.source_code}
                  </pre>
                </div>

                {explaining && <LoadingState message="Asking Nemotron 3.5 Super VL 120B to explain function..." />}
                {explanation && (
                  <div className="rounded-xl bg-white/[0.04] border border-cc-cyan/30 p-4 space-y-2">
                    <p className="text-xs font-semibold text-cc-cyan">AI Function Explanation</p>
                    <div className="cc-markdown text-xs">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{explanation}</ReactMarkdown>
                    </div>
                  </div>
                )}
              </>
            )}
          </GlassCard>
        </div>
      )}
    </div>
  );
};
