import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useNavigate } from 'react-router-dom';
import { Bot, Bug, ExternalLink, Search, ShieldAlert } from 'lucide-react';
import { AnimatedCounter, DataStream, useReducedMotionPref } from '@/components/motion';
import {
  EmptyState,
  ErrorState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassModal,
  LoadingState,
  SeverityBadge,
} from '@/components/ui/GlassPrimitives';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { useRepos } from '@/context/RepoContext';
import { bugService, chatService, extractErrorMessage } from '@/services';
import { isRepoUsable, type BugAnalysisResponse, type BugFinding } from '@/types';

export const BugsPage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId, selectedRepo } = useRepos();
  const { getCached, setCached } = useAnalysisCache();
  const navigate = useNavigate();
  const reducedMotion = useReducedMotionPref();

  const [report, setReport] = useState<BugAnalysisResponse | null>(null);
  const [severityFilter, setSeverityFilter] = useState('all');
  const [confidenceFilter, setConfidenceFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [explainTarget, setExplainTarget] = useState<BugFinding | null>(null);
  const [explaining, setExplaining] = useState(false);
  const [aiNote, setAiNote] = useState('');

  const loadExisting = async (forceRefresh = false) => {
    if (!selectedRepoId) return;
    const key = `bugs:report:${selectedRepoId}`;
    if (!forceRefresh) {
      const cached = getCached<BugAnalysisResponse>(key);
      if (cached) {
        setReport(cached);
        setError(null);
        return;
      }
    }
    setLoading(true);
    setError(null);
    try {
      const data = await bugService.getFindings(selectedRepoId);
      setReport(data);
      setCached(key, data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRepoId) {
      void loadExisting(false);
    } else {
      setReport(null);
    }
  }, [selectedRepoId]);

  const handleScan = async () => {
    if (!selectedRepoId) return;
    setScanning(true);
    setError(null);
    try {
      const data = await bugService.analyze(selectedRepoId, true);
      setReport(data);
      setCached(`bugs:report:${selectedRepoId}`, data);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setScanning(false);
    }
  };

  const handleExplainFinding = async (finding: BugFinding) => {
    if (!selectedRepoId) return;
    setExplainTarget(finding);
    const cacheKey = `bugs:explain:${selectedRepoId}:${finding.id}`;
    const cached = getCached<string>(cacheKey);
    if (cached) {
      setAiNote(cached);
      setExplaining(false);
      return;
    }
    setExplaining(true);
    setAiNote('');
    try {
      const res = await chatService.explainCode(selectedRepoId, {
        file_path: finding.file_path,
        start_line: finding.start_line,
        end_line: finding.end_line,
        question: `Analyze this ${finding.severity} finding (${finding.title}) and explain how to safely fix it.`,
      });
      setAiNote(res.explanation);
      setCached(cacheKey, res.explanation);
    } catch (err) {
      setAiNote(`Unable to explain: ${extractErrorMessage(err)}`);
    } finally {
      setExplaining(false);
    }
  };

  const filteredFindings = useMemo(() => {
    const items = report?.findings || [];
    const q = search.toLowerCase().trim();
    return items.filter((f) => {
      if (severityFilter !== 'all' && f.severity !== severityFilter) return false;
      if (confidenceFilter !== 'all' && f.confidence !== confidenceFilter) return false;
      if (
        q &&
        !f.title.toLowerCase().includes(q) &&
        !f.file_path.toLowerCase().includes(q) &&
        !f.explanation.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [report, severityFilter, confidenceFilter, search]);

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="No repositories connected"
        description="Connect and index a repository to scan for bugs, missing error handling, and security risks."
        icon={<Bug className="w-6 h-6" />}
      />
    );
  }

  const counts = report?.counts_by_severity || { critical: 0, high: 0, medium: 0, low: 0 };

  return (
    <div className="space-y-4">
      <GlassCard className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-display font-bold text-cc-text">Bug &amp; Security Analysis</h2>
          <p className="text-xs text-cc-text-secondary">
            Static pattern inspection combined with grounded Nemotron 3.5 Super VL 120B code auditing (no code is executed).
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
          <GlassButton
            loading={scanning}
            disabled={!isRepoUsable(selectedRepo)}
            onClick={handleScan}
          >
            <ShieldAlert className="w-4 h-4" />
            Scan Repository
          </GlassButton>
        </div>
      </GlassCard>

      {/* Severity Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          { label: 'Total Findings', val: report?.total_findings ?? 0, color: 'text-cc-text', glow: '' },
          { label: 'Critical', val: counts.critical || 0, color: 'text-rose-400', glow: 'border-rose-500/35' },
          { label: 'High', val: counts.high || 0, color: 'text-orange-400', glow: 'border-orange-500/35' },
          { label: 'Medium', val: counts.medium || 0, color: 'text-amber-400', glow: 'border-amber-500/30' },
          { label: 'Low', val: counts.low || 0, color: 'text-sky-400', glow: 'border-sky-500/30' },
        ].map((card) => (
          <GlassCard key={card.label} className={`p-4 text-center ${card.val > 0 ? card.glow : ''}`}>
            <p className="text-xs text-cc-text-secondary">{card.label}</p>
            <p className={`text-2xl font-bold mt-1 ${card.color}`}>
              <AnimatedCounter value={card.val} />
            </p>
          </GlassCard>
        ))}
      </div>

      {/* Filters */}
      <GlassCard className="p-3 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[200px]">
          <GlassInput
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter findings by title, file, or description..."
            icon={<Search className="w-4 h-4" />}
          />
        </div>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
        >
          <option value="all">All Severities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <select
          value={confidenceFilter}
          onChange={(e) => setConfidenceFilter(e.target.value)}
          className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
        >
          <option value="all">Confirmed &amp; Potential</option>
          <option value="confirmed">Confirmed Only</option>
          <option value="potential">Potential Only</option>
        </select>
      </GlassCard>

      {error && <ErrorState message={error} onRetry={handleScan} />}

      {report?.analysis_note && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
          {report.analysis_note}
        </div>
      )}

      {scanning ? (
        <GlassCard className="relative overflow-hidden space-y-3 border-rose-500/30">
          {!reducedMotion && (
            <div
              aria-hidden="true"
              className="cc-scan-beam pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-transparent via-cc-cyan/15 to-transparent"
            />
          )}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400" />
              <span className="text-sm font-semibold text-cc-text">
                Static AST &amp; Security Scanner Active
              </span>
            </div>
            <span className="text-[11px] font-mono text-cc-cyan">
              Read-only inspection • No code executed
            </span>
          </div>
          <DataStream active tone="rose" />
          <LoadingState message="Scanning repository files with static analyzers and Nemotron 3.5 Super VL 120B..." />
        </GlassCard>
      ) : loading ? (
        <LoadingState message="Loading findings..." />
      ) : filteredFindings.length === 0 ? (
        <EmptyState
          title="No findings displayed"
          description={
            report?.total_findings === 0
              ? 'Run "Scan Repository" to analyze this codebase for potential bugs and security issues.'
              : 'No findings match the current filter criteria.'
          }
          icon={<Bug className="w-6 h-6" />}
          action={
            <GlassButton onClick={handleScan} disabled={!isRepoUsable(selectedRepo)}>
              Run Scan Now
            </GlassButton>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredFindings.map((f, idx) => {
            const sevBorder =
              f.severity === 'critical'
                ? 'border-rose-500/35'
                : f.severity === 'high'
                ? 'border-orange-500/30'
                : f.severity === 'medium'
                ? 'border-amber-500/25'
                : '';
            return (
              <motion.div
                key={f.id}
                initial={reducedMotion ? false : { opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: Math.min(idx * 0.04, 0.28) }}
              >
                <GlassCard className={`space-y-3 ${sevBorder}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <SeverityBadge severity={f.severity} />
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded-full border ${
                            f.confidence === 'confirmed'
                              ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                              : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                          }`}
                        >
                          {f.confidence === 'confirmed' ? 'Confirmed Issue' : 'Potential Issue'}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded bg-white/5 text-cc-text-secondary">
                          {f.source}
                        </span>
                      </div>
                      <h3 className="text-base font-semibold text-cc-text">{f.title}</h3>
                      <p className="text-xs font-mono text-cc-cyan">
                        {f.file_path} · Lines {f.start_line}–{f.end_line}
                      </p>
                    </div>

                    <div className="flex gap-2">
                      <GlassButton
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          navigate(
                            `/repositories/${selectedRepoId}?file=${encodeURIComponent(f.file_path)}&start=${f.start_line}&end=${f.end_line}`
                          )
                        }
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Code
                      </GlassButton>
                      <GlassButton size="sm" onClick={() => handleExplainFinding(f)}>
                        <Bot className="w-3.5 h-3.5" />
                        Explain with AI
                      </GlassButton>
                    </div>
                  </div>

                  <p className="text-xs text-cc-text-secondary leading-relaxed">{f.explanation}</p>

                  <pre className="rounded-xl bg-[var(--cc-code-bg)] border border-[var(--cc-glass-border)] p-3 text-xs font-mono text-cc-text overflow-x-auto">
                    {f.supporting_code}
                  </pre>

                  <div className="rounded-xl bg-emerald-500/5 border border-emerald-500/25 p-3">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300 mb-1">
                      Suggested Fix
                    </p>
                    <p className="text-xs text-cc-text-secondary">{f.suggested_fix}</p>
                  </div>
                </GlassCard>
              </motion.div>
            );
          })}
        </div>
      )}

      <GlassModal
        open={Boolean(explainTarget)}
        onClose={() => setExplainTarget(null)}
        title={explainTarget?.title || 'AI Finding Analysis'}
        subtitle={explainTarget ? `${explainTarget.file_path}:${explainTarget.start_line}-${explainTarget.end_line}` : ''}
        maxWidth="max-w-2xl"
      >
        {explaining ? (
          <LoadingState message="Analyzing finding with Nemotron 3.5 Super VL 120B..." />
        ) : (
          <div className="cc-markdown text-xs max-h-96 overflow-y-auto">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{aiNote}</ReactMarkdown>
          </div>
        )}
      </GlassModal>
    </div>
  );
};
