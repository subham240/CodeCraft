import React, { useEffect, useRef, useState } from 'react';
import { animate } from 'framer-motion';
import { useReducedMotionPref } from './useReducedMotionPref';

export const AnimatedCounter: React.FC<{
  value: number;
  formatLocale?: boolean;
  className?: string;
}> = ({ value, formatLocale = true, className }) => {
  const reducedMotion = useReducedMotionPref();
  const prevRef = useRef<number>(value);
  const [display, setDisplay] = useState<number>(value);

  useEffect(() => {
    if (reducedMotion) {
      setDisplay(value);
      prevRef.current = value;
      return;
    }

    const from = prevRef.current;
    if (from === value) {
      setDisplay(value);
      return;
    }

    const controls = animate(from, value, {
      duration: 0.75,
      ease: [0.22, 1, 0.36, 1],
      onUpdate: (latest) => setDisplay(Math.round(latest)),
      onComplete: () => {
        prevRef.current = value;
        setDisplay(value);
      },
    });

    return () => controls.stop();
  }, [value, reducedMotion]);

  return (
    <span className={className}>
      {formatLocale ? display.toLocaleString() : display}
    </span>
  );
};
