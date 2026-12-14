import React from 'react';
import { motion } from 'framer-motion';
import { useReducedMotionPref } from './useReducedMotionPref';

export const PageTransition: React.FC<{
  routeKey: string;
  children: React.ReactNode;
}> = ({ routeKey, children }) => {
  const reducedMotion = useReducedMotionPref();

  if (reducedMotion) {
    return (
      <div key={routeKey} className="w-full flex-1 flex flex-col min-h-0">
        {children}
      </div>
    );
  }

  return (
    <motion.div
      key={routeKey}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className="w-full flex-1 flex flex-col min-h-0"
    >
      {children}
    </motion.div>
  );
};
