import React from 'react';
import { motion } from 'framer-motion';
import { useReducedMotionPref } from './useReducedMotionPref';

interface HolographicLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
}

export const HolographicLogo: React.FC<HolographicLogoProps> = ({
  size = 'md',
  showText = true,
}) => {
  const reducedMotion = useReducedMotionPref();
  const iconSizes = {
    sm: 'w-8 h-8',
    md: 'w-9 h-9',
    lg: 'w-14 h-14',
  };
  const textSizes = {
    sm: 'text-base',
    md: 'text-lg',
    lg: 'text-2xl',
  };

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className="inline-flex items-center gap-2.5 select-none group"
    >
      <div
        className={`${iconSizes[size]} relative flex items-center justify-center shrink-0 rounded-lg overflow-hidden border border-[var(--cc-glass-border)] bg-[#111110]`}
      >
        <svg viewBox="0 0 64 64" fill="none" className="w-full h-full">
          <defs>
            <linearGradient id="cc-holo-logo-grad" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FF9B35" />
              <stop offset="100%" stopColor="#D58D70" />
            </linearGradient>
          </defs>
          <polygon
            points="32,5 55,18 55,46 32,59 9,46 9,18"
            fill="#111110"
            stroke="url(#cc-holo-logo-grad)"
            strokeWidth="3.5"
          />
          <path
            d="M25 23L16 32L25 41"
            stroke="#FF9B35"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M39 23L48 32L39 41"
            stroke="#D58D70"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M35 21L29 43" stroke="#F5F3F0" strokeWidth="3" strokeLinecap="round" />
        </svg>
      </div>

      {showText && (
        <span className={`${textSizes[size]} font-display font-bold tracking-tight text-cc-text`}>
          CODE<span className="text-cc-orange">CRAFT</span>
        </span>
      )}
    </motion.div>
  );
};
