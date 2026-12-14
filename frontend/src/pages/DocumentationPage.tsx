import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, Copy, Download, FileText, Sparkles } from 'lucide-react';
import { DataStream, NeuralNetwork, useReducedMotionPref } from '@/components/motion';
import {
  EmptyState,
  ErrorState,
  GlassButton,
  GlassCard,
  LoadingState,
} from '@/components/ui/GlassPrimitives';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { useRepos } from '@/context/RepoContext';
import { documentationService, explorerService, extractErrorMessage } from '@/services';
import { isRepoUsable, type RepositoryFileItem } from '@/types';

const DOC_TYPES = [
  { value: 'readme', label: 'README.md' },
  { value: 'overview', label: 'Project Overview' },
  { value: 'installation', label: 'Installation Guide' },
  { value: 'api', label: 'API Documentation' },
  { value: 'architecture', label: 'Architecture Documentation' },
  { value: 'module', label: 'Module Documentation' },
  { value: 'function', label: 'Function Reference' },
  { value: 'setup', label: 'Local Setup Instructions' },
];

export const DocumentationPage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId, selectedRepo } = useRepos();
  const { getCached, setCached } = useAnalysisCache();
  const reducedMotion = useReducedMotionPref();

  const [docType, setDocType] = useState('readme');
  const [files, setFiles] = useState<RepositoryFileItem[]>([]);
  const [targetPath, setTargetPath] = useState('');
  const [markdown, setMarkdown] = useState('');
  const [sources, setSources] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'split' | 'preview' | 'edit'>('split');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!selectedRepoId || !isRepoUsable(selectedRepo)) return;
    const cachedFiles = getCached<RepositoryFileItem[]>(`repoFiles:${selectedRepoId}`);
    if (cachedFiles) {
      setFiles(cachedFiles);
    } else {
      void explorerService
        .listFiles(selectedRepoId)
        .then((list) => {
          setFiles(list);
          setCached(`repoFiles:${selectedRepoId}`, list);
        })
        .catch(() => {});
    }

    const last = getCached<{ docType: string; targetPath: string; markdown: string; sources: string[] }>(
      `docs:last:${selectedRepoId}`
    );
    if (last) {
      setDocType(last.docType);
      setTargetPath(last.targetPath);
      setMarkdown(last.markdown);
      setSources(last.sources);
    } else {
      setMarkdown('');
      setSources([]);
    }
  }, [selectedRepoId, selectedRepo?.status]);

  useEffect(() => {
    if (!selectedRepoId) return;
    const item = getCached<{ markdown: string; sources: string[] }>(
      `docs:item:${selectedRepoId}:${docType}:${targetPath || 'all'}`
    );
    if (item) {
      setMarkdown(item.markdown);
      setSources(item.sources);
    }
  }, [selectedRepoId, docType, targetPath, getCached]);

  const handleGenerate = async () => {
    if (!selectedRepoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await documentationService.generate(selectedRepoId, {
        doc_type: docType,
        target_path: targetPath || undefined,
      });
      setMarkdown(res.markdown);
      setSources(res.sources_used);
      setCached(`docs:item:${selectedRepoId}:${docType}:${targetPath || 'all'}`, {
        markdown: res.markdown,
        sources: res.sources_used,
      });
      setCached(`docs:last:${selectedRepoId}`, {
        docType,
        targetPath,
        markdown: res.markdown,
        sources: res.sources_used,
      });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedRepo?.name || 'codecraft'}-${docType}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="No repositories connected"
        description="Connect and index a repository to generate grounded Markdown documentation."
        icon={<FileText className="w-6 h-6" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      <GlassCard className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-bold text-cc-text">Documentation Generator</h2>
          <p className="text-xs text-cc-text-secondary">
            Generate accurate README, API, setup, and module docs grounded in real repository evidence.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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

          <select
            value={docType}
            onChange={(e) => setDocType(e.target.value)}
            className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
          >
            {DOC_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>

          <select
            value={targetPath}
            onChange={(e) => setTargetPath(e.target.value)}
            className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text max-w-[200px]"
          >
            <option value="">Whole Repository Context</option>
            {files.map((f) => (
              <option key={f.path} value={f.path}>
                {f.path}
              </option>
            ))}
          </select>

          <GlassButton
            loading={loading}
            disabled={!isRepoUsable(selectedRepo)}
            onClick={handleGenerate}
          >
            <Sparkles className="w-4 h-4" />
            Generate Docs
          </GlassButton>
        </div>
      </GlassCard>

      {error && <ErrorState message={error} onRetry={handleGenerate} />}

      {loading ? (
        <GlassCard className="space-y-4">
          <div className="flex justify-center">
            <NeuralNetwork active compact label="Synthesizing Repository Documentation" />
          </div>
          <DataStream active tone="cyan" />
          <LoadingState message="Generating repository documentation with Nemotron 3.5 Super VL 120B..." />
        </GlassCard>
      ) : markdown ? (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26 }}
          className="space-y-3"
        >
          <GlassCard className="p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(['split', 'preview', 'edit'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setViewMode(m)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium capitalize transition-colors ${
                    viewMode === m
                      ? 'bg-cc-cyan/20 text-cc-cyan border border-cc-cyan/35'
                      : 'text-cc-text-secondary hover:bg-white/5'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <GlassButton variant="secondary" size="sm" onClick={handleCopy}>
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Markdown'}
              </GlassButton>
              <GlassButton size="sm" onClick={handleDownload}>
                <Download className="w-3.5 h-3.5" />
                Export .md
              </GlassButton>
            </div>
          </GlassCard>

          <div
            className={`grid gap-3 ${
              viewMode === 'split' ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
            }`}
          >
            {viewMode !== 'preview' && (
              <motion.div
                layout
                initial={reducedMotion ? false : { opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22 }}
              >
                <GlassCard className="p-0 overflow-hidden flex flex-col">
                  <div className="px-3.5 py-2 border-b border-[var(--cc-glass-border)] text-xs font-semibold text-cc-muted">
                    Markdown Editor
                  </div>
                  <textarea
                    value={markdown}
                    onChange={(e) => setMarkdown(e.target.value)}
                    className="w-full h-[520px] p-4 bg-transparent font-mono text-xs text-cc-text focus:outline-none resize-none"
                  />
                </GlassCard>
              </motion.div>
            )}
            {viewMode !== 'edit' && (
              <motion.div
                layout
                initial={reducedMotion ? false : { opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, delay: 0.05 }}
              >
                <GlassCard className="p-0 overflow-hidden flex flex-col">
                  <div className="px-3.5 py-2 border-b border-[var(--cc-glass-border)] text-xs font-semibold text-cc-muted">
                    Live Preview
                  </div>
                  <div className="h-[520px] overflow-y-auto p-5 cc-markdown text-sm">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
                  </div>
                </GlassCard>
              </motion.div>
            )}
          </div>

          {sources.length > 0 && (
            <motion.div
              initial={reducedMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: 0.1 }}
            >
              <GlassCard className="p-3 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-cc-muted mr-1">Sources Referenced:</span>
                {sources.map((s) => (
                  <span
                    key={s}
                    className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/5 border border-[var(--cc-glass-border)] text-cc-cyan"
                  >
                    {s}
                  </span>
                ))}
              </GlassCard>
            </motion.div>
          )}
        </motion.div>
      ) : (
        <EmptyState
          title="Ready to generate documentation"
          description="Select a documentation type above and click Generate Docs to synthesize Markdown from indexed files."
          icon={<FileText className="w-6 h-6" />}
          action={
            <GlassButton
              disabled={!isRepoUsable(selectedRepo)}
              onClick={handleGenerate}
            >
              Generate {docType.toUpperCase()}
            </GlassButton>
          }
        />
      )}
    </div>
  );
};
