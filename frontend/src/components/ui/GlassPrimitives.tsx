import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { AlertTriangle, CheckCircle2, Inbox, Loader2, RefreshCw, X } from 'lucide-react';
import { LiquidGlass } from '@/components/motion/LiquidGlass';
import { MagneticButton } from '@/components/motion/MagneticButton';
import { AnimatedCounter } from '@/components/motion/AnimatedCounter';
import { AnimatedStatus } from '@/components/motion/AnimatedStatus';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export const GlassCard: React.FC<
  React.HTMLAttributes<HTMLDivElement> & { interactive?: boolean; elevateOnHover?: boolean }
> = ({ className, interactive = false, elevateOnHover = false, children, ...props }) => (
  <LiquidGlass
    interactive={interactive}
    elevateOnHover={elevateOnHover}
    className={className}
    {...props}
  >
    {children}
  </LiquidGlass>
);

export const GlassPanel: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...props
}) => (
  <div
    className={cn('cc-glass-panel-secondary rounded-glass-sm p-4', className)}
    {...props}
  >
    {children}
  </div>
);

interface GlassButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}

export const GlassButton: React.FC<GlassButtonProps> = (props) => (
  <MagneticButton {...props} />
);

interface GlassInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  icon?: React.ReactNode;
  rightSlot?: React.ReactNode;
}

export const GlassInput: React.FC<GlassInputProps> = ({
  label,
  error,
  icon,
  rightSlot,
  className,
  ...props
}) => (
  <div className="w-full">
    {label && (
      <label className="block text-xs font-medium text-cc-text-secondary mb-1.5">
        {label}
      </label>
    )}
    <div className="relative flex items-center">
      {icon && <span className="absolute left-3.5 text-cc-muted pointer-events-none">{icon}</span>}
      <input
        className={cn(
          'w-full rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3.5 py-2.5 text-sm text-cc-text placeholder:text-cc-muted focus:outline-none focus:border-cc-cyan/70 focus:ring-2 focus:ring-cc-cyan/20 transition-all',
          icon && 'pl-10',
          rightSlot && 'pr-10',
          error && 'border-cc-error/70 focus:border-cc-error',
          className
        )}
        {...props}
      />
      {rightSlot && <div className="absolute right-2.5 flex items-center">{rightSlot}</div>}
    </div>
    {error && <p className="mt-1 text-xs text-cc-error">{error}</p>}
  </div>
);

