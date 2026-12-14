import React from 'react';
import { Ban, CheckCircle2, Clock, Gauge, XCircle } from 'lucide-react';
import { DataStream } from './DataStream';
import type { Repository } from '@/types';

const PIPELINE_STEPS = [
  { key: 'connect', label: 'Connecting to GitHub', minPct: 0 },
  { key: 'clone', label: 'Cloning repository', minPct: 8 },
  { key: 'discover', label: 'Discovering text & images', minPct: 20 },
  { key: 'parse', label: 'Parsing AST & Markdown', minPct: 34 },
  { key: 'symbols', label: 'Token-aware chunking', minPct: 50 },
  { key: 'embed', label: 'NVIDIA Embed 8B', minPct: 58 },
  { key: 'vector', label: 'Storing 4096d vectors', minPct: 90 },
  { key: 'done', label: 'Finalizing indexing', minPct: 97 },
];

function resolveActiveStepIndex(status: Repository['status'], progress: number): number {
  if (status === 'completed') return PIPELINE_STEPS.length;
  if (status === 'queued') return 0;
  if (status === 'cloning') return 1;
  if (status === 'parsing') {
    if (progress >= 50) return 4;
    if (progress >= 34) return 3;
    return 2;
  }
  if (status === 'embedding') return 5;
  if (status === 'indexing') return progress >= 97 ? 7 : 6;
  return 0;
}

