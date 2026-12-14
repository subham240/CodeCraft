import React from 'react';
import { motion } from 'framer-motion';
import { useReducedMotionPref } from './useReducedMotionPref';

interface NeuralNetworkProps {
  active?: boolean;
  label?: string;
  compact?: boolean;
}

const NODES = [
  { id: 'n1', x: 18, y: 22 },
  { id: 'n2', x: 18, y: 58 },
  { id: 'n3', x: 74, y: 16 },
  { id: 'n4', x: 74, y: 40 },
  { id: 'n5', x: 74, y: 64 },
  { id: 'n6', x: 136, y: 26 },
  { id: 'n7', x: 136, y: 54 },
  { id: 'n8', x: 192, y: 40 },
];

const EDGES: Array<[number, number]> = [
  [0, 2],
  [0, 3],
  [1, 3],
  [1, 4],
  [2, 5],
  [3, 5],
  [3, 6],
  [4, 6],
  [5, 7],
  [6, 7],
];

export const NeuralNetwork: React.FC<NeuralNetworkProps> = ({
  active = false,
  label,
  compact = false,
}) => {
  const reducedMotion = useReducedMotionPref();
  const h = compact ? 52 : 76;

  return (
    <div className="inline-flex items-center gap-2.5">
      <svg
        viewBox="0 0 210 80"
        style={{ height: h }}
        className="w-auto overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="cc-nn-grad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FF9B35" />
            <stop offset="50%" stopColor="#D58D70" />
            <stop offset="100%" stopColor="#B98772" />
          </linearGradient>
        </defs>

        {EDGES.map(([aIdx, bIdx], idx) => {
          const a = NODES[aIdx];
          const b = NODES[bIdx];
          return (
            <g key={`${a.id}-${b.id}`}>
              <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke="url(#cc-nn-grad)"
                strokeWidth={active ? 1.5 : 1}
                strokeOpacity={active ? 0.65 : 0.25}
              />
              {active && !reducedMotion && (
                <motion.circle
                  r={2.2}
                  fill="#FF9B35"
                  initial={{ cx: a.x, cy: a.y, opacity: 0 }}
                  animate={{
                    cx: [a.x, b.x],
                    cy: [a.y, b.y],
                    opacity: [0, 1, 0],
                  }}
                  transition={{
                    duration: 1.15,
                    repeat: Infinity,
                    delay: (idx % 4) * 0.24,
                    ease: 'linear',
                  }}
                />
              )}
            </g>
          );
        })}

        {NODES.map((n, idx) => (
          <motion.circle
            key={n.id}
            cx={n.x}
            cy={n.y}
            r={active ? 4.2 : 3.4}
            fill={idx === NODES.length - 1 ? '#D58D70' : '#FF9B35'}
            fillOpacity={active ? 0.95 : 0.6}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
            animate={
              active && !reducedMotion
                ? { scale: [0.92, 1.25, 0.92], opacity: [0.72, 1, 0.72] }
                : { scale: 1, opacity: 1 }
            }
            transition={{
              duration: 1.5,
              repeat: active && !reducedMotion ? Infinity : 0,
              delay: idx * 0.14,
            }}
          />
        ))}
      </svg>
      {label && (
        <span className="text-[11px] font-medium text-cc-text-secondary">{label}</span>
      )}
    </div>
  );
};
