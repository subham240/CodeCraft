import React from 'react';
import { cn } from '@/components/ui/GlassPrimitives';

export const DataStream: React.FC<{
  active?: boolean;
  progress?: number;
  tone?: 'cyan' | 'violet' | 'emerald' | 'rose';
  className?: string;
}> = ({ active = true, progress, tone = 'cyan', className }) => {
  const fillGradients = {
    cyan: 'from-[#FF9B35] to-[#D58D70]',
    violet: 'from-[#D58D70] to-[#B98772]',
    emerald: 'from-[#10B981] to-[#34D399]',
    rose: 'from-[#FB7185] to-[#F43F5E]',
  };

  return (
    <div
      className={cn(
        'relative h-1.5 w-full rounded-full bg-white/10 overflow-hidden',
        className
      )}
    >
      {typeof progress === 'number' ? (
        <div
          className={cn(
            'h-full rounded-full bg-gradient-to-r transition-all duration-300',
            fillGradients[tone]
          )}
          style={{ width: `${Math.max(4, Math.min(100, progress))}%` }}
        />
      ) : null}
      {active && (
        <span
          className="cc-data-stream-bar absolute top-0 left-0 h-full w-1/3 rounded-full pointer-events-none"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgba(255,255,255,0.65), transparent)',
          }}
        />
      )}
    </div>
  );
};
