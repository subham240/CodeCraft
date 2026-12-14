import React from 'react';
import { motion } from 'framer-motion';
import { FileCode2 } from 'lucide-react';
import type { CitationItem } from '@/types';

export const CitationBadge: React.FC<{
  citation: CitationItem;
  onClick: (citation: CitationItem) => void;
}> = ({ citation, onClick }) => (
  <motion.button
    type="button"
    whileHover={{ y: -1, scale: 1.015 }}
    whileTap={{ scale: 0.98 }}
    onClick={() => onClick(citation)}
    className="inline-flex items-center gap-1.5 rounded-lg border border-cc-cyan/30 bg-cc-cyan/10 hover:bg-cc-cyan/20 hover:border-cc-cyan/60 hover:shadow-glow-cyan px-2.5 py-1 text-[11px] font-mono text-cc-cyan transition-all"
    title={`Open ${citation.file_path} (Lines ${citation.start_line}-${citation.end_line})`}
  >
    <FileCode2 className="w-3 h-3 shrink-0" />
    <span>
      {citation.file_path} · Lines {citation.start_line}–{citation.end_line}
    </span>
  </motion.button>
);
