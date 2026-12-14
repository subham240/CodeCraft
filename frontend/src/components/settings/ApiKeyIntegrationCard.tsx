import React, { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, ShieldCheck, X } from 'lucide-react';
import { GlassButton, GlassCard, GlassInput, StatusIndicator } from '@/components/ui/GlassPrimitives';
import { extractErrorMessage, settingsService } from '@/services';
import type { ApiKeyUpdateResult } from '@/types';

interface ApiKeyIntegrationCardProps {
  nvidiaConfigured: boolean;
  nvidiaKeyMasked?: string | null;
  embeddingConfigured: boolean;
  embeddingKeyMasked?: string | null;
  usingSharedEmbeddingKey?: boolean;
  onUpdated?: (result: ApiKeyUpdateResult) => void | Promise<void>;
  onCancel?: () => void;
  compact?: boolean;
}

export const ApiKeyIntegrationCard: React.FC<ApiKeyIntegrationCardProps> = ({
  nvidiaConfigured,
  nvidiaKeyMasked,
  embeddingConfigured,
  embeddingKeyMasked,
  usingSharedEmbeddingKey = true,
  onUpdated,
  onCancel,
  compact = false,
}) => {
  const [chatKey, setChatKey] = useState('');
  const [embeddingKey, setEmbeddingKey] = useState('');
  const [showChatKey, setShowChatKey] = useState(false);
  const [showEmbeddingKey, setShowEmbeddingKey] = useState(false);
  const [useSameKey, setUseSameKey] = useState(true);
  const [verifyKey, setVerifyKey] = useState(true);
  const [resetSession, setResetSession] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const trimmedChat = chatKey.trim();
    const trimmedEmb = embeddingKey.trim();

    if (!trimmedChat && (useSameKey || !trimmedEmb)) {
      setError('Enter an NVIDIA API key (e.g. nvapi-...) before connecting.');
      return;
    }

    setSaving(true);
    try {
      const result = await settingsService.updateApiKey({
        nvidia_api_key: trimmedChat || undefined,
        nvidia_embedding_api_key: useSameKey ? undefined : trimmedEmb || undefined,
        use_same_key_for_embeddings: useSameKey,
        verify_key: verifyKey,
        reset_session_usage: resetSession,
      });

      setChatKey('');
      setEmbeddingKey('');
      setShowChatKey(false);
      setShowEmbeddingKey(false);
      setSuccessMsg(
        result.verified
          ? `Connected & verified (${result.verification_detail}).`
          : 'Saved to backend/.env and activated live.'
      );
      await onUpdated?.(result);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to integrate NVIDIA API key.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <GlassCard className={compact ? 'space-y-3 border-[#FF9B35]/35' : 'space-y-4 border-[#FF9B35]/30'}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-cc-text">
            <KeyRound className="w-4 h-4 text-[#FF9B35]" />
            <span>Direct NVIDIA API Key Integration</span>
          </div>
          <p className="text-xs text-cc-text-secondary">
            Write a new key directly into the backend runtime without restarting the server. Keys are write-only and never exposed back to the browser.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <StatusIndicator
            status={nvidiaConfigured ? 'online' : 'unconfigured'}
            label={nvidiaConfigured ? `Active ${nvidiaKeyMasked || ''}`.trim() : 'Not configured'}
          />
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="p-1.5 rounded-lg border border-[var(--cc-glass-border)] text-cc-muted hover:text-cc-text transition-colors"
              aria-label="Close API key panel"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Current Masked Key Status */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
        <div className="rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg-secondary)] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-cc-text-secondary">Chat LLM Key</span>
          <span className="font-mono text-cc-text">
            {nvidiaConfigured ? nvidiaKeyMasked || 'Configured' : 'Missing'}
          </span>
        </div>
        <div className="rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg-secondary)] px-3 py-2 flex items-center justify-between gap-2">
          <span className="text-cc-text-secondary">Embedding Key</span>
          <span className="font-mono text-cc-text">
            {embeddingConfigured
              ? `${embeddingKeyMasked || 'Configured'}${usingSharedEmbeddingKey ? ' (Shared)' : ''}`
              : 'Missing'}
          </span>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="relative">
          <GlassInput
            label="New NVIDIA API Key (nvapi-...)"
            type={showChatKey ? 'text' : 'password'}
            placeholder={nvidiaConfigured ? `Replace ${nvidiaKeyMasked || 'current key'}...` : 'nvapi-...'}
            value={chatKey}
            onChange={(e) => setChatKey(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="pr-10 font-mono text-xs"
          />
          <button
            type="button"
            onClick={() => setShowChatKey((v) => !v)}
            className="absolute right-2.5 bottom-2.5 text-cc-muted hover:text-cc-text p-1"
            aria-label={showChatKey ? 'Hide API key' : 'Reveal API key while typing'}
          >
            {showChatKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        {!useSameKey && (
          <div className="relative">
            <GlassInput
              label="Separate NVIDIA Embedding API Key (Optional)"
              type={showEmbeddingKey ? 'text' : 'password'}
              placeholder="nvapi-... for nemotron-3.5-embed-8b"
              value={embeddingKey}
              onChange={(e) => setEmbeddingKey(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              className="pr-10 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => setShowEmbeddingKey((v) => !v)}
              className="absolute right-2.5 bottom-2.5 text-cc-muted hover:text-cc-text p-1"
              aria-label={showEmbeddingKey ? 'Hide embedding API key' : 'Reveal embedding API key while typing'}
            >
              {showEmbeddingKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-cc-text-secondary">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={useSameKey}
              onChange={(e) => setUseSameKey(e.target.checked)}
              className="accent-[#FF9B35]"
            />
            Use same key for Chat &amp; Embeddings
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={verifyKey}
              onChange={(e) => setVerifyKey(e.target.checked)}
              className="accent-[#FF9B35]"
            />
            Verify against NVIDIA endpoint before saving
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={resetSession}
              onChange={(e) => setResetSession(e.target.checked)}
              className="accent-[#FF9B35]"
            />
            Reset session token counter
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-cc-muted flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            Stored strictly server-side in <code className="font-mono text-[#FF9B35]">backend/.env</code>
          </span>
          <GlassButton type="submit" size="sm" loading={saving}>
            <KeyRound className="w-3.5 h-3.5" />
            Connect &amp; Apply Key
          </GlassButton>
        </div>
      </form>
    </GlassCard>
  );
};