export const GlassModal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}> = ({ open, onClose, title, subtitle, children, maxWidth = 'max-w-lg' }) => (
  <AnimatePresence>
    {open && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 6 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          onClick={(e) => e.stopPropagation()}
          className={cn('cc-glass-panel w-full rounded-glass p-6 relative', maxWidth)}
        >
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-lg font-semibold text-cc-text">{title}</h3>
              {subtitle && <p className="text-xs text-cc-text-secondary mt-0.5">{subtitle}</p>}
            </div>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-cc-muted hover:text-cc-text hover:bg-white/10 transition-colors"
              aria-label="Close modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {children}
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

export const StatCard: React.FC<{
  label: string;
  value: number | string;
  sublabel?: string;
  icon: React.ReactNode;
  accent?: 'cyan' | 'violet' | 'teal' | 'blue' | 'orange' | 'terracotta' | 'muted-terracotta';
}> = ({ label, value, sublabel, icon, accent = 'terracotta' }) => {
  const accentMap: Record<string, string> = {
    cyan: 'bg-[var(--cc-bg-elevated)] text-[#FF9B35] border-[var(--cc-glass-border)]',
    orange: 'bg-[var(--cc-bg-elevated)] text-[#FF9B35] border-[var(--cc-glass-border)]',
    blue: 'bg-[var(--cc-bg-elevated)] text-[#D58D70] border-[var(--cc-glass-border)]',
    terracotta: 'bg-[var(--cc-bg-elevated)] text-[#D58D70] border-[var(--cc-glass-border)]',
    'muted-terracotta': 'bg-[var(--cc-bg-elevated)] text-[#B98772] border-[var(--cc-glass-border)]',
    teal: 'bg-[var(--cc-bg-elevated)] text-[#B98772] border-[var(--cc-glass-border)]',
    violet: 'bg-[var(--cc-bg-elevated)] text-[#D58D70] border-[var(--cc-glass-border)]',
  };

  const numeric = typeof value === 'number' ? value : Number(String(value).replace(/,/g, ''));
  const isNumeric = Number.isFinite(numeric) && String(value).trim() !== '';

  return (
    <GlassCard interactive elevateOnHover className="p-4 flex flex-col justify-between gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-cc-text-secondary truncate">{label}</p>
        <div
          className={cn(
            'w-8 h-8 rounded-lg border flex items-center justify-center shrink-0',
            accentMap[accent] || accentMap.terracotta
          )}
        >
          {icon}
        </div>
      </div>
      <div>
        <p className="text-2xl font-display font-bold tracking-tight tabular-nums text-cc-text">
          {isNumeric ? <AnimatedCounter value={numeric} /> : value}
        </p>
        {sublabel && <p className="text-[11px] text-cc-muted mt-1 truncate">{sublabel}</p>}
      </div>
    </GlassCard>
  );
};

export const SeverityBadge: React.FC<{ severity: string }> = ({ severity }) => {
  const s = severity.toLowerCase();
  const styles: Record<string, string> = {
    critical: 'bg-rose-500/20 text-rose-300 border-rose-500/40 shadow-[0_0_12px_rgba(251,113,133,0.2)]',
    high: 'bg-orange-500/20 text-orange-300 border-orange-500/40',
    medium: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    low: 'bg-[#191715] text-[#D58D70] border-[#3D3630]',
  };
  return (
    <span
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wide border',
        styles[s] || styles.low
      )}
    >
      {severity}
    </span>
  );
};

export const StatusIndicator: React.FC<{ status: string; label?: string }> = ({ status, label }) => (
  <AnimatedStatus status={status} label={label} />
);

export const LoadingState: React.FC<{ message?: string }> = ({ message = 'Loading...' }) => (
  <div className="flex flex-col items-center justify-center py-14 text-center">
    <Loader2 className="w-8 h-8 text-cc-cyan animate-spin mb-3" />
    <p className="text-sm text-cc-text-secondary">{message}</p>
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
  icon?: React.ReactNode;
}> = ({ title, description, action, icon }) => (
  <GlassCard className="flex flex-col items-center justify-center py-12 text-center">
    <div className="w-12 h-12 rounded-2xl bg-white/5 border border-[var(--cc-glass-border)] flex items-center justify-center text-cc-cyan mb-3">
      {icon || <Inbox className="w-6 h-6" />}
    </div>
    <h3 className="text-base font-semibold text-cc-text">{title}</h3>
    <p className="text-sm text-cc-text-secondary max-w-md mt-1 mb-4">{description}</p>
    {action}
  </GlassCard>
);

export const ErrorState: React.FC<{
  message: string;
  onRetry?: () => void;
}> = ({ message, onRetry }) => (
  <GlassCard className="border-rose-500/30 bg-rose-500/5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
    <div className="flex items-start gap-3">
      <AlertTriangle className="w-5 h-5 text-cc-error shrink-0 mt-0.5" />
      <div>
        <h4 className="text-sm font-semibold text-cc-text">Something went wrong</h4>
        <p className="text-xs text-cc-text-secondary mt-0.5">{message}</p>
      </div>
    </div>
    {onRetry && (
      <GlassButton variant="secondary" size="sm" onClick={onRetry}>
        <RefreshCw className="w-3.5 h-3.5" />
        Retry
      </GlassButton>
    )}
  </GlassCard>
);

export const VerifiedBadge: React.FC<{ label?: string }> = ({ label = 'Verified' }) => (
  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
    <CheckCircle2 className="w-3 h-3" />
    {label}
  </span>
);
