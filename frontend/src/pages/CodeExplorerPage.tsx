import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Code2 } from 'lucide-react';
import { AIInsightsPanel } from '@/components/workspace/AIInsightsPanel';
import { CodeViewer } from '@/components/workspace/CodeViewer';
import { FileExplorer } from '@/components/workspace/FileExplorer';
import { EmptyState, GlassButton, GlassCard, LoadingState } from '@/components/ui/GlassPrimitives';
import { useRepos } from '@/context/RepoContext';
import { explorerService, extractErrorMessage } from '@/services';
import { isRepoUsable, type FileContentResponse, type TreeNode } from '@/types';

function firstFile(nodes: TreeNode[]): string | null {
  for (const n of nodes) {
    if (n.type === 'file') return n.path;
    const hit = firstFile(n.children || []);
    if (hit) return hit;
  }
  return null;
}

export const CodeExplorerPage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId, selectedRepo } = useRepos();
  const navigate = useNavigate();

  const [tree, setTree] = useState<TreeNode[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [fileData, setFileData] = useState<FileContentResponse | null>(null);
  const [hlStart, setHlStart] = useState<number | null>(null);
  const [hlEnd, setHlEnd] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingFile, setLoadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedPath(null);
    setFileData(null);
    setHlStart(null);
    setHlEnd(null);
    if (!selectedRepoId || !isRepoUsable(selectedRepo)) {
      setTree([]);
      return;
    }
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const treeData = await explorerService.getTree(selectedRepoId);
        if (!mounted) return;
        setTree(treeData);
        const f = selectedRepo?.entry_points?.[0] || firstFile(treeData);
        setSelectedPath(f);
      } catch (err) {
        if (mounted) setError(extractErrorMessage(err));
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [selectedRepoId, selectedRepo?.status]);

  useEffect(() => {
    if (!selectedRepoId || !selectedPath) return;
    let mounted = true;
    setLoadingFile(true);
    void explorerService
      .getFile(selectedRepoId, selectedPath)
      .then((res) => {
        if (mounted) setFileData(res);
      })
      .catch((err) => {
        if (mounted) setError(extractErrorMessage(err, 'Failed to load file contents.'));
      })
      .finally(() => {
        if (mounted) setLoadingFile(false);
      });
    return () => {
      mounted = false;
    };
  }, [selectedRepoId, selectedPath]);

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="No repositories connected"
        description="Connect a public GitHub repository to explore its source tree and symbols."
        icon={<Code2 className="w-6 h-6" />}
        action={<GlassButton onClick={() => navigate('/repositories?connect=1')}>Connect Repository</GlassButton>}
      />
    );
  }

  return (
    <div className="space-y-3 h-[calc(100vh-80px)] min-h-[520px] flex flex-col w-full">
      <GlassCard className="py-2.5 px-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3">
          <Code2 className="w-4 h-4 text-cc-cyan" />
          <span className="text-sm font-semibold text-cc-text">Code Explorer</span>
        </div>
        <select
          value={selectedRepoId || ''}
          onChange={(e) => setSelectedRepoId(e.target.value)}
          className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-1.5 text-xs text-cc-text focus:outline-none"
        >
          {repositories.map((r) => (
            <option key={r.id} value={r.id}>
              {r.full_name} ({r.status})
            </option>
          ))}
        </select>
      </GlassCard>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading file explorer..." />
      ) : (
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 gap-3">
          <GlassCard className="lg:col-span-3 p-0 overflow-hidden">
            <FileExplorer
              tree={tree}
              selectedPath={selectedPath}
              onSelectFile={(p) => {
                setSelectedPath(p);
                setHlStart(null);
                setHlEnd(null);
              }}
            />
          </GlassCard>
          <GlassCard className="lg:col-span-6 p-0 overflow-hidden">
            {loadingFile ? (
              <LoadingState message={`Opening ${selectedPath}...`} />
            ) : fileData ? (
              <CodeViewer
                filePath={fileData.path}
                language={fileData.language}
                content={fileData.content}
                highlightStart={hlStart}
                highlightEnd={hlEnd}
              />
            ) : (
              <div className="p-6 text-xs text-cc-muted">Select an indexed repository and file.</div>
            )}
          </GlassCard>
          <GlassCard className="lg:col-span-3 p-0 overflow-hidden">
            <AIInsightsPanel
              repoId={selectedRepoId || ''}
              fileData={fileData}
              onJumpToLines={(s, e) => {
                setHlStart(s);
                setHlEnd(e);
              }}
              onSelectRelatedFile={(p) => setSelectedPath(p)}
              onAskInMentor={(prompt) => navigate(`/mentor?q=${encodeURIComponent(prompt)}`)}
            />
          </GlassCard>
        </div>
      )}
    </div>
  );
};
