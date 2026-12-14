import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Code2, ExternalLink, ImageIcon, Layers, Search, Sparkles } from 'lucide-react';
import { DataStream, NeuralNetwork } from '@/components/motion';
import { RepoImagePreview, isImageAssetPath } from '@/components/workspace/RepoImagePreview';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  LoadingState,
} from '@/components/ui/GlassPrimitives';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { useRepos } from '@/context/RepoContext';
import { extractErrorMessage, searchService } from '@/services';
import { isRepoUsable, type SearchResultItem } from '@/types';

const EXAMPLE_QUERIES = [
  'Where is authentication implemented?',
  'Find database connection logic',
  'Show API route endpoints',
  'Find error handling and validation',
];

export const SearchPage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId, selectedRepo } = useRepos();
  const { getCached, setCached } = useAnalysisCache();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [query, setQuery] = useState(searchParams.get('q') || '');
  const [mode, setMode] = useState<'hybrid' | 'semantic' | 'keyword'>('hybrid');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'code' | 'documentation' | 'images'>('all');
  const [language, setLanguage] = useState('');
  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedRepoId) {
      setResults([]);
      setSearchedQuery('');
      setError(null);
      return;
    }
    const last = getCached<{
      query: string;
      mode: 'hybrid' | 'semantic' | 'keyword';
      sourceFilter: 'all' | 'code' | 'documentation' | 'images';
      results: SearchResultItem[];
    }>(`search:last:${selectedRepoId}`);
    if (last && !searchParams.get('q')) {
      setQuery(last.query);
      setMode(last.mode);
      setSourceFilter(last.sourceFilter);
      setResults(last.results);
      setSearchedQuery(last.query);
      setError(null);
    } else {
      setResults([]);
      setSearchedQuery('');
      setError(null);
    }
  }, [selectedRepoId]);

  const runSearch = async (
    qStr: string,
    overrideFilter?: 'all' | 'code' | 'documentation' | 'images',
    forceRefresh = false
  ) => {
    if (!selectedRepoId || !qStr.trim()) return;
    const activeFilter = overrideFilter ?? sourceFilter;
    const trimmed = qStr.trim();
    const cacheKey = `search:q:${selectedRepoId}:${mode}:${activeFilter}:${language || 'any'}:${trimmed}`;

    if (!forceRefresh) {
      const cached = getCached<{ query: string; results: SearchResultItem[] }>(cacheKey);
      if (cached) {
        setResults(cached.results);
        setSearchedQuery(cached.query);
        setError(null);
        return;
      }
    }

    setLoading(true);
    setError(null);
    try {
      const res = await searchService.query(selectedRepoId, {
        query: trimmed,
        mode,
        source_filter: activeFilter,
        language: language || undefined,
        top_k: 15,
      });
      setResults(res.results);
      setSearchedQuery(res.query);
      setCached(cacheKey, { query: res.query, results: res.results });
      setCached(`search:last:${selectedRepoId}`, {
        query: res.query,
        mode,
        sourceFilter: activeFilter,
        results: res.results,
      });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const initialQ = searchParams.get('q');
    if (initialQ && selectedRepoId && isRepoUsable(selectedRepo)) {
      setQuery(initialQ);
      void runSearch(initialQ);
    }
  }, [searchParams, selectedRepoId, selectedRepo?.status]);

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="Connect a repository first"
        description="Semantic and lexical search require an indexed GitHub repository."
        icon={<Search className="w-6 h-6" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      <GlassCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-display font-bold text-cc-text">
              Natural Language Repository Search
            </h2>
            <p className="text-xs text-cc-text-secondary">
              Search code, documentation, and visual diagrams semantically with NVIDIA Nemotron 3.5 Embed 8B (4096d) + ChromaDB and lexical matching.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <div className="hidden md:block">
              <NeuralNetwork active={loading} compact label={loading ? 'Vector Query' : undefined} />
            </div>
            <select
              value={selectedRepoId || ''}
              onChange={(e) => setSelectedRepoId(e.target.value)}
              className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
            >
              {repositories.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.full_name} ({r.status})
                </option>
              ))}
            </select>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runSearch(query);
          }}
          className="flex flex-col md:flex-row gap-2.5"
        >
          <div className="flex-1 transition-all focus-within:scale-[1.005]">
            <GlassInput
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ask e.g. 'Where are JWT tokens generated?' or 'Show the architecture diagram'"
              icon={<Search className="w-4 h-4" />}
            />
          </div>
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as 'hybrid' | 'semantic' | 'keyword')}
            className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
          >
            <option value="hybrid">Hybrid (Semantic + Keyword)</option>
            <option value="semantic">Semantic Vector Only</option>
            <option value="keyword">Keyword Only</option>
          </select>
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
          >
            <option value="">All Languages</option>
            {Object.keys(selectedRepo?.primary_languages || {}).map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
          <GlassButton type="submit" loading={loading}>
            <Sparkles className="w-4 h-4" />
            Search
          </GlassButton>
        </form>

        {loading && <DataStream active progress={70} tone="cyan" />}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Search Modality Filter">
            {(
              [
                { id: 'all', label: 'All', Icon: Layers },
                { id: 'code', label: 'Code', Icon: Code2 },
                { id: 'documentation', label: 'Documentation', Icon: BookOpen },
                { id: 'images', label: 'Images', Icon: ImageIcon },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = sourceFilter === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setSourceFilter(id);
                    const q = query.trim() || searchedQuery;
                    if (q && selectedRepoId) void runSearch(q, id);
                  }}
                  className={`inline-flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full border transition-colors ${
                    active
                      ? 'bg-cc-cyan/20 border-cc-cyan/50 text-cc-cyan font-semibold'
                      : 'bg-white/5 hover:bg-white/10 border-[var(--cc-glass-border)] text-cc-text-secondary hover:text-cc-text'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {label}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            {EXAMPLE_QUERIES.map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => {
                  setQuery(ex);
                  void runSearch(ex);
                }}
                className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/10 border border-[var(--cc-glass-border)] text-cc-text-secondary hover:text-cc-text transition-colors"
              >
                {ex}
              </button>
            ))}
          </div>
        </div>
      </GlassCard>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Searching repository embeddings..." />
      ) : results.length === 0 && searchedQuery ? (
        <EmptyState
          title="No matching code chunks found"
          description={`No indexed chunks matched "${searchedQuery}". Try broadening your query or switching to Hybrid mode.`}
        />
      ) : (
        <div className="space-y-3">
          {results.map((item, idx) => (
            <motion.div
              key={`${item.file_path}:${item.start_line}:${idx}`}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(idx * 0.04, 0.35), duration: 0.25 }}
            >
            <GlassCard elevateOnHover className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-mono font-semibold text-cc-cyan truncate">
                    {item.file_path}
                  </span>
                  <span className="text-[11px] font-mono text-cc-muted">
                    L{item.start_line}–{item.end_line}
                  </span>
                  <span className="text-[10px] uppercase px-2 py-0.5 rounded-full bg-white/5 border border-[var(--cc-glass-border)] text-cc-text-secondary">
                    {item.symbol_name} • {item.modality || item.source_type || 'text'} • {item.match_type}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-emerald-300">
                    Score {(item.score * 100).toFixed(0)}%
                  </span>
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      navigate(
                        `/repositories/${selectedRepoId}?file=${encodeURIComponent(item.file_path)}&start=${item.start_line}&end=${item.end_line}`
                      )
                    }
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {isImageAssetPath(item.file_path) ? 'Open Image' : 'Open in Editor'}
                  </GlassButton>
                </div>
              </div>
              {selectedRepoId &&
              (item.modality === 'image' ||
                item.modality === 'text_image' ||
                item.source_type === 'image' ||
                isImageAssetPath(item.file_path)) ? (
                <div className="space-y-2">
                  <RepoImagePreview
                    repoId={selectedRepoId}
                    filePath={item.file_path}
                    dimensions={
                      item.image_width && item.image_height
                        ? `${item.image_width}×${item.image_height}`
                        : undefined
                    }
                    compact
                  />
                  {item.snippet && (
                    <pre className="rounded-xl bg-[var(--cc-code-bg)] border border-[var(--cc-glass-border)] p-3 text-xs font-mono text-cc-text overflow-x-auto max-h-36">
                      {item.snippet}
                    </pre>
                  )}
                </div>
              ) : (
                <pre className="rounded-xl bg-[var(--cc-code-bg)] border border-[var(--cc-glass-border)] p-3 text-xs font-mono text-cc-text overflow-x-auto max-h-56">
                  {item.snippet}
                </pre>
              )}
            </GlassCard>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
};
