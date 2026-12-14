import React, { useState } from 'react';
import { AlertTriangle, KeyRound, RotateCcw } from 'lucide-react';
import { GlassButton, GlassCard, StatusIndicator } from '@/components/ui/GlassPrimitives';
import { ApiKeyIntegrationCard } from './ApiKeyIntegrationCard';
import { extractErrorMessage, settingsService } from '@/services';
import type { ApiKeyUpdateResult, ApiUsageSummary, HealthServicesResponse } from '@/types';

interface ApiUsagePanelProps {
  usage: ApiUsageSummary | null;
  servicesHealth?: HealthServicesResponse | null;
  onRefreshUsage: () => void | Promise<void>;
  onKeyUpdated?: (result: ApiKeyUpdateResult) => void | Promise<void>;
  allowInlineKeyEditor?: boolean;
}

export const ApiUsagePanel: React.FC<ApiUsagePanelProps> = ({
  usage,
  servicesHealth,
  onRefreshUsage,
  onKeyUpdated,
  allowInlineKeyEditor = true,
}) => {
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (!usage) {
    return null;
  }

  const nvidiaSvc = servicesHealth?.services.find((s) => s.name === 'NVIDIA API');
  const embSvc = servicesHealth?.services.find((s) => s.name === 'Embedding Service');
  const pct = Math.min(100, Math.max(0, usage.session_llm.usage_percent || 0));
  const barColor =
    pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-400' : 'bg-[#FF9B35]';

  const handleResetSession = async () => {
    setResetting(true);
    setActionError(null);
    try {
      await settingsService.resetSessionUsage();
      await onRefreshUsage();
    } catch (err) {
      setActionError(extractErrorMessage(err, 'Unable to reset session token counter.'));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-3">
      <GlassCard className="space-y-4">
        {/* Clean Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-base font-display font-semibold text-cc-text">
              API Usage &amp; Token Limits
            </h3>
            {nvidiaSvc && <StatusIndicator status={nvidiaSvc.status} label="Chat API" />}
            {embSvc && <StatusIndicator status={embSvc.status} label="Embeddings" />}
            <span className="text-xs font-mono px-2.5 py-0.5 rounded-md border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg-secondary)] text-cc-text-secondary">
              {usage.nvidia_api_key_masked || 'Key missing'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {usage.session_llm.total_tokens > 0 && (
              <GlassButton
                variant="secondary"
                size="sm"
                onClick={handleResetSession}
                loading={resetting}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Session
              </GlassButton>
            )}
            {allowInlineKeyEditor && (
              <GlassButton
                variant={showKeyForm ? 'secondary' : 'primary'}
                size="sm"
                onClick={() => setShowKeyForm((v) => !v)}
              >
                <KeyRound className="w-3.5 h-3.5" />
                {showKeyForm
                  ? 'Close'
                  : usage.nvidia_configured
                  ? 'Add / Update API Key'
                  : 'Add API Key'}
              </GlassButton>
            )}
          </div>
        </div>

        {(actionError || usage.last_error) && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span className="truncate">{actionError || usage.last_error}</span>
            </div>
            {allowInlineKeyEditor && !showKeyForm && (
              <button
                type="button"
                onClick={() => setShowKeyForm(true)}
                className="text-xs font-semibold text-[#FF9B35] hover:underline shrink-0"
              >
                Update Key
              </button>
            )}
          </div>
        )}

        {/* Session Limit Meter */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-cc-text-secondary">Session Token Budget</span>
            <span className="font-mono font-semibold text-cc-text">
              {usage.session_llm.total_tokens.toLocaleString()} /{' '}
              {usage.limits.session_token_budget.toLocaleString()}
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-[var(--cc-bg-elevated)] border border-[var(--cc-glass-border)] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${barColor}`}
              style={{ width: `${Math.max(pct, usage.session_llm.total_tokens > 0 ? 2 : 0)}%` }}
            />
          </div>
        </div>

        {/* Clean 3-Column Summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg-secondary)] px-4 py-3 space-y-1">
            <p className="text-xs text-cc-text-secondary">Chat AI Tokens Used</p>
            <p className="text-xl font-display font-bold font-mono text-cc-text">
              {usage.persistent_llm.total_tokens.toLocaleString()}
            </p>
            <p className="text-xs text-cc-muted">
              {usage.persistent_llm.requests.toLocaleString()} requests · {usage.chat_model}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg-secondary)] px-4 py-3 space-y-1">
            <p className="text-xs text-cc-text-secondary">Embedding Tokens Used</p>
            <p className="text-xl font-display font-bold font-mono text-cc-text">
              {usage.embeddings.total_tokens.toLocaleString()}
            </p>
            <p className="text-xs text-cc-muted">
              {usage.embeddings.total_requests.toLocaleString()} requests · {usage.embedding_model}
            </p>
          </div>

          <div className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg-secondary)] px-4 py-3 space-y-1">
            <p className="text-xs text-cc-text-secondary">Per-Request Limits</p>
            <p className="text-xl font-display font-bold font-mono text-cc-text">
              {usage.limits.max_prompt_tokens.toLocaleString()} /{' '}
              {usage.limits.user_max_output_tokens.toLocaleString()}
            </p>
            <p className="text-xs text-cc-muted">
              Max prompt · Max output (cap {usage.limits.max_output_tokens_cap.toLocaleString()})
            </p>
          </div>
        </div>
      </GlassCard>

      {allowInlineKeyEditor && showKeyForm && (
        <ApiKeyIntegrationCard
          compact
          nvidiaConfigured={usage.nvidia_configured}
          nvidiaKeyMasked={usage.nvidia_api_key_masked}
          embeddingConfigured={usage.embedding_configured}
          embeddingKeyMasked={usage.embedding_api_key_masked}
          usingSharedEmbeddingKey={usage.using_shared_embedding_key}
          onCancel={() => setShowKeyForm(false)}
          onUpdated={async (res) => {
            await onKeyUpdated?.(res);
            await onRefreshUsage();
          }}
        />
      )}
    </div>
  );
};
