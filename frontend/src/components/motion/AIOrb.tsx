import React, { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { AlertTriangle, Check } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useReducedMotionPref } from './useReducedMotionPref';

export type AIOrbState = 'idle' | 'thinking' | 'generating' | 'completed' | 'error';

interface AIOrbProps {
  state: AIOrbState;
  tokenPulse?: number;
  size?: 'sm' | 'md' | 'lg';
}

export const AIOrb: React.FC<AIOrbProps> = ({
  state,
  tokenPulse = 0,
  size = 'md',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<AIOrbState>(state);
  const pulseRef = useRef<number>(0);
  const { theme } = useTheme();
  const reducedMotion = useReducedMotionPref();

  stateRef.current = state;

  useEffect(() => {
    if (tokenPulse > 0) {
      pulseRef.current = 1.0;
    }
  }, [tokenPulse]);

  const dimensions = {
    sm: 38,
    md: 52,
    lg: 84,
  }[size];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || reducedMotion) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = dimensions * dpr;
    canvas.height = dimensions * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = dimensions / 2;
    const cy = dimensions / 2;
    const rMax = dimensions * 0.44;
    let rafId = 0;
    let angle = 0;

    const nodes = Array.from({ length: 10 }, (_, idx) => ({
      orbit: (idx % 3) * 0.25 + 0.35,
      phase: (idx / 10) * Math.PI * 2,
      speed: (idx % 2 === 0 ? 1 : -1) * (0.015 + (idx % 4) * 0.005),
      size: idx % 3 === 0 ? 2.1 : 1.4,
    }));

    const draw = () => {
      if (document.hidden) {
        rafId = requestAnimationFrame(draw);
        return;
      }

      const curState = stateRef.current;
      const isDark = theme === 'dark';
      pulseRef.current = Math.max(0, pulseRef.current * 0.91);

      const speedMult =
        curState === 'thinking' ? 2.3 : curState === 'generating' ? 3.0 + pulseRef.current * 1.4 : 0.75;
      angle += 0.018 * speedMult;

      ctx.clearRect(0, 0, dimensions, dimensions);

      // Core radial aura
      const coreColor =
        curState === 'error'
          ? '251, 113, 133'
          : curState === 'completed'
          ? '52, 211, 153'
          : curState === 'thinking'
          ? '255, 155, 53'
          : isDark
          ? '213, 141, 112'
          : '224, 109, 20';

      const aura = ctx.createRadialGradient(cx, cy, 2, cx, cy, rMax);
      aura.addColorStop(0, `rgba(${coreColor}, ${0.5 + pulseRef.current * 0.3})`);
      aura.addColorStop(0.55, `rgba(${curState === 'error' ? coreColor : '185, 135, 114'}, 0.24)`);
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx, cy, rMax, 0, Math.PI * 2);
      ctx.fill();

      // Rotating orbital filaments
      const points: Array<{ x: number; y: number; s: number }> = [];
      for (const n of nodes) {
        const theta = n.phase + angle * (n.speed / 0.02);
        const rad = rMax * n.orbit * (1 + Math.sin(angle * 2 + n.phase) * 0.14);
        const x = cx + Math.cos(theta) * rad;
        const y = cy + Math.sin(theta * 0.9) * rad;
        points.push({ x, y, s: n.size });
      }

      // Neural lines inside orb
      const lineAlpha = curState === 'thinking' || curState === 'generating' ? 0.52 : 0.24;
      ctx.lineWidth = 0.85;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        const q = points[(i + 3) % points.length];
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.strokeStyle = `rgba(${coreColor}, ${lineAlpha})`;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.s * (dimensions / 52), 0, Math.PI * 2);
        ctx.fillStyle = `rgba(245, 243, 240, ${curState === 'idle' ? 0.72 : 0.95})`;
        ctx.fill();
      }

      // Outer luminous ring wave when generating or thinking
      if (curState === 'thinking' || curState === 'generating') {
        ctx.beginPath();
        ctx.arc(cx, cy, rMax * (0.86 + pulseRef.current * 0.08), angle, angle + Math.PI * 1.2);
        ctx.strokeStyle = `rgba(${curState === 'generating' ? '255, 155, 53' : '213, 141, 112'}, 0.85)`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [dimensions, theme, reducedMotion]);

  const borderTone =
    state === 'error'
      ? 'border-rose-400/60 shadow-[0_0_16px_rgba(251,113,133,0.35)]'
      : state === 'completed'
      ? 'border-emerald-400/60 shadow-[0_0_16px_rgba(52,211,153,0.3)]'
      : state === 'generating'
      ? 'border-cc-cyan/70 shadow-glow-cyan'
      : state === 'thinking'
      ? 'border-cc-teal/70 shadow-glow-blue'
      : 'border-cc-cyan/35 shadow-glow-cyan';

  return (
    <motion.div
      animate={
        reducedMotion
          ? undefined
          : state === 'thinking'
          ? { scale: [1, 1.06, 1] }
          : state === 'generating'
          ? { scale: 1 + (tokenPulse % 2 === 0 ? 0.02 : 0.05) }
          : { y: [0, -2, 0] }
      }
      transition={{
        duration: state === 'thinking' ? 1.4 : state === 'generating' ? 0.18 : 4.2,
        repeat: state === 'generating' ? 0 : Infinity,
        ease: 'easeInOut',
      }}
      style={{ width: dimensions, height: dimensions }}
      className={`relative rounded-full border bg-[#111110] flex items-center justify-center shrink-0 ${borderTone}`}
      aria-label={`CodeCraft AI Mentor status: ${state}`}
    >
      {!reducedMotion ? (
        <canvas
          ref={canvasRef}
          style={{ width: dimensions, height: dimensions }}
          className="rounded-full pointer-events-none"
        />
      ) : (
        <div className="w-3/5 h-3/5 rounded-full bg-gradient-to-br from-[#FF9B35]/50 to-[#D58D70]/50" />
      )}

      {state === 'error' && (
        <AlertTriangle className="w-4 h-4 text-rose-300 absolute" />
      )}
      {state === 'completed' && (
        <Check className="w-4 h-4 text-emerald-300 absolute" />
      )}
    </motion.div>
  );
};
