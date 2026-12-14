import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { DiffEditor } from '@monaco-editor/react';
import { Check, Copy, Info, Wand2 } from 'lucide-react';
import { DataStream, NeuralNetwork, useReducedMotionPref } from '@/components/motion';
import {
  EmptyState,
  ErrorState,
  GlassButton,
  GlassCard,
  LoadingState,
} from '@/components/ui/GlassPrimitives';
import { useTheme } from '@/context/ThemeContext';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { useRepos } from '@/context/RepoContext';
import { explorerService, extractErrorMessage, improvementService } from '@/services';
import { isRepoUsable, type ImprovementResponse, type RepositoryFileItem } from '@/types';

export const ImprovementsPage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId, selectedRepo } = useRepos();
  const { getCached, setCached } = useAnalysisCache();
  const { theme } = useTheme();
  const reducedMotion = useReducedMotionPref();

  const [files, setFiles] = useState<RepositoryFileItem[]>([]);
  const [selectedFile, setSelectedFile] = useState('');
  const [focus, setFocus] = useState<'general' | 'performance' | 'readability' | 'error_handling' | 'security'>('general');
  const [result, setResult] = useState<ImprovementResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!selectedRepoId || !isRepoUsable(selectedRepo)) {
      setFiles([]);
      setResult(null);
      return;
    }
    const last = getCached<{ file: string; focus: typeof focus; result: ImprovementResponse }>(
      `improvements:last:${selectedRepoId}`
    );
    const applyFiles = (list: RepositoryFileItem[]) => {
      const codeFiles = list.filter((f) =>
        ['python', 'javascript', 'typescript', 'tsx', 'java', 'c', 'cpp'].includes(f.language)
      );
      setFiles(codeFiles);
      if (last && codeFiles.some((c) => c.path === last.file)) {
        setSelectedFile(last.file);
        setFocus(last.focus);
        setResult(last.result);
      } else if (codeFiles.length > 0) {
        setSelectedFile(codeFiles[0].path);
        setResult(null);
      }
    };

    const cachedFiles = getCached<RepositoryFileItem[]>(`repoFiles:${selectedRepoId}`);
    if (cachedFiles) {
      applyFiles(cachedFiles);
      return;
    }
    void explorerService.listFiles(selectedRepoId).then((list) => {
      setCached(`repoFiles:${selectedRepoId}`, list);
      applyFiles(list);
    });
  }, [selectedRepoId, selectedRepo?.status]);

  useEffect(() => {
    if (!selectedRepoId || !selectedFile) return;
    const item = getCached<ImprovementResponse>(
      `improvements:item:${selectedRepoId}:${selectedFile}:${focus}`
    );
    if (item) {
      setResult(item);
    }
  }, [selectedRepoId, selectedFile, focus, getCached]);

  const handleAnalyze = async () => {
    if (!selectedRepoId || !selectedFile) return;
    setLoading(true);
    setError(null);
    try {
      const res = await improvementService.analyze(selectedRepoId, {
        file_path: selectedFile,
        focus,
      });
      setResult(res);
      setCached(`improvements:item:${selectedRepoId}:${selectedFile}:${focus}`, res);
      setCached(`improvements:last:${selectedRepoId}`, {
        file: selectedFile,
        focus,
        result: res,
      });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCopySuggested = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.suggested_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="No repositories connected"
        description="Connect and index a repository to review refactoring and code improvement suggestions."
        icon={<Wand2 className="w-6 h-6" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      <GlassCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-bold text-cc-text">Code Improvement Advisor</h2>
            <p className="text-xs text-cc-text-secondary">
              Compare original vs suggested refactorings side-by-side without automatically altering repository files.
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
              value={selectedFile}
              onChange={(e) => setSelectedFile(e.target.value)}
              className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text max-w-[260px]"
            >
              {files.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.path}
                </option>
              ))}
            </select>

            <select
              value={focus}
              onChange={(e) => setFocus(e.target.value as typeof focus)}
              className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
            >
              <option value="general">General Refactoring</option>
              <option value="performance">Performance</option>
              <option value="readability">Readability</option>
              <option value="error_handling">Error Handling</option>
              <option value="security">Security</option>
            </select>

            <GlassButton loading={loading} disabled={!selectedFile} onClick={handleAnalyze}>
              <Wand2 className="w-4 h-4" />
              Suggest Improvements
            </GlassButton>
          </div>
        </div>

        <div className="rounded-xl border border-cc-cyan/25 bg-cc-cyan/5 px-3.5 py-2 flex items-center gap-2 text-xs text-cc-text-secondary">
          <Info className="w-4 h-4 text-cc-cyan shrink-0" />
          <span>Read-only advisory mode: suggestions are never written back to disk automatically.</span>
        </div>
        {loading && <DataStream active tone="cyan" />}
      </GlassCard>

      {error && <ErrorState message={error} onRetry={handleAnalyze} />}

      {loading ? (
        <GlassCard className="space-y-4">
          <div className="flex justify-center">
            <NeuralNetwork active compact label={`Analyzing ${selectedFile}`} />
          </div>
          <LoadingState message={`Synthesizing refactoring diff for ${selectedFile} with Nemotron 3.5 Super VL 120B...`} />
        </GlassCard>
      ) : result ? (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="space-y-4"
        >
          <GlassCard className="p-0 overflow-hidden">
            <div className="px-4 py-2.5 border-b border-[var(--cc-glass-border)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-cc-text">
                  Side-by-Side Comparison: {result.file_path}
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-cc-cyan/15 border border-cc-cyan/30 text-cc-cyan font-medium">
                  Original vs. Suggested
                </span>
              </div>
              <GlassButton variant="secondary" size="sm" onClick={handleCopySuggested}>
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied Suggested' : 'Copy Suggested Code'}
              </GlassButton>
            </div>
            <div className="h-[440px]">
              <DiffEditor
                height="100%"
                language={
                  files.find((f) => f.path === result.file_path)?.language === 'tsx'
                    ? 'typescript'
                    : files.find((f) => f.path === result.file_path)?.language || 'plaintext'
                }
                original={result.original_code}
                modified={result.suggested_code}
                keepCurrentOriginalModel
                keepCurrentModifiedModel
                theme={theme === 'dark' ? 'vs-dark' : 'light'}
                options={{
                  readOnly: true,
                  renderSideBySide: true,
                  minimap: { enabled: false },
                  fontSize: 13,
                  fontFamily: "'JetBrains Mono', monospace",
                }}
              />
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {[
              { title: 'Explanation', text: result.explanation, color: 'text-cc-cyan' },
              { title: 'Expected Benefit', text: result.expected_benefit, color: 'text-emerald-300' },
              { title: 'Potential Risks', text: result.potential_risks, color: 'text-amber-300' },
            ].map((item, idx) => (
              <motion.div
                key={item.title}
                initial={reducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: 0.06 * idx }}
              >
                <GlassCard className="h-full space-y-1.5">
                  <h3 className={`text-xs font-semibold uppercase tracking-wider ${item.color}`}>
                    {item.title}
                  </h3>
                  <p className="text-xs text-cc-text-secondary leading-relaxed">{item.text}</p>
                </GlassCard>
              </motion.div>
            ))}
          </div>

          {result.duplication_notes.length > 0 && (
            <GlassCard className="space-y-1.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-cc-muted">
                Static Duplication &amp; Complexity Signals
              </h3>
              <ul className="list-disc pl-5 text-xs text-cc-text-secondary space-y-1">
                {result.duplication_notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </GlassCard>
          )}
        </motion.div>
      ) : null}
    </div>
  );
};
