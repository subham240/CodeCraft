import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  Bot,
  Bug,
  Code2,
  FileCode2,
  FileText,
  FolderGit2,
  GitBranch,
  KeyRound,
  MessageSquare,
  Server,
  Sparkles,
} from 'lucide-react';
import { ActivityAreaChart } from '@/components/charts/ActivityAreaChart';
import { ConnectRepoCard } from '@/components/repositories/ConnectRepoCard';
import { ApiUsagePanel } from '@/components/settings/ApiUsagePanel';
import { IndexingVisualizer, useReducedMotionPref } from '@/components/motion';
import {
  EmptyState,
  ErrorState,
  GlassButton,
  GlassCard,
  LoadingState,
  StatCard,
  StatusIndicator,
} from '@/components/ui/GlassPrimitives';
import { useAuth } from '@/context/AuthContext';
import { useRepos } from '@/context/RepoContext';
import { extractErrorMessage, repositoryService, settingsService } from '@/services';
import type {
  ApiUsageSummary,
  DashboardSummary,
  HealthServicesResponse,
  Repository,
} from '@/types';

const QUICK_ACTIONS = [
  {
    label: 'Analyze Repository',
    detail: 'Connect & index a public GitHub codebase',
    to: '/repositories?connect=1',
    icon: FolderGit2,
  },
  {
    label: 'Ask AI Mentor',
    detail: 'Chat with cited files and line references',
    to: '/mentor',
    icon: Bot,
  },
  {
    label: 'Explore Code',
    detail: 'Browse files, AST symbols, and imports',
    to: '/explorer',
    icon: Code2,
  },
  {
    label: 'Find Functions',
    detail: 'Inspect parameters, call sites, and callers',
    to: '/functions',
    icon: Sparkles,
  },
  {
    label: 'Analyze Bugs',
    detail: 'Run static & AI vulnerability inspection',
    to: '/bugs',
    icon: Bug,
  },
  {
    label: 'Generate Documentation',
    detail: 'Synthesize README, setup, or API docs',
    to: '/documentation',
    icon: FileText,
  },
];

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { refreshRepositories, setSelectedRepoId } = useRepos();
  const navigate = useNavigate();
  const reducedMotion = useReducedMotionPref();
  const connectSectionRef = useRef<HTMLDivElement | null>(null);
  const apiUsageSectionRef = useRef<HTMLDivElement | null>(null);

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [servicesHealth, setServicesHealth] = useState<HealthServicesResponse | null>(null);
  const [usageSummary, setUsageSummary] = useState<ApiUsageSummary | null>(null);
  const [autoIndexing, setAutoIndexing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async (forceRefreshHealth = false) => {
    setError(null);
    try {
      const [sumData, healthData, cfg, usageData] = await Promise.all([
        repositoryService.getDashboardSummary(),
        settingsService.getServicesHealth(forceRefreshHealth),
        settingsService.getSettings(),
        settingsService.getUsageSummary(),
      ]);
      setSummary(sumData);
      setServicesHealth(healthData);
      setAutoIndexing(cfg.auto_indexing);
      setUsageSummary(usageData);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load dashboard summary.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const activeIndexingRepos = (summary?.recent_repositories || []).filter((r) =>
    ['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(r.status)
  );

  useEffect(() => {
    if (activeIndexingRepos.length === 0) return;
    const timer = setInterval(() => {
      void loadDashboard();
      void refreshRepositories();
    }, 2500);
    return () => clearInterval(timer);
  }, [activeIndexingRepos.length, loadDashboard, refreshRepositories]);

  const handleRepoConnected = async (repo: Repository) => {
    setSelectedRepoId(repo.id);
    await refreshRepositories();
    await loadDashboard();
  };

  const toggleAutoIndexing = async () => {
    const next = !autoIndexing;
    setAutoIndexing(next);
    try {
      await settingsService.updateSettings({ auto_indexing: next });
    } catch {
      setAutoIndexing(!next);
    }
  };

  if (loading) return <LoadingState message="Loading CodeCraft dashboard..." />;
  if (error) return <ErrorState message={error} onRetry={() => loadDashboard()} />;

  const containerVariants = {
    hidden: {},
    visible: {
      transition: { staggerChildren: 0.03 },
    },
  };

  const itemVariants = {
    hidden: reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { duration: 0.2, ease: [0.22, 1, 0.36, 1] as const },
    },
  };

  return (
    <motion.div
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-4 w-full"
    >
      {/* Clean Workspace Header */}
      <motion.div
        variants={itemVariants}
        className="rounded-glass border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-display font-bold text-cc-text truncate">
            Workspace Overview{user?.full_name ? ` — ${user.full_name.split(' ')[0]}` : ''}
          </h2>
          <p className="text-xs text-cc-text-secondary mt-0.5">
            Full-screen developer intelligence powered by Kimi K3.1 Pro &amp; Nemotron 3.5 Embed 8B
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <GlassButton
            variant="ghost"
            size="sm"
            onClick={() => apiUsageSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          >
            <KeyRound className="w-3.5 h-3.5 text-[#FF9B35]" />
            API &amp; Keys
          </GlassButton>
          <GlassButton variant="secondary" size="sm" onClick={() => navigate('/mentor')}>
            <Bot className="w-3.5 h-3.5 text-[#D58D70]" />
            AI Mentor
          </GlassButton>
          <GlassButton
            size="sm"
            onClick={() => {
              const input = connectSectionRef.current?.querySelector('input');
              if (input) {
                connectSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                input.focus();
              } else {
                navigate('/repositories?connect=1');
              }
            }}
          >
            <FolderGit2 className="w-3.5 h-3.5" />
            Analyze Repository
          </GlassButton>
        </div>
      </motion.div>

      {/* Four Core Metrics */}
      <motion.div
        variants={itemVariants}
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5"
      >
        <StatCard
          label="Total Repositories"
          value={summary?.total_repositories ?? 0}
          sublabel="Connected repositories"
          accent="orange"
          icon={<FolderGit2 className="w-4 h-4" />}
        />
        <StatCard
          label="Files Analyzed"
          value={summary?.indexed_files ?? 0}
          sublabel="AST parsed & chunked"
          accent="terracotta"
          icon={<Code2 className="w-4 h-4" />}
        />
        <StatCard
          label="Functions Indexed"
          value={summary?.analyzed_functions ?? 0}
          sublabel="Tree-sitter symbols"
          accent="muted-terracotta"
          icon={<GitBranch className="w-4 h-4" />}
        />
        <StatCard
          label="AI Queries"
          value={summary?.ai_conversations ?? 0}
          sublabel="Grounded mentor threads"
          accent="terracotta"
          icon={<MessageSquare className="w-4 h-4" />}
        />
      </motion.div>

      {/* Quick Repository Connect */}
      <motion.div variants={itemVariants} ref={connectSectionRef}>
        <ConnectRepoCard autoIndex={autoIndexing} onConnected={handleRepoConnected} />
      </motion.div>

      {/* Live Repository Indexing Pipeline Banner */}
      {activeIndexingRepos.length > 0 && (
        <motion.div variants={itemVariants}>
          <GlassCard className="space-y-3 border-[#FF9B35]/40">
            <h3 className="text-sm font-semibold text-cc-text">
              Active Indexing Pipeline: {activeIndexingRepos[0].full_name}
            </h3>
            <IndexingVisualizer
              status={activeIndexingRepos[0].status}
              progress={activeIndexingRepos[0].progress_percent}
              stageMessage={activeIndexingRepos[0].current_stage_message}
              errorMessage={activeIndexingRepos[0].error_message}
              filesDiscovered={activeIndexingRepos[0].files_discovered ?? activeIndexingRepos[0].total_files}
              filesParsed={activeIndexingRepos[0].files_parsed ?? activeIndexingRepos[0].indexed_files}
              chunksGenerated={activeIndexingRepos[0].chunks_generated ?? 0}
              imagesDiscovered={activeIndexingRepos[0].images_discovered ?? 0}
              imagesSelected={activeIndexingRepos[0].images_selected ?? 0}
              textChunksEmbedded={
                activeIndexingRepos[0].text_chunks_embedded ?? activeIndexingRepos[0].chunks_embedded ?? 0
              }
              imageEmbeddingsCompleted={activeIndexingRepos[0].image_embeddings_completed ?? 0}
              vectorsStored={activeIndexingRepos[0].vectors_stored ?? 0}
              failedChunks={activeIndexingRepos[0].failed_chunks ?? 0}
              speedPerSec={activeIndexingRepos[0].processing_speed_items_per_sec}
              durationSeconds={activeIndexingRepos[0].indexing_duration_seconds}
              cancelRequested={Boolean(activeIndexingRepos[0].cancel_requested)}
              onCancel={async () => {
                await repositoryService.cancelIndex(activeIndexingRepos[0].id);
                await refreshRepositories();
                await loadDashboard();
              }}
            />
          </GlassCard>
        </motion.div>
      )}

      {/* API Usage, Guardrail Limits & Direct API Key Integration */}
      <motion.div variants={itemVariants} ref={apiUsageSectionRef} id="api-usage">
        <ApiUsagePanel
          usage={usageSummary}
          servicesHealth={servicesHealth}
          onRefreshUsage={() => loadDashboard(true)}
          onKeyUpdated={(res) => {
            setServicesHealth(res.services);
          }}
        />
      </motion.div>

      {/* Clean Operational Grid */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* LEFT COLUMN */}
        <div className="xl:col-span-7 space-y-4">
          <GlassCard className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-semibold text-cc-text">
                Recent Repositories
              </h3>
              <button
                type="button"
                onClick={() => navigate('/repositories')}
                className="text-xs text-[#FF9B35] hover:underline"
              >
                View all
              </button>
            </div>
            {!summary?.recent_repositories.length ? (
              <EmptyState
                title="No repositories connected yet"
                description="Paste any public GitHub repository URL above to clone, parse, and analyze source files."
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {summary.recent_repositories.slice(0, 6).map((repo) => (
                  <button
                    key={repo.id}
                    type="button"
                    onClick={() => {
                      setSelectedRepoId(repo.id);
                      navigate(`/repositories/${repo.id}`);
                    }}
                    className="text-left rounded-xl bg-[var(--cc-glass-bg-secondary)] hover:bg-[var(--cc-glass-bg-hover)] border border-[var(--cc-glass-border)] hover:border-[#D58D70]/60 p-3 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-cc-text truncate">{repo.full_name}</span>
                      <StatusIndicator status={repo.status} />
                    </div>
                    <p className="text-xs font-mono text-cc-muted mt-1 truncate">
                      {repo.indexed_files} files · {repo.total_functions} functions
                    </p>
                  </button>
                ))}
              </div>
            )}
          </GlassCard>

          <GlassCard className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-semibold text-cc-text">
                Repository Activity
              </h3>
              <Activity className="w-4 h-4 text-[#FF9B35]" />
            </div>
            <ActivityAreaChart data={summary?.activity_series || []} />
          </GlassCard>
        </div>

        {/* RIGHT COLUMN */}
        <div className="xl:col-span-5 space-y-4">
          <GlassCard className="space-y-3">
            <h3 className="text-base font-display font-semibold text-cc-text">Quick Actions</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {QUICK_ACTIONS.map(({ label, detail, to, icon: Icon }) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => navigate(to)}
                  className="group w-full text-left rounded-xl bg-[var(--cc-glass-bg-secondary)] hover:bg-[var(--cc-glass-bg-hover)] border border-[var(--cc-glass-border)] hover:border-[#FF9B35]/50 px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-lg bg-[var(--cc-bg-elevated)] border border-[var(--cc-glass-border)] flex items-center justify-center text-[#D58D70] group-hover:text-[#FF9B35] shrink-0 transition-colors">
                      <Icon className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-cc-text truncate">{label}</p>
                      <p className="text-[11px] text-cc-muted truncate">{detail}</p>
                    </div>
                  </div>
                  <ArrowUpRight className="w-3.5 h-3.5 text-cc-muted group-hover:text-[#FF9B35] shrink-0 transition-colors" />
                </button>
              ))}
            </div>
          </GlassCard>

          <GlassCard className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#D58D70]" />
                <h3 className="text-base font-display font-semibold text-cc-text">
                  System &amp; Recent Events
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-cc-text-secondary">Auto-Index</span>
                <button
                  type="button"
                  onClick={toggleAutoIndexing}
                  className={`w-9 h-5 rounded-full transition-colors p-0.5 border border-[var(--cc-glass-border)] ${
                    autoIndexing ? 'bg-[#FF9B35]' : 'bg-[var(--cc-bg-elevated)]'
                  }`}
                  aria-label="Toggle auto indexing"
                >
                  <span
                    className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                      autoIndexing ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(servicesHealth?.services || []).map((svc) => (
                <div
                  key={svc.name}
                  className="rounded-lg bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-2.5 space-y-0.5"
                >
                  <StatusIndicator status={svc.status} label={svc.name} />
                  <p className="text-[11px] text-cc-muted truncate" title={svc.detail}>
                    {svc.detail}
                  </p>
                </div>
              ))}
            </div>

            {summary?.recent_activity && summary.recent_activity.length > 0 && (
              <div className="pt-2 border-t border-[var(--cc-glass-border)] space-y-1.5 max-h-[190px] overflow-y-auto pr-1">
                {summary.recent_activity.slice(0, 5).map((ev) => (
                  <div
                    key={ev.id}
                    className="rounded-lg bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] px-2.5 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode2 className="w-3.5 h-3.5 text-[#D58D70] shrink-0" />
                      <p className="text-xs text-cc-text truncate">{ev.title}</p>
                    </div>
                    <StatusIndicator status={ev.status} label="" />
                  </div>
                ))}
              </div>
            )}
          </GlassCard>
        </div>
      </motion.div>
    </motion.div>
  );
};
