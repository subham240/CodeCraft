import React, { useRef } from 'react';
import { motion, useMotionValue, useSpring } from 'framer-motion';
import { Loader2 } from 'lucide-react';
import { cn } from '@/components/ui/GlassPrimitives';
import { useReducedMotionPref } from './useReducedMotionPref';

export interface MagneticButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  magneticStrength?: number;
}

export const MagneticButton: React.FC<MagneticButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  magneticStrength = 4,
  className,
  children,
  disabled,
  onMouseMove,
  onMouseLeave,
  ...props
}) => {
  const ref = useRef<HTMLButtonElement | null>(null);
  const reducedMotion = useReducedMotionPref();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, { stiffness: 320, damping: 24, mass: 0.4 });
  const springY = useSpring(y, { stiffness: 320, damping: 24, mass: 0.4 });

  const variants = {
    primary:
      'bg-[#FF9B35] hover:bg-[#FFA94D] text-[#080807] font-semibold border border-[#FF9B35]',
    secondary:
      'bg-[var(--cc-bg-elevated)] text-cc-text hover:bg-[var(--cc-glass-bg-hover)] border border-[var(--cc-glass-border)] hover:border-[#D58D70]/60',
    ghost:
      'bg-transparent text-cc-text-secondary hover:text-cc-text hover:bg-[var(--cc-glass-bg-hover)] border border-transparent',
    danger:
      'bg-rose-500/15 text-rose-300 border border-rose-500/35 hover:bg-rose-500/25',
  };

  const sizes = {
    sm: 'px-3 py-1.5 text-xs rounded-lg',
    md: 'px-4 py-2 text-sm rounded-xl',
    lg: 'px-5 py-2.5 text-sm rounded-xl',
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    onMouseMove?.(e);
    if (reducedMotion || disabled || loading || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2 || 1);
    const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2 || 1);
    x.set(Math.max(-1, Math.min(1, relX)) * magneticStrength);
    y.set(Math.max(-1, Math.min(1, relY)) * magneticStrength);
  };

  const handleMouseLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    onMouseLeave?.(e);
    x.set(0);
    y.set(0);
  };

  return (
    <motion.button
      ref={ref}
      style={reducedMotion ? undefined : { x: springX, y: springY }}
      whileTap={reducedMotion || disabled || loading ? undefined : { scale: 0.97 }}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      disabled={disabled || loading}
      className={cn(
        'relative overflow-hidden inline-flex items-center justify-center gap-2 font-medium transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed',
        variants[variant],
        sizes[size],
        className
      )}
      {...(props as Record<string, unknown>)}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </motion.button>
  );
};
