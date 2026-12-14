import React, { useEffect, useState } from 'react';
import { ImageIcon } from 'lucide-react';
import { explorerService, extractErrorMessage } from '@/services';

export function isImageAssetPath(path?: string | null): boolean {
  return Boolean(path && /\.(png|jpe?g)$/i.test(path));
}

export const RepoImagePreview: React.FC<{
  repoId: string;
  filePath: string;
  alt?: string;
  dimensions?: string;
  compact?: boolean;
}> = ({ repoId, filePath, alt, dimensions, compact = false }) => {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let currentUrl: string | null = null;
    setLoading(true);
    setError(null);
    setBlobUrl(null);

    explorerService
      .getImageBlobUrl(repoId, filePath)
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        currentUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => {
        if (active) setError(extractErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
    };
  }, [repoId, filePath]);

  return (
    <div
      className={`rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-code-bg)] overflow-hidden ${
        compact ? 'p-3' : 'p-5 flex-1 flex flex-col items-center justify-center'
      }`}
    >
      <div className="flex items-center justify-between gap-2 w-full mb-2 text-[11px] font-mono text-cc-text-secondary">
        <span className="inline-flex items-center gap-1.5 truncate">
          <ImageIcon className="w-3.5 h-3.5 text-cc-cyan shrink-0" />
          <span className="truncate">{filePath}</span>
        </span>
        {dimensions && <span className="shrink-0 text-cc-muted">{dimensions}</span>}
      </div>
      {loading ? (
        <div className="text-xs text-cc-muted py-6 text-center">Loading repository image...</div>
      ) : error ? (
        <div className="text-xs text-rose-300 py-4 text-center">{error}</div>
      ) : blobUrl ? (
        <img
          src={blobUrl}
          alt={alt || filePath}
          className={`mx-auto rounded-lg object-contain border border-white/10 ${
            compact ? 'max-h-52 w-auto' : 'max-h-[62vh] max-w-full'
          }`}
        />
      ) : null}
    </div>
  );
};
