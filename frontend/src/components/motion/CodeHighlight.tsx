import React from 'react';
import { motion } from 'framer-motion';
import { Sparkles } from 'lucide-react';
import { cn } from '@/components/ui/GlassPrimitives';

export const CodeHighlight: React.FC<{
  filePath: string;
  startLine: number;
  endLine?: number | null;
  className?: string;
}> = ({ filePath, startLine, endLine, className }) => (
  <motion.div
    key={`${filePath}:${startLine}:${endLine ?? startLine}`}
    initial={{ opacity: 0, y: -4 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ duration: 0.25 }}
    className={cn(
      'relative overflow-hidden inline-flex items-center gap-1.5 rounded-lg border border-cc-cyan/35 bg-cc-cyan/12 px-2.5 py-0.5 text-[11px] font-mono text-cc-cyan',
      className
    )}
  >
    <Sparkles className="w-3 h-3 shrink-0" />
    <span>
      Cited L{startLine}
      {endLine && endLine !== startLine ? `–${endLine}` : ''}
    </span>
  </motion.div>
);
