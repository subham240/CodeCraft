import React, { useRef } from 'react';
import { cn } from '@/components/ui/GlassPrimitives';
import { useReducedMotionPref } from './useReducedMotionPref';

export interface LiquidGlassProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
  elevateOnHover?: boolean;
}

export const LiquidGlass: React.FC<LiquidGlassProps> = ({
  interactive = false,
  elevateOnHover = false,
  className,
  children,
  onMouseMove,
  ...props
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const reducedMotion = useReducedMotionPref();

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    onMouseMove?.(e);
    if (reducedMotion || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      if (!ref.current) return;
      ref.current.style.setProperty('--mx', `${x}px`);
      ref.current.style.setProperty('--my', `${y}px`);
    });
  };

  return (
    <div
      ref={ref}
      onMouseMove={handleMouseMove}
      className={cn(
        'cc-glass-panel cc-liquid-glass rounded-glass p-5',
        (interactive || elevateOnHover) && 'hover:-translate-y-0.5',
        interactive && 'cursor-pointer cc-glass-hover',
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
};

export const MagneticCard = LiquidGlass;
