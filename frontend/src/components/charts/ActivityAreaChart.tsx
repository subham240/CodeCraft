import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { useReducedMotionPref } from '@/components/motion';

interface DataPoint {
  date: string;
  indexed_files: number;
  events: number;
}

export const ActivityAreaChart: React.FC<{ data: DataPoint[] }> = ({ data }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const reducedMotion = useReducedMotionPref();
  const points = data.length > 0 ? data : [{ date: 'Today', indexed_files: 0, events: 0 }];

  const width = 620;
  const height = 210;
  const padX = 36;
  const padTop = 20;
  const padBottom = 32;
  const usableW = width - padX * 2;
  const usableH = height - padTop - padBottom;

  const maxVal = Math.max(
    4,
    ...points.map((p) => Math.max(p.indexed_files, p.events))
  );

  const coords = points.map((pt, idx) => {
    const x =
      points.length === 1
        ? padX + usableW / 2
        : padX + (idx / (points.length - 1)) * usableW;
    const val = pt.indexed_files + pt.events;
    const y = padTop + usableH - Math.min(1, val / maxVal) * usableH;
    return { x, y, ...pt, total: val };
  });

  const linePath = coords
    .map((pt, idx) => {
      if (idx === 0) return `M ${pt.x} ${pt.y}`;
      const prev = coords[idx - 1];
      const midX = (prev.x + pt.x) / 2;
      return `C ${midX} ${prev.y}, ${midX} ${pt.y}, ${pt.x} ${pt.y}`;
    })
    .join(' ');

  const areaPath = `${linePath} L ${coords[coords.length - 1].x} ${height - padBottom} L ${coords[0].x} ${height - padBottom} Z`;

  const activePoint = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="relative w-full">
      {activePoint && (
        <div className="mb-2 flex items-center justify-between text-xs text-cc-text-secondary">
          <span>
            <strong className="text-cc-text">{activePoint.date}</strong>: {activePoint.indexed_files} indexed files,{' '}
            {activePoint.events} events
          </span>
          <span className="text-[11px] text-cc-muted">Last 7 days</span>
        </div>
      )}
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-52 overflow-visible select-none">
        <defs>
          <linearGradient id="cc-chart-stroke" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF9B35" />
            <stop offset="55%" stopColor="#D58D70" />
            <stop offset="100%" stopColor="#B98772" />
          </linearGradient>
          <linearGradient id="cc-chart-fill" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#FF9B35" stopOpacity="0.22" />
            <stop offset="60%" stopColor="#D58D70" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#B98772" stopOpacity="0.02" />
          </linearGradient>
          <filter id="cc-glow">
            <feGaussianBlur stdDeviation="3.5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t, i) => {
          const y = padTop + usableH * t;
          return (
            <line
              key={i}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="rgba(148,163,184,0.14)"
              strokeDasharray="3 4"
            />
          );
        })}

        <motion.path
          d={areaPath}
          fill="url(#cc-chart-fill)"
          initial={reducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.7 }}
        />
        <motion.path
          d={linePath}
          fill="none"
          stroke="url(#cc-chart-stroke)"
          strokeWidth="3"
          filter="url(#cc-glow)"
          pathLength={1}
          strokeDasharray="1"
          initial={{ strokeDashoffset: reducedMotion ? 0 : 1, opacity: reducedMotion ? 1 : 0.3 }}
          animate={{ strokeDashoffset: 0, opacity: 1 }}
          transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
        />

        {coords.map((pt, idx) => (
          <g
            key={pt.date}
            onMouseEnter={() => setHoverIdx(idx)}
            onMouseLeave={() => setHoverIdx(null)}
            className="cursor-pointer"
          >
            <line
              x1={pt.x}
              x2={pt.x}
              y1={padTop}
              y2={height - padBottom}
              stroke={hoverIdx === idx ? 'rgba(255,155,53,0.45)' : 'transparent'}
              strokeDasharray="3 3"
            />
            <motion.circle
              cx={pt.x}
              cy={pt.y}
              r={hoverIdx === idx ? 5.5 : 3.8}
              fill="#111110"
              stroke="#FF9B35"
              strokeWidth="2"
              initial={reducedMotion ? false : { scale: 0 }}
              animate={{ scale: 1 }}
              transition={{ delay: 0.1 + idx * 0.05, duration: 0.25 }}
            />
            <text
              x={pt.x}
              y={height - 10}
              textAnchor="middle"
              fill="var(--cc-text-muted)"
              fontSize="11"
            >
              {pt.date}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
};
