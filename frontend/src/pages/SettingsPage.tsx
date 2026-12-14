import React, { useCallback, useEffect, useState } from 'react';
import { Cpu, KeyRound, Save, Server, Settings as SettingsIcon, User } from 'lucide-react';
import { ThemeToggle } from '@/components/layout/ThemeToggle';
import { ApiKeyIntegrationCard } from '@/components/settings/ApiKeyIntegrationCard';
import { ApiUsagePanel } from '@/components/settings/ApiUsagePanel';
import {
  GlassButton,
  GlassCard,
  GlassInput,
  LoadingState,
  StatusIndicator,
} from '@/components/ui/GlassPrimitives';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { authService, extractErrorMessage, settingsService } from '@/services';
import type { ApiUsageSummary, HealthServicesResponse, UserSettingsData } from '@/types';

export const SettingsPage: React.FC = () => {
  const { user, refreshUser } = useAuth();
  const { theme, setTheme } = useTheme();

  const [cfg, setCfg] = useState<UserSettingsData | null>(null);
  const [health, setHealth] = useState<HealthServicesResponse | null>(null);
  const [usage, setUsage] = useState<ApiUsageSummary | null>(null);
  const [fullName, setFullName] = useState(user?.full_name || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [loading, setLoading] = useState(true);
  const [savingCfg, setSavingCfg] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPass, setSavingPass] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = useCallback(async (forceRefresh = false) => {
    try {
      const [s, h, u] = await Promise.all([
        settingsService.getSettings(),
        settingsService.getServicesHealth(forceRefresh),
        settingsService.getUsageSummary(),
      ]);
      const localTheme = localStorage.getItem('codecraft_theme');
      setCfg({ ...s, theme: localTheme === 'light' || localTheme === 'dark' ? localTheme : s.theme });
      setHealth(h);
      setUsage(u);
      if (!localTheme) {
        setTheme(s.theme);
      }
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [setTheme]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setCfg((prev) => (prev ? { ...prev, theme } : prev));
  }, [theme]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfg) return;
    setSavingCfg(true);
    setNotice(null);
    setError(null);
    try {
      const updated = await settingsService.updateSettings({
        theme: cfg.theme,
        auto_indexing: cfg.auto_indexing,
        retrieval_top_k: cfg.retrieval_top_k,
        nvidia_temperature: cfg.nvidia_temperature,
        nvidia_max_tokens: cfg.nvidia_max_tokens,
        nvidia_enable_thinking: cfg.nvidia_enable_thinking,
        max_repo_size_mb: cfg.max_repo_size_mb,
        max_repo_files: cfg.max_repo_files,
      });
      setCfg(updated);
      setTheme(updated.theme);
      const u = await settingsService.getUsageSummary();
      setUsage(u);
      setNotice('AI, indexing, and retrieval settings saved.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingCfg(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setNotice(null);
    setError(null);
    try {
      await authService.updateProfile(fullName);
      await refreshUser();
      setNotice('Profile updated successfully.');
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPass(true);
    setNotice(null);
    setError(null);
    try {
      const res = await authService.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setNotice(res.message);
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setSavingPass(false);
    }
  };

  if (loading || !cfg) return <LoadingState message="Loading CodeCraft settings..." />;

  return (
    <div className="space-y-4 w-full">
      {notice && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* API Usage & Token Limits Presentation */}
      <ApiUsagePanel
        usage={usage}
        servicesHealth={health}
        allowInlineKeyEditor={false}
        onRefreshUsage={() => loadAll(true)}
      />

      {/* Direct API Key Integration + Infrastructure Status */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-6">
          <ApiKeyIntegrationCard
            nvidiaConfigured={cfg.nvidia_configured}
            nvidiaKeyMasked={cfg.nvidia_api_key_masked}
            embeddingConfigured={cfg.embedding_configured}
            embeddingKeyMasked={cfg.embedding_api_key_masked}
            usingSharedEmbeddingKey={cfg.using_shared_embedding_key}
            onUpdated={async (res) => {
              setHealth(res.services);
              await loadAll(true);
              setNotice('NVIDIA API key updated and verified against backend configuration.');
            }}
          />
        </div>

        <GlassCard className="xl:col-span-6 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-cc-text">
              <Server className="w-4 h-4 text-[#FF9B35]" />
              Nemotron 3.5 Super VL 120B &amp; Infrastructure Status
            </div>
            <StatusIndicator
              status={cfg.nvidia_configured ? 'online' : 'unconfigured'}
              label={cfg.nvidia_configured ? 'Backend Key Active' : 'Key Missing'}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-3 space-y-1">
              <p className="text-cc-muted">Chat / Reasoning Model</p>
              <p className="font-mono font-semibold text-[#FF9B35] truncate">{cfg.nvidia_model}</p>
            </div>
            <div className="rounded-xl bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-3 space-y-1">
              <p className="text-cc-muted">Multimodal Embedding Model</p>
              <p className="font-mono font-semibold text-[#D58D70] truncate">
                {cfg.embedding_model} ({cfg.embedding_dimensions}d)
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {(health?.services || []).map((svc) => (
              <div
                key={svc.name}
                className="rounded-xl bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-3"
              >
                <StatusIndicator status={svc.status} label={svc.name} />
                <p className="text-[11px] text-cc-muted mt-1 truncate" title={svc.detail}>
                  {svc.detail}
                </p>
              </div>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* AI Retrieval, Indexing & Appearance Form */}
      <GlassCard className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-cc-text">
            <Cpu className="w-4 h-4 text-[#FF9B35]" />
            RAG Retrieval &amp; Indexing Guardrails
          </div>
          <ThemeToggle />
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <GlassInput
              label="Retrieval Top-K Chunks"
              type="number"
              min={1}
              max={20}
              value={cfg.retrieval_top_k}
              onChange={(e) => setCfg({ ...cfg, retrieval_top_k: Number(e.target.value) })}
            />
            <GlassInput
              label="Model Temperature (0.0 – 1.0)"
              type="number"
              step={0.05}
              min={0}
              max={1}
              value={cfg.nvidia_temperature}
              onChange={(e) => setCfg({ ...cfg, nvidia_temperature: Number(e.target.value) })}
            />
            <GlassInput
              label="Max Output Tokens (Cap 2048)"
              type="number"
              min={128}
              max={2048}
              step={128}
              value={cfg.nvidia_max_tokens}
              onChange={(e) => setCfg({ ...cfg, nvidia_max_tokens: Number(e.target.value) })}
            />
            <GlassInput
              label="Max Repository Size (MB)"
              type="number"
              min={5}
              max={500}
              value={cfg.max_repo_size_mb}
              onChange={(e) => setCfg({ ...cfg, max_repo_size_mb: Number(e.target.value) })}
            />
            <GlassInput
              label="Max Indexed Files"
              type="number"
              min={50}
              max={10000}
              value={cfg.max_repo_files}
              onChange={(e) => setCfg({ ...cfg, max_repo_files: Number(e.target.value) })}
            />
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="inline-flex items-center gap-2 text-xs text-cc-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.auto_indexing}
                  onChange={(e) => setCfg({ ...cfg, auto_indexing: e.target.checked })}
                  className="accent-[#FF9B35]"
                />
                Auto-index on repository connect
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-cc-text cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.nvidia_enable_thinking}
                  onChange={(e) => setCfg({ ...cfg, nvidia_enable_thinking: e.target.checked })}
                  className="accent-[#FF9B35]"
                />
                Enable Nemotron reasoning trace (thinking mode)
              </label>
            </div>
          </div>

          <GlassButton type="submit" loading={savingCfg}>
            <Save className="w-4 h-4" />
            Save Configuration
          </GlassButton>
        </form>
      </GlassCard>

      {/* Account & Password */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <GlassCard className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-cc-text">
            <User className="w-4 h-4 text-[#D58D70]" />
            Account Settings
          </div>
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <GlassInput label="Email" value={user?.email || ''} disabled />
            <GlassInput
              label="Full Name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
            <GlassButton type="submit" size="sm" loading={savingProfile}>
              <Save className="w-3.5 h-3.5" />
              Save Profile
            </GlassButton>
          </form>
        </GlassCard>

        <GlassCard className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-cc-text">
            <KeyRound className="w-4 h-4 text-[#D58D70]" />
            Password Management
          </div>
          <form onSubmit={handleChangePassword} className="space-y-3">
            <GlassInput
              label="Current Password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <GlassInput
              label="New Password"
              type="password"
              placeholder="Minimum 8 characters"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
            />
            <GlassButton type="submit" size="sm" loading={savingPass}>
              Update Password
            </GlassButton>
          </form>
        </GlassCard>
      </div>

      <GlassCard className="flex items-center justify-between text-xs text-cc-text-secondary">
        <div className="flex items-center gap-2">
          <SettingsIcon className="w-4 h-4 text-[#FF9B35]" />
          <span>CodeCraft Platform v{cfg.app_version}</span>
        </div>
        <span className="font-mono text-cc-muted">D:\CodeCraft</span>
      </GlassCard>
    </div>
  );
};
