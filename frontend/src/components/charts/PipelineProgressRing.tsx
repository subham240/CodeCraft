import React from 'react';
import { motion } from 'framer-motion';
import { AnimatedCounter, useReducedMotionPref } from '@/components/motion';

const STAGE_META = [
  { key: 'completed', label: 'Completed', color: '#34D399' },
  { key: 'parsing', label: 'Parsing', color: '#D58D70' },
  { key: 'embedding', label: 'Embedding', color: '#FF9B35' },
  { key: 'indexing', label: 'Indexing', color: '#B98772' },
  { key: 'cloning', label: 'Cloning', color: '#E09F67' },
  { key: 'queued', label: 'Queued', color: '#A6A19B' },
  { key: 'pending', label: 'Pending', color: '#77716B' },
  { key: 'cancelled', label: 'Cancelled', color: '#FBBF24' },
  { key: 'failed', label: 'Failed', color: '#FB7185' },
];

export const PipelineProgressRing: React.FC<{ stages: Record<string, number> }> = ({ stages }) => {
  const reducedMotion = useReducedMotionPref();
  const total = Object.values(stages).reduce((acc, n) => acc + n, 0);
  const completed = stages.completed || 0;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  return (
    <div className="flex flex-col sm:flex-row items-center gap-5">
      <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
        <svg viewBox="0 0 110 110" className="w-full h-full -rotate-90">
          <defs>
            <linearGradient id="cc-ring-grad" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FF9B35" />
              <stop offset="55%" stopColor="#D58D70" />
              <stop offset="100%" stopColor="#B98772" />
            </linearGradient>
          </defs>
          <circle
            cx="55"
            cy="55"
            r={radius}
            fill="none"
            stroke="rgba(148,163,184,0.16)"
            strokeWidth="10"
          />
          <motion.circle
            cx="55"
            cy="55"
            r={radius}
            fill="none"
            stroke="url(#cc-ring-grad)"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={reducedMotion ? false : { strokeDashoffset: circumference }}
            animate={{ strokeDashoffset: offset }}
            transition={{ duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-xl font-bold text-cc-text">
            <AnimatedCounter value={pct} formatLocale={false} />%
          </span>
          <span className="text-[10px] text-cc-muted">Indexed</span>
        </div>
      </div>

      <div className="flex-1 w-full space-y-2">
        {STAGE_META.map((item) => {
          const count = stages[item.key] || 0;
          const barWidth = total > 0 ? Math.round((count / total) * 100) : 0;
          return (
            <div key={item.key} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-cc-text-secondary">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
                  {item.label}
                </span>
                <span className="font-mono font-semibold text-cc-text">{count}</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <motion.div
                  className="h-full rounded-full"
                  initial={reducedMotion ? false : { width: 0 }}
                  animate={{ width: `${barWidth}%` }}
                  transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  style={{ backgroundColor: item.color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
