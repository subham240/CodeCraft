import React, { useEffect, useMemo, useRef } from 'react';
import { motion } from 'framer-motion';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { AnimatedFlowEdge, useReducedMotionPref } from '@/components/motion';
import { useTheme } from '@/context/ThemeContext';
import type { ArchitectureNodeData } from '@/types';

const LAYER_STYLES: Record<string, string> = {
  frontend: 'border-[#FF9B35]/65 bg-[#1B140E] text-[#FF9B35]',
  backend: 'border-[#D58D70]/65 bg-[#191512] text-[#D58D70]',
  database: 'border-emerald-400/65 bg-[#101A15] text-emerald-300',
  config: 'border-[#B98772]/60 bg-[#171311] text-[#B98772]',
  tests: 'border-amber-400/55 bg-[#1A1610] text-amber-300',
  docs: 'border-[#77716B]/55 bg-[#141312] text-[#A6A19B]',
  other: 'border-[#3B3530] bg-[#141312] text-[#F5F3F0]',
};

const LAYER_STYLES_LIGHT: Record<string, string> = {
  frontend: 'border-[#C25E00]/55 bg-[#FFF7ED] text-[#C25E00]',
  backend: 'border-[#9A5B43]/55 bg-[#FDF5F1] text-[#8F4B32]',
  database: 'border-emerald-600/55 bg-emerald-50 text-emerald-800',
  config: 'border-amber-700/45 bg-amber-50/70 text-amber-900',
  tests: 'border-amber-600/50 bg-amber-50 text-amber-800',
  docs: 'border-stone-400 bg-stone-100 text-stone-700',
  other: 'border-stone-300 bg-white text-stone-900',
};

const LAYER_ORDER = ['frontend', 'backend', 'database', 'config', 'tests', 'docs', 'other'];

/**
 * Arrange visible architecture nodes in a clean, readable 2D layered grid
 * so modules never collapse into an ultra-wide single line and never overlap.
 */
export function computeReadableLayout(
  nodes: ArchitectureNodeData[],
  edges: Array<{ source: string; target: string }>
): ArchitectureNodeData[] {
  if (nodes.length === 0) return [];

  const sorted = [...nodes].sort((a, b) => {
    const la = LAYER_ORDER.indexOf(a.layer);
    const lb = LAYER_ORDER.indexOf(b.layer);
    if (la !== lb) return (la === -1 ? 99 : la) - (lb === -1 ? 99 : lb);
    if (a.is_entry_point !== b.is_entry_point) return a.is_entry_point ? -1 : 1;
    const degA = a.in_degree + a.out_degree;
    const degB = b.in_degree + b.out_degree;
    if (degA !== degB) return degB - degA;
    return (a.file_path || a.label).localeCompare(b.file_path || b.label);
  });

  // Choose balanced column count tailored for full-screen landscape viewport (~16:9)
  const count = sorted.length;
  const cols = count <= 2 ? count : count <= 6 ? 3 : count <= 20 ? 4 : 5;
  const gapX = 290;
  const gapY = 128;

  // Give slight topological stagger left-to-right for pure sources vs pure sinks when edges exist
  const hasIncoming = new Set(edges.map((e) => e.target));
  const sources = sorted.filter((n) => !hasIncoming.has(n.id));
  const rest = sorted.filter((n) => hasIncoming.has(n.id));
  const ordered = [...sources, ...rest];

  return ordered.map((node, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    return {
      ...node,
      position: {
        x: col * gapX,
        y: row * gapY,
      },
    };
  });
}

