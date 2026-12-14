import React, { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { GitBranch, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { IndexingVisualizer } from '@/components/motion';
import { AIInsightsPanel } from '@/components/workspace/AIInsightsPanel';
import { CodeViewer } from '@/components/workspace/CodeViewer';
import { FileExplorer } from '@/components/workspace/FileExplorer';
import { RepoImagePreview, isImageAssetPath } from '@/components/workspace/RepoImagePreview';
import {
  EmptyState,
  ErrorState,
  GlassButton,
  GlassCard,
  LoadingState,
  StatusIndicator,
} from '@/components/ui/GlassPrimitives';
import { useRepos } from '@/context/RepoContext';
import { explorerService, extractErrorMessage, repositoryService } from '@/services';
import { isRepoUsable, type FileContentResponse, type Repository, type TreeNode } from '@/types';

function findFirstFile(nodes: TreeNode[]): string | null {
  for (const n of nodes) {
    if (n.type === 'file') return n.path;
    const found = findFirstFile(n.children || []);
    if (found) return found;
  }
  return null;
}

export const WorkspacePage: React.FC = () => {
  const { repoId } = useParams<{ repoId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { setSelectedRepoId } = useRepos();

  const [repo, setRepo] = useState<Repository | null>(null);
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(searchParams.get('file'));
  const [fileData, setFileData] = useState<FileContentResponse | null>(null);
  const [highlightStart, setHighlightStart] = useState<number | null>(
    searchParams.get('start') ? Number(searchParams.get('start')) : null
  );
  const [highlightEnd, setHighlightEnd] = useState<number | null>(
    searchParams.get('end') ? Number(searchParams.get('end')) : null
  );
  const [showInsights, setShowInsights] = useState(true);
  const [loading, setLoading] = useState(true);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!repoId) return;
    setSelectedRepoId(repoId);
    let mounted = true;
    const loadWorkspace = async () => {
      setLoading(true);
      setError(null);
      try {
        const [repoInfo, treeData] = await Promise.all([
          repositoryService.get(repoId),
          explorerService.getTree(repoId),
        ]);
        if (!mounted) return;
        setRepo(repoInfo);
        setTree(treeData);
        const paramFile = searchParams.get('file');
        const initialFile = paramFile || repoInfo.entry_points?.[0] || findFirstFile(treeData);
        if (initialFile) {
          setSelectedPath(initialFile);
        }
      } catch (err) {
        if (mounted) setError(extractErrorMessage(err));
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void loadWorkspace();
    return () => {
      mounted = false;
    };
  }, [repoId]);

  useEffect(() => {
    if (!repo || !['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(repo.status)) {
      return;
    }
    const timer = setInterval(async () => {
      try {
        const latest = await repositoryService.get(repo.id);
        setRepo(latest);
        if (isRepoUsable(latest)) {
          const treeData = await explorerService.getTree(latest.id);
          setTree(treeData);
          const initialFile = latest.entry_points?.[0] || findFirstFile(treeData);
          if (initialFile) setSelectedPath(initialFile);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [repo?.id, repo?.status]);

  useEffect(() => {
    if (!repoId || !selectedPath) return;
    if (isImageAssetPath(selectedPath)) {
      setFileData(null);
      setLoadingFile(false);
      return;
    }
    let mounted = true;
    const loadFile = async () => {
      setLoadingFile(true);
      try {
        const data = await explorerService.getFile(repoId, selectedPath);
        if (mounted) setFileData(data);
      } catch (err) {
        if (mounted) setError(extractErrorMessage(err));
      } finally {
        if (mounted) setLoadingFile(false);
      }
    };
    void loadFile();
    return () => {
      mounted = false;
    };
  }, [repoId, selectedPath]);

  const handleSelectFile = (path: string, start?: number, end?: number) => {
    setSelectedPath(path);
    setHighlightStart(start ?? null);
    setHighlightEnd(end ?? null);
    setSearchParams({
      file: path,
      ...(start ? { start: String(start) } : {}),
      ...(end ? { end: String(end) } : {}),
    });
  };

  if (loading) return <LoadingState message="Loading repository workspace..." />;
  if (error && !repo) return <ErrorState message={error} />;
  if (!repo) {
    return (
      <EmptyState
        title="Repository not found"
        description="Return to My Repositories to connect or select a repository."
        action={<GlassButton onClick={() => navigate('/repositories')}>My Repositories</GlassButton>}
      />
    );
  }

  return (
    <div className="space-y-3 h-[calc(100vh-80px)] min-h-[520px] flex flex-col w-full">
      {/* Workspace top bar */}
      <GlassCard className="py-2.5 px-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <GitBranch className="w-4 h-4 text-cc-cyan shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-cc-text truncate">{repo.full_name}</span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/5 border border-[var(--cc-glass-border)] text-cc-text-secondary">
                {repo.default_branch}
              </span>
            </div>
          </div>
          <StatusIndicator status={repo.status} />
        </div>

        <div className="flex items-center gap-2">
          <GlassButton
            variant="secondary"
            size="sm"
            onClick={() => navigate('/mentor')}
          >
            Open AI Mentor
          </GlassButton>
          <GlassButton
            variant="ghost"
            size="sm"
            onClick={() => setShowInsights((v) => !v)}
            title="Toggle AI Insights panel"
          >
            {showInsights ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
            <span className="hidden sm:inline">Insights</span>
          </GlassButton>
        </div>
      </GlassCard>

      {/* Three-Panel IDE Grid */}
      {repo.status === 'pending' ? (
        <GlassCard className="p-8 text-center space-y-3">
          <EmptyState
            title="Repository not indexed yet"
            description="Auto-indexing was disabled when connecting this repository. Start indexing to clone, parse AST symbols, and explore source files."
            action={
              <GlassButton
                onClick={async () => {
                  try {
                    await repositoryService.triggerIndex(repo.id);
                    const updated = await repositoryService.get(repo.id);
                    setRepo(updated);
                  } catch (err) {
                    setError(extractErrorMessage(err));
                  }
                }}
              >
                Start Indexing Now
              </GlassButton>
            }
          />
        </GlassCard>
      ) : !isRepoUsable(repo) && ['queued', 'cloning', 'parsing', 'embedding', 'indexing', 'failed', 'cancelled'].includes(repo.status) ? (
        <GlassCard className="p-6 max-w-2xl mx-auto w-full space-y-4">
          <IndexingVisualizer
            status={repo.status}
            progress={repo.progress_percent}
            stageMessage={repo.current_stage_message}
            errorMessage={repo.error_message}
            filesDiscovered={repo.files_discovered ?? repo.total_files}
            filesParsed={repo.files_parsed ?? repo.indexed_files}
            chunksGenerated={repo.chunks_generated ?? 0}
            imagesDiscovered={repo.images_discovered ?? 0}
            imagesSelected={repo.images_selected ?? 0}
            textChunksEmbedded={repo.text_chunks_embedded ?? repo.chunks_embedded ?? 0}
            imageEmbeddingsCompleted={repo.image_embeddings_completed ?? 0}
            vectorsStored={repo.vectors_stored ?? 0}
            failedChunks={repo.failed_chunks ?? 0}
            speedPerSec={repo.processing_speed_items_per_sec}
            durationSeconds={repo.indexing_duration_seconds}
            cancelRequested={Boolean(repo.cancel_requested)}
            onCancel={
              ['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(repo.status)
                ? async () => {
                    await repositoryService.cancelIndex(repo.id);
                    const updated = await repositoryService.get(repo.id);
                    setRepo(updated);
                  }
                : undefined
            }
          />
          {['failed', 'cancelled'].includes(repo.status) && (
            <div className="flex justify-end">
              <GlassButton
                size="sm"
                onClick={async () => {
                  try {
                    await repositoryService.triggerIndex(repo.id);
                    const updated = await repositoryService.get(repo.id);
                    setRepo(updated);
                  } catch (err) {
                    setError(extractErrorMessage(err));
                  }
                }}
              >
                Resume / Re-index Repository
              </GlassButton>
            </div>
          )}
        </GlassCard>
      ) : (
      <div className="flex-1 min-h-0 flex flex-col gap-3">
        {repo.status !== 'completed' && (
          <GlassCard className="px-4 py-2.5 border border-amber-500/35 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="text-xs text-amber-200">
              <span className="font-semibold">Partial index usable:</span>{' '}
              {repo.current_stage_message || repo.error_message}
            </div>
            <GlassButton
              size="sm"
              variant="secondary"
              onClick={async () => {
                try {
                  await repositoryService.triggerIndex(repo.id);
                  const updated = await repositoryService.get(repo.id);
                  setRepo(updated);
                } catch (err) {
                  setError(extractErrorMessage(err));
                }
              }}
            >
              Resume / Re-index
            </GlassButton>
          </GlassCard>
        )}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: File Explorer */}
        <GlassCard className="lg:col-span-3 p-0 overflow-hidden flex flex-col min-h-[240px]">
          <div className="px-3.5 py-2.5 border-b border-[var(--cc-glass-border)] flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-cc-muted">
              Explorer
            </span>
            <span className="text-[11px] text-cc-text-secondary">{repo.indexed_files} files</span>
          </div>
          <div className="flex-1 min-h-0">
            <FileExplorer
              tree={tree}
              selectedPath={selectedPath}
              onSelectFile={(p) => handleSelectFile(p)}
            />
          </div>
        </GlassCard>

        {/* Center: Monaco Code Viewer */}
        <GlassCard
          className={`${
            showInsights ? 'lg:col-span-6' : 'lg:col-span-9'
          } p-0 overflow-hidden flex flex-col min-h-[380px]`}
        >
          {loadingFile ? (
            <LoadingState message={`Opening ${selectedPath}...`} />
          ) : selectedPath && isImageAssetPath(selectedPath) ? (
            <div className="p-4 flex-1 flex flex-col min-h-0">
              <RepoImagePreview repoId={repo.id} filePath={selectedPath} />
            </div>
          ) : fileData ? (
            <CodeViewer
              filePath={fileData.path}
              language={fileData.language}
              content={fileData.content}
              highlightStart={highlightStart}
              highlightEnd={highlightEnd}
            />
          ) : (
            <div className="p-6 text-sm text-cc-muted">Select a file from the explorer to view source code.</div>
          )}
        </GlassCard>

        {/* Right: AI Insights */}
        {showInsights && (
          <GlassCard className="lg:col-span-3 p-0 overflow-hidden flex flex-col min-h-[260px]">
            <AIInsightsPanel
              repoId={repo.id}
              fileData={fileData}
              onJumpToLines={(s, e) => {
                setHighlightStart(s);
                setHighlightEnd(e);
              }}
              onSelectRelatedFile={(p) => handleSelectFile(p)}
              onAskInMentor={(prompt) => navigate(`/mentor?q=${encodeURIComponent(prompt)}`)}
            />
          </GlassCard>
        )}
      </div>
      </div>
      )}
    </div>
  );
};
