import React, { useState } from 'react';
import { GitBranch, Link2 } from 'lucide-react';
import { GlassButton, GlassCard, GlassInput } from '@/components/ui/GlassPrimitives';
import { extractErrorMessage, repositoryService } from '@/services';
import type { Repository } from '@/types';

const GITHUB_URL_RE = /^https:\/\/(www\.)?github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(\.git)?\/?$/;

export const ConnectRepoCard: React.FC<{
  onConnected: (repo: Repository) => void;
  autoIndex?: boolean;
}> = ({ onConnected, autoIndex = true }) => {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isValidSyntax = !url.trim() || GITHUB_URL_RE.test(url.trim());

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const trimmed = url.trim();
    if (!GITHUB_URL_RE.test(trimmed)) {
      setError('Enter a valid public HTTPS GitHub URL (e.g. https://github.com/tiangolo/fastapi).');
      return;
    }

    setLoading(true);
    try {
      const repo = await repositoryService.connect(trimmed, autoIndex);
      setSuccess(
        autoIndex
          ? `Connected ${repo.full_name} and started repository indexing.`
          : `Connected ${repo.full_name}. Click Index to start repository analysis.`
      );
      setUrl('');
      onConnected(repo);
    } catch (err) {
      setError(extractErrorMessage(err, 'Unable to connect repository.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <GlassCard className="relative overflow-hidden border-cc-cyan/25">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 max-w-xl">
          <h2 className="text-xl font-display font-bold text-cc-text">
            Bring Your Codebase to Life
          </h2>
          <p className="text-sm text-cc-text-secondary">
            Connect your public GitHub repository and let CodeCraft parse AST symbols, map architecture, and index semantic embeddings.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 max-w-xl w-full space-y-2">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <GlassInput
              type="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
                setSuccess(null);
              }}
              placeholder="https://github.com/owner/repository"
              icon={<Link2 className="w-4 h-4" />}
              error={!isValidSyntax ? 'Format: https://github.com/owner/repo' : undefined}
            />
            <GlassButton type="submit" loading={loading} size="lg" className="shrink-0">
              <GitBranch className="w-4 h-4" />
              Connect Repository
            </GlassButton>
          </div>

          {error && <p className="text-xs text-cc-error">{error}</p>}
          {success && <p className="text-xs text-cc-success">{success}</p>}
        </form>
      </div>
    </GlassCard>
  );
};
