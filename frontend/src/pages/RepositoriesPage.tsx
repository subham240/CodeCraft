import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { FolderGit2, Plus, Search } from 'lucide-react';
import { ConnectRepoCard } from '@/components/repositories/ConnectRepoCard';
import { RepositoryCard } from '@/components/repositories/RepositoryCard';
import {
  EmptyState,
  GlassButton,
  GlassInput,
  GlassModal,
  LoadingState,
} from '@/components/ui/GlassPrimitives';
import { useRepos } from '@/context/RepoContext';
import { extractErrorMessage, repositoryService, settingsService } from '@/services';
import type { Repository } from '@/types';

export const RepositoriesPage: React.FC = () => {
  const { repositories, loadingRepos, refreshRepositories, setSelectedRepoId } = useRepos();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'files'>('updated');
  const [showConnect, setShowConnect] = useState(searchParams.get('connect') === '1');
  const [deleteTarget, setDeleteTarget] = useState<Repository | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [autoIndexing, setAutoIndexing] = useState(true);

  useEffect(() => {
    void settingsService
      .getSettings()
      .then((cfg) => setAutoIndexing(cfg.auto_indexing))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (searchParams.get('connect') === '1') {
      setShowConnect(true);
    }
  }, [searchParams]);

  const hasActiveIndexing = repositories.some((r) =>
    ['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(r.status)
  );

  // Poll active indexing repositories every 2.5s
  useEffect(() => {
    if (!hasActiveIndexing) return;
    const timer = setInterval(() => {
      void refreshRepositories();
    }, 2500);
    return () => clearInterval(timer);
  }, [hasActiveIndexing, refreshRepositories]);

  const filteredRepos = useMemo(() => {
    const q = query.toLowerCase().trim();
    const list = repositories.filter((r) => {
      const matchesQ =
        !q ||
        r.name.toLowerCase().includes(q) ||
        r.full_name.toLowerCase().includes(q) ||
        (r.description || '').toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'in_progress'
          ? ['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(r.status)
          : r.status === statusFilter);
      return matchesQ && matchesStatus;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'files') return b.indexed_files - a.indexed_files;
      return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
    });
  }, [repositories, query, statusFilter, sortBy]);

  const handleReindex = async (repo: Repository) => {
    setActionError(null);
    try {
      await repositoryService.triggerIndex(repo.id);
      await refreshRepositories();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    }
  };

  const handleCancel = async (repo: Repository) => {
    setActionError(null);
    try {
      await repositoryService.cancelIndex(repo.id);
      await refreshRepositories();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      await repositoryService.remove(deleteTarget.id);
      setDeleteTarget(null);
      await refreshRepositories();
    } catch (err) {
      setActionError(extractErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-display font-bold text-cc-text">My Repositories</h2>
          <p className="text-xs text-cc-text-secondary">
            Manage connected GitHub repositories, live indexing progress, and workspace access.
          </p>
        </div>
        <GlassButton
          onClick={() => setShowConnect((v) => !v)}
          size="md"
        >
          <Plus className="w-4 h-4" />
          Connect Repository
        </GlassButton>
      </div>

      {showConnect && (
        <ConnectRepoCard
          autoIndex={autoIndexing}
          onConnected={async (repo) => {
            setSelectedRepoId(repo.id);
            setSearchParams({});
            await refreshRepositories();
          }}
        />
      )}

      {actionError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300">
          {actionError}
        </div>
      )}

      {/* Search, Filter & Sort Controls */}
      <div className="cc-glass-panel rounded-2xl p-3 flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[220px]">
          <GlassInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search repositories by name or description..."
            icon={<Search className="w-4 h-4" />}
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2.5 text-xs text-cc-text focus:outline-none"
        >
          <option value="all">All Statuses</option>
          <option value="completed">Completed</option>
          <option value="in_progress">In Progress</option>
          <option value="pending">Pending Index</option>
          <option value="cancelled">Cancelled</option>
          <option value="failed">Failed</option>
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'updated' | 'name' | 'files')}
          className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2.5 text-xs text-cc-text focus:outline-none"
        >
          <option value="updated">Sort: Recently Updated</option>
          <option value="name">Sort: Name</option>
          <option value="files">Sort: Most Files</option>
        </select>
      </div>

      {loadingRepos && repositories.length === 0 ? (
        <LoadingState message="Loading connected repositories..." />
      ) : filteredRepos.length === 0 ? (
        <EmptyState
          title="No matching repositories"
          description="Connect a public GitHub repository to start exploring source code and chatting with AI Mentor."
          icon={<FolderGit2 className="w-6 h-6" />}
          action={
            <GlassButton onClick={() => setShowConnect(true)}>
              <Plus className="w-4 h-4" />
              Connect First Repository
            </GlassButton>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredRepos.map((repo) => (
            <RepositoryCard
              key={repo.id}
              repo={repo}
              onOpenWorkspace={(r) => {
                setSelectedRepoId(r.id);
                navigate(`/repositories/${r.id}`);
              }}
              onAskAI={(r) => {
                setSelectedRepoId(r.id);
                navigate('/mentor');
              }}
              onReindex={handleReindex}
              onCancel={handleCancel}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}

      <GlassModal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Repository"
        subtitle={deleteTarget?.full_name}
      >
        <p className="text-sm text-cc-text-secondary mb-5">
          This permanently removes local cloned files, parsed AST symbols, ChromaDB embeddings, and conversation history for{' '}
          <strong className="text-cc-text">{deleteTarget?.full_name}</strong>.
        </p>
        <div className="flex justify-end gap-2.5">
          <GlassButton variant="secondary" onClick={() => setDeleteTarget(null)}>
            Cancel
          </GlassButton>
          <GlassButton variant="danger" loading={deleting} onClick={confirmDelete}>
            Delete Permanently
          </GlassButton>
        </div>
      </GlassModal>
    </div>
  );
};