const GlassGraphNode: React.FC<NodeProps> = ({ data, selected }) => {
  const node = data as unknown as ArchitectureNodeData;
  const { theme } = useTheme();
  const palette = theme === 'light' ? LAYER_STYLES_LIGHT : LAYER_STYLES;
  const style = palette[node.layer] || palette.other;
  const reducedMotion = useReducedMotionPref();

  return (
    <motion.div
      initial={reducedMotion ? false : { opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: selected ? 1.03 : 1 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      className={`rounded-xl border px-3.5 py-2.5 w-[240px] shadow-sm transition-shadow ${style} ${
        selected ? 'ring-2 ring-[#FF9B35] shadow-glow-orange' : 'hover:border-[#FF9B35]/70'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-[#FF9B35] !border-[#080807] !w-2.5 !h-2.5" />
      <div className="flex items-center justify-between gap-2">
        <span
          className={`text-[13px] font-mono font-bold truncate ${
            theme === 'light' ? 'text-stone-900' : 'text-[#F5F3F0]'
          }`}
          title={node.file_path || node.label}
        >
          {node.label}
        </span>
        <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-black/20 dark:bg-white/10 shrink-0">
          {node.layer}
        </span>
      </div>
      {node.file_path && (
        <p
          className={`text-[11px] font-mono truncate mt-0.5 ${
            theme === 'light' ? 'text-stone-600' : 'text-[#A6A19B]'
          }`}
          title={node.file_path}
        >
          {node.file_path}
        </p>
      )}
      <div
        className={`mt-1.5 pt-1.5 border-t border-current/15 flex items-center justify-between text-[11px] font-mono ${
          theme === 'light' ? 'text-stone-700' : 'text-[#A6A19B]'
        }`}
      >
        <span>{node.language}</span>
        <span>
          {node.symbol_count} fn · {node.in_degree} in · {node.out_degree} out
        </span>
      </div>
      <Handle type="source" position={Position.Right} className="!bg-[#D58D70] !border-[#080807] !w-2.5 !h-2.5" />
    </motion.div>
  );
};

const nodeTypes = { glassNode: GlassGraphNode };
const edgeTypes = { animatedFlow: AnimatedFlowEdge };

const GraphViewportController: React.FC<{
  nodeSignature: string;
  fitSignal: number;
  containerRef: React.RefObject<HTMLDivElement | null>;
}> = ({ nodeSignature, fitSignal, containerRef }) => {
  const { fitView } = useReactFlow();

  useEffect(() => {
    const id = window.setTimeout(() => {
      void fitView({ padding: 0.16, minZoom: 0.45, maxZoom: 1.15, duration: 220 });
    }, 40);
    return () => window.clearTimeout(id);
  }, [fitView, nodeSignature, fitSignal]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: number | undefined;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void fitView({ padding: 0.16, minZoom: 0.45, maxZoom: 1.15, duration: 180 });
      }, 90);
    });
    ro.observe(el);
    return () => {
      window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [containerRef, fitView]);

  return null;
};

const ArchitectureGraphInner: React.FC<{
  nodes: ArchitectureNodeData[];
  edges: Array<{ id: string; source: string; target: string; type: string; label: string }>;
  onSelectNode: (node: ArchitectureNodeData) => void;
  selectedNodeId?: string | null;
  fitSignal?: number;
}> = ({ nodes, edges, onSelectNode, selectedNodeId, fitSignal = 0 }) => {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);

  const positionedNodes = useMemo(() => computeReadableLayout(nodes, edges), [nodes, edges]);
  const nodeSignature = useMemo(
    () => positionedNodes.map((n) => n.id).join('|'),
    [positionedNodes]
  );

  const flowNodes: Node[] = useMemo(
    () =>
      positionedNodes.map((n) => ({
        id: n.id,
        type: 'glassNode',
        position: n.position,
        selected: selectedNodeId ? n.id === selectedNodeId : undefined,
        data: n as unknown as Record<string, unknown>,
      })),
    [positionedNodes, selectedNodeId]
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      edges.map((e, idx) => {
        const isConnected = Boolean(
          selectedNodeId && (e.source === selectedNodeId || e.target === selectedNodeId)
        );
        const animateParticles = isConnected || e.type === 'database' || (!selectedNodeId && idx < 24);
        const edgeStroke = isConnected
          ? '#FF9B35'
          : e.type === 'database'
          ? '#34D399'
          : '#D58D70';
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          type: animateParticles ? 'animatedFlow' : 'smoothstep',
          animated: e.type === 'database',
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: edgeStroke,
            width: 16,
            height: 16,
          },
          style: {
            stroke: edgeStroke,
            strokeWidth: isConnected ? 2.4 : 1.6,
            opacity: selectedNodeId ? (isConnected ? 1 : 0.22) : 0.78,
          },
        };
      }),
    [edges, selectedNodeId]
  );

  return (
    <div ref={containerRef} className="w-full h-full min-h-[540px]">
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeClick={(_evt, node) => onSelectNode(node.data as unknown as ArchitectureNodeData)}
        fitView
        fitViewOptions={{ padding: 0.16, minZoom: 0.45, maxZoom: 1.15 }}
        minZoom={0.25}
        maxZoom={2}
      >
        <GraphViewportController
          nodeSignature={nodeSignature}
          fitSignal={fitSignal}
          containerRef={containerRef}
        />
        <Background
          color={theme === 'light' ? 'rgba(23,20,18,0.09)' : 'rgba(255,155,53,0.08)'}
          gap={24}
          size={1.2}
        />
        <Controls position="bottom-left" showInteractive={false} />
        {positionedNodes.length >= 4 && (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            nodeColor={(n) => (n.selected ? '#FF9B35' : '#D58D70')}
            maskColor={theme === 'light' ? 'rgba(246, 244, 240, 0.72)' : 'rgba(8, 8, 7, 0.75)'}
            style={{ width: 156, height: 100 }}
          />
        )}
      </ReactFlow>
    </div>
  );
};

export const ArchitectureGraph: React.FC<{
  nodes: ArchitectureNodeData[];
  edges: Array<{ id: string; source: string; target: string; type: string; label: string }>;
  onSelectNode: (node: ArchitectureNodeData) => void;
  selectedNodeId?: string | null;
  fitSignal?: number;
}> = (props) => (
  <ReactFlowProvider>
    <ArchitectureGraphInner {...props} />
  </ReactFlowProvider>
);
