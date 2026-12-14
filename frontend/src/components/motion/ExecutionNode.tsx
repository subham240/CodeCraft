import React from 'react';
import {
  BaseEdge,
  getBezierPath,
  Handle,
  Position,
  type EdgeProps,
  type NodeProps,
} from '@xyflow/react';
import { useReducedMotionPref } from './useReducedMotionPref';

export interface ExecutionNodeData {
  label: string;
  file_path: string;
  line: number;
  kind: 'entry' | 'call' | 'route' | 'frontend';
  order?: number;
}

const KIND_STYLE: Record<string, string> = {
  entry: 'border-emerald-400/60 bg-[#101A15] text-emerald-300',
  route: 'border-[#FF9B35]/70 bg-[#1B140E] text-[#FF9B35]',
  frontend: 'border-[#D58D70]/65 bg-[#191512] text-[#D58D70]',
  call: 'border-[#B98772]/60 bg-[#161311] text-[#E6C2AE]',
};

export const ExecutionNode: React.FC<NodeProps> = ({ data, selected }) => {
  const node = data as unknown as ExecutionNodeData;
  const cls = KIND_STYLE[node.kind] || KIND_STYLE.call;

  return (
    <div
      className={`rounded-xl border px-3 py-2 min-w-[180px] max-w-[230px] transition-transform duration-150 ${cls} ${
        selected ? 'ring-2 ring-[#FF9B35] scale-105' : 'hover:scale-[1.02]'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!bg-cc-cyan !w-2 !h-2" />
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-mono font-semibold text-white truncate">{node.label}</span>
        {typeof node.order === 'number' && (
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/15 text-white shrink-0">
            #{node.order}
          </span>
        )}
      </div>
      <p className="text-[10px] font-mono text-slate-300 truncate mt-1">
        {node.file_path}:{node.line}
      </p>
      <Handle type="source" position={Position.Right} className="!bg-cc-blue !w-2 !h-2" />
    </div>
  );
};

export const AnimatedFlowEdge: React.FC<EdgeProps> = ({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  markerEnd,
}) => {
  const reducedMotion = useReducedMotionPref();
  const [edgePath] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          ...style,
          strokeWidth: 1.8,
        }}
        className={reducedMotion ? undefined : 'cc-edge-flow'}
      />
      {!reducedMotion && (
        <circle r="3" fill="#FF9B35">
          <animateMotion dur="2.2s" repeatCount="indefinite" path={edgePath} />
        </circle>
      )}
    </>
  );
};
