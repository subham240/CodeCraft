import React from 'react';
import { cn } from '@/components/ui/GlassPrimitives';

export const AnimatedStatus: React.FC<{
  status: string;
  label?: string;
  className?: string;
}> = ({ status, label, className }) => {
  const normalized = status.toLowerCase();

  const dotStyles: Record<string, string> = {
    online: 'bg-emerald-400',
    completed: 'bg-emerald-400',
    success: 'bg-emerald-400',
    degraded: 'bg-[#FF9B35]',
    unconfigured: 'bg-[#FF9B35]',
    queued: 'bg-[#D58D70]',
    pending: 'bg-[#77716B]',
    cloning: 'bg-[#D58D70]',
    parsing: 'bg-[#FF9B35]',
    embedding: 'bg-[#FF9B35]',
    indexing: 'bg-[#B98772]',
    offline: 'bg-rose-400',
    cancelled: 'bg-amber-400',
    failed: 'bg-rose-400',
    error: 'bg-rose-400',
  };

  return (
    <span className={cn('inline-flex items-center gap-2 text-xs font-medium text-cc-text', className)}>
      <span
        className={cn(
          'inline-flex rounded-full h-2 w-2 shrink-0',
          dotStyles[normalized] || 'bg-slate-400'
        )}
      />
      {label !== '' && <span>{label ?? status}</span>}
    </span>
  );
};
