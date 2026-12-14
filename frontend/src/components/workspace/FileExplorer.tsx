import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, ChevronRight, FileCode2, Folder, FolderOpen, Search } from 'lucide-react';
import { cn } from '@/components/ui/GlassPrimitives';
import type { TreeNode } from '@/types';

interface FileExplorerProps {
  tree: TreeNode[];
  selectedPath: string | null;
  onSelectFile: (path: string) => void;
}

function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  if (!query.trim()) return nodes;
  const q = query.toLowerCase();
  const out: TreeNode[] = [];
  for (const node of nodes) {
    if (node.type === 'file') {
      if (node.path.toLowerCase().includes(q) || node.name.toLowerCase().includes(q)) {
        out.push(node);
      }
    } else {
      const children = filterTree(node.children || [], query);
      if (children.length > 0) {
        out.push({ ...node, children });
      }
    }
  }
  return out;
}

const TreeBranch: React.FC<{
  node: TreeNode;
  depth: number;
  selectedPath: string | null;
  forceExpand: boolean;
  onSelectFile: (path: string) => void;
}> = ({ node, depth, selectedPath, forceExpand, onSelectFile }) => {
  const [expanded, setExpanded] = useState(depth < 1);
  const isOpen = forceExpand || expanded;
  const isSelected = node.type === 'file' && node.path === selectedPath;

  if (node.type === 'directory') {
    return (
      <div>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          style={{ paddingLeft: `${depth * 12 + 8}px` }}
          className="w-full flex items-center gap-1.5 py-1.5 pr-2 rounded-lg text-xs text-cc-text-secondary hover:text-cc-text hover:bg-white/5 transition-colors text-left"
        >
          {isOpen ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0 text-cc-muted transition-transform" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 shrink-0 text-cc-muted transition-transform" />
          )}
          {isOpen ? (
            <FolderOpen className="w-3.5 h-3.5 shrink-0 text-cc-cyan" />
          ) : (
            <Folder className="w-3.5 h-3.5 shrink-0 text-cc-blue" />
          )}
          <span className="truncate font-medium">{node.name}</span>
        </button>
        <AnimatePresence initial={false}>
          {isOpen && node.children && node.children.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              {node.children.map((child) => (
                <TreeBranch
                  key={child.path}
                  node={child}
                  depth={depth + 1}
                  selectedPath={selectedPath}
                  forceExpand={forceExpand}
                  onSelectFile={onSelectFile}
                />
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() => onSelectFile(node.path)}
      style={{ paddingLeft: `${depth * 12 + 24}px` }}
      className={cn(
        'w-full flex items-center justify-between gap-2 py-1.5 pr-2 rounded-lg text-xs transition-all text-left',
        isSelected
          ? 'bg-cc-cyan/15 text-cc-cyan border border-cc-cyan/45 shadow-glow-cyan font-medium'
          : 'text-cc-text-secondary hover:text-cc-text hover:bg-white/5 border border-transparent'
      )}
    >
      <span className="flex items-center gap-1.5 min-w-0">
        <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-80" />
        <span className="truncate font-mono text-[11px]">{node.name}</span>
      </span>
      {node.line_count ? (
        <span className="text-[10px] text-cc-muted shrink-0">{node.line_count}</span>
      ) : null}
    </button>
  );
};

export const FileExplorer: React.FC<FileExplorerProps> = ({ tree, selectedPath, onSelectFile }) => {
  const [search, setSearch] = useState('');
  const filtered = useMemo(() => filterTree(tree, search), [tree, search]);

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="p-2.5 border-b border-[var(--cc-glass-border)]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-cc-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter files..."
            className="w-full rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] pl-8 pr-2.5 py-1.5 text-xs text-cc-text placeholder:text-cc-muted focus:outline-none focus:border-cc-cyan/60 transition-colors"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
        {filtered.length === 0 ? (
          <p className="text-xs text-cc-muted text-center py-6">No matching files.</p>
        ) : (
          filtered.map((node) => (
            <TreeBranch
              key={node.path}
              node={node}
              depth={0}
              selectedPath={selectedPath}
              forceExpand={Boolean(search.trim())}
              onSelectFile={onSelectFile}
            />
          ))
        )}
      </div>
    </div>
  );
};