export const IndexingVisualizer: React.FC<{
  status: Repository['status'];
  progress: number;
  stageMessage?: string | null;
  errorMessage?: string | null;
  filesDiscovered?: number;
  filesParsed?: number;
  chunksGenerated?: number;
  imagesDiscovered?: number;
  imagesSelected?: number;
  textChunksEmbedded?: number;
  imageEmbeddingsCompleted?: number;
  vectorsStored?: number;
  failedChunks?: number;
  speedPerSec?: number | null;
  durationSeconds?: number | null;
  cancelRequested?: boolean;
  onCancel?: () => void;
  compact?: boolean;
}> = ({
  status,
  progress,
  stageMessage,
  errorMessage,
  filesDiscovered,
  chunksGenerated,
  imagesDiscovered,
  imagesSelected,
  textChunksEmbedded,
  imageEmbeddingsCompleted,
  vectorsStored,
  failedChunks = 0,
  speedPerSec,
  durationSeconds,
  cancelRequested = false,
  onCancel,
  compact = false,
}) => {
  const isRunning = ['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(status);
  const isCompleted = status === 'completed';
  const isFailed = status === 'failed';
  const isCancelled = status === 'cancelled';
  const activeIdx = resolveActiveStepIndex(status, progress);

  const hasTelemetry =
    filesDiscovered !== undefined ||
    chunksGenerated !== undefined ||
    imagesDiscovered !== undefined ||
    vectorsStored !== undefined ||
    failedChunks > 0 ||
    (durationSeconds !== undefined && durationSeconds !== null);

  return (
    <div className="rounded-xl bg-white/[0.04] border border-[var(--cc-glass-border)] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span
          className={`font-medium truncate flex items-center gap-1.5 ${
            isFailed
              ? 'text-rose-300'
              : isCancelled
              ? 'text-amber-300'
              : isCompleted
              ? 'text-emerald-300'
              : 'text-cc-cyan'
          }`}
        >
          {isCompleted && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
          {isFailed && <XCircle className="w-3.5 h-3.5 shrink-0" />}
          {isCancelled && <Ban className="w-3.5 h-3.5 shrink-0" />}
          <span className="truncate">
            {stageMessage ||
              (isCompleted
                ? 'Indexing completed successfully'
                : isCancelled
                ? 'Indexing cancelled'
                : isFailed
                ? 'Indexing stopped due to error'
                : `Stage: ${status}`)}
          </span>
        </span>
        <div className="flex items-center gap-2 shrink-0">
          {speedPerSec !== undefined && speedPerSec !== null && speedPerSec > 0 && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-cc-cyan">
              <Gauge className="w-3 h-3" />
              {speedPerSec.toFixed(1)}/s
            </span>
          )}
          {durationSeconds !== undefined && durationSeconds !== null && (
            <span className="inline-flex items-center gap-1 text-[10px] font-mono text-cc-muted">
              <Clock className="w-3 h-3" />
              {durationSeconds.toFixed(1)}s
            </span>
          )}
          <span className="font-mono font-semibold text-cc-text">{progress}%</span>
          {isRunning && onCancel && (
            <button
              type="button"
              disabled={cancelRequested}
              onClick={onCancel}
              className="px-2 py-0.5 rounded-md text-[10px] font-medium border border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 disabled:opacity-50 transition-colors"
            >
              {cancelRequested ? 'Stopping...' : 'Cancel'}
            </button>
          )}
        </div>
      </div>

      <DataStream
        active={isRunning}
        progress={isFailed || isCancelled ? Math.max(8, progress) : progress}
        tone={isFailed ? 'rose' : isCancelled ? 'violet' : isCompleted ? 'emerald' : 'cyan'}
      />

      {hasTelemetry && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-0.5 tabular-nums">
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Files Discovered</p>
            <p className="text-[11px] font-mono font-semibold text-cc-text">{filesDiscovered ?? 0}</p>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Code Chunks</p>
            <p className="text-[11px] font-mono font-semibold text-cc-text">{chunksGenerated ?? 0}</p>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Images (Sel/Disc)</p>
            <p className="text-[11px] font-mono font-semibold text-cc-text">
              {imagesSelected ?? 0}/{imagesDiscovered ?? 0}
            </p>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Text Embedded</p>
            <p className="text-[11px] font-mono font-semibold text-cc-cyan">{textChunksEmbedded ?? 0}</p>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Images Embedded</p>
            <p className="text-[11px] font-mono font-semibold text-cc-cyan">{imageEmbeddingsCompleted ?? 0}</p>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Total Vectors</p>
            <p className="text-[11px] font-mono font-semibold text-emerald-300">{vectorsStored ?? 0}</p>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Failed Items</p>
            <p
              className={`text-[11px] font-mono font-semibold ${
                failedChunks > 0 ? 'text-rose-400' : 'text-cc-muted'
              }`}
            >
              {failedChunks}
            </p>
          </div>
          <div className="rounded-lg bg-white/[0.03] border border-[var(--cc-glass-border)] px-2 py-1">
            <p className="text-[9px] text-cc-muted truncate">Speed / Time</p>
            <p className="text-[11px] font-mono font-semibold text-cc-text">
              {speedPerSec && speedPerSec > 0 ? `${speedPerSec.toFixed(1)}/s` : '—'} ·{' '}
              {durationSeconds !== undefined && durationSeconds !== null ? `${durationSeconds.toFixed(1)}s` : '—'}
            </p>
          </div>
        </div>
      )}

      {!compact && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
          {PIPELINE_STEPS.map((step, idx) => {
            const done = isCompleted || idx < activeIdx;
            const current = isRunning && idx === activeIdx;
            return (
              <div
                key={step.key}
                className={`rounded-lg px-2 py-1.5 border text-[10px] leading-tight flex items-center gap-1.5 ${
                  done
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                    : current
                    ? 'border-cc-cyan/50 bg-cc-cyan/15 text-cc-cyan font-medium'
                    : isFailed && idx === activeIdx
                    ? 'border-rose-500/45 bg-rose-500/10 text-rose-300'
                    : 'border-[var(--cc-glass-border)] bg-white/[0.02] text-cc-muted'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    done
                      ? 'bg-emerald-400'
                      : current
                      ? 'bg-cc-cyan'
                      : isFailed && idx === activeIdx
                      ? 'bg-rose-400'
                      : 'bg-slate-500/50'
                  }`}
                />
                <span className="truncate">{step.label}</span>
              </div>
            );
          })}
        </div>
      )}

      {errorMessage && (
        <p className="text-[11px] text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg p-2">
          {errorMessage}
        </p>
      )}
    </div>
  );
};
