import React from 'react';
import { Bot, ExternalLink, FolderOpen, RefreshCw, Trash2 } from 'lucide-react';
import { GlassButton, GlassCard, StatusIndicator } from '@/components/ui/GlassPrimitives';
import { IndexingVisualizer } from '@/components/motion';
import { isRepoUsable, type Repository } from '@/types';

interface RepositoryCardProps {
  repo: Repository;
  onOpenWorkspace: (repo: Repository) => void;
  onAskAI: (repo: Repository) => void;
  onReindex: (repo: Repository) => void;
  onCancel?: (repo: Repository) => void;
  onDelete: (repo: Repository) => void;
}

export const RepositoryCard: React.FC<RepositoryCardProps> = ({
  repo,
  onOpenWorkspace,
  onAskAI,
  onReindex,
  onCancel,
  onDelete,
}) => {
  const langs = Object.entries(repo.primary_languages || {}).slice(0, 4);
  const isIndexing = ['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(repo.status);

  return (
    <GlassCard interactive elevateOnHover className="flex flex-col justify-between gap-4">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-cc-text truncate">{repo.name}</h3>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-white/5 border border-[var(--cc-glass-border)] text-cc-text-secondary">
                {repo.default_branch}
              </span>
            </div>
            <a
              href={repo.github_url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-cc-cyan hover:underline mt-0.5 truncate max-w-full"
            >
              <span className="truncate">{repo.full_name}</span>
              <ExternalLink className="w-3 h-3 shrink-0" />
            </a>
          </div>
          <StatusIndicator status={repo.status} />
        </div>

        <p className="text-xs text-cc-text-secondary line-clamp-2 min-h-[32px]">
          {repo.description || 'Connected GitHub repository analyzed by CodeCraft.'}
        </p>

        {/* Real-time indexing telemetry, checkpoints & API error display */}
        {(isIndexing ||
          repo.status === 'failed' ||
          repo.status === 'cancelled' ||
          (repo.vectors_stored ?? 0) > 0 ||
          (repo.indexing_duration_seconds ?? null) !== null) && (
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
            onCancel={isIndexing && onCancel ? () => onCancel(repo) : undefined}
            compact={repo.status === 'completed'}
          />
        )}

        {/* Language & Metrics */}
        <div className="flex flex-wrap gap-1.5">
          {langs.map(([lang, count]) => (
            <span
              key={lang}
              className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-white/5 border border-[var(--cc-glass-border)] text-cc-text-secondary"
            >
              {lang} ({count})
            </span>
          ))}
        </div>

        <div className="grid grid-cols-3 gap-2 pt-1 text-center">
          <div className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] py-2 px-1">
            <p className="text-sm font-bold text-cc-text">{repo.indexed_files}</p>
            <p className="text-[10px] text-cc-muted">Files</p>
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] py-2 px-1">
            <p className="text-sm font-bold text-cc-text">{repo.total_functions}</p>
            <p className="text-[10px] text-cc-muted">Functions</p>
          </div>
          <div className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] py-2 px-1">
            <p className="text-sm font-bold text-cc-text">{repo.total_classes}</p>
            <p className="text-[10px] text-cc-muted">Classes</p>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--cc-glass-border)]">
        <GlassButton
          size="sm"
          onClick={() => onOpenWorkspace(repo)}
          disabled={!isRepoUsable(repo)}
          className="flex-1"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          Workspace
        </GlassButton>
        <GlassButton
          variant="secondary"
          size="sm"
          onClick={() => onAskAI(repo)}
          disabled={!isRepoUsable(repo)}
        >
          <Bot className="w-3.5 h-3.5" />
          Ask AI
        </GlassButton>
        <GlassButton
          variant={repo.status === 'pending' ? 'primary' : 'ghost'}
          size="sm"
          onClick={() => onReindex(repo)}
          disabled={isIndexing}
          title={repo.status === 'pending' ? 'Start indexing' : 'Re-index repository'}
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isIndexing ? 'animate-spin' : ''}`} />
          {repo.status === 'pending' && <span>Index</span>}
        </GlassButton>
        <GlassButton
          variant="ghost"
          size="sm"
          onClick={() => onDelete(repo)}
          title="Delete repository"
          className="hover:text-rose-400"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </GlassButton>
      </div>
    </GlassCard>
  );
};
