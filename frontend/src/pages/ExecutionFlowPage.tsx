import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useNavigate } from 'react-router-dom';
import { Activity, ArrowRight, ExternalLink, Info, Play } from 'lucide-react';
import {
  AnimatedFlowEdge,
  DataStream,
  ExecutionNode,
  type ExecutionNodeData,
  useReducedMotionPref,
} from '@/components/motion';
import {
  EmptyState,
  ErrorState,
  GlassButton,
  GlassCard,
  LoadingState,
} from '@/components/ui/GlassPrimitives';
import { useTheme } from '@/context/ThemeContext';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { useRepos } from '@/context/RepoContext';
import { executionFlowService, extractErrorMessage, functionService } from '@/services';
import { isRepoUsable, type ExecutionFlowResponse, type FunctionItem } from '@/types';

const FLOW_NODE_TYPES = { executionNode: ExecutionNode };
const FLOW_EDGE_TYPES = { animatedFlow: AnimatedFlowEdge };

export const ExecutionFlowPage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId, selectedRepo } = useRepos();
  const { getCached, setCached } = useAnalysisCache();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const reducedMotion = useReducedMotionPref();

  const [symbols, setSymbols] = useState<FunctionItem[]>([]);
  const [entrySymbol, setEntrySymbol] = useState('');
  const [maxDepth, setMaxDepth] = useState(4);
  const [flow, setFlow] = useState<ExecutionFlowResponse | null>(null);
  const [selectedFlowNode, setSelectedFlowNode] = useState<ExecutionNodeData | null>(null);
  const [svgDiagram, setSvgDiagram] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const renderIdRef = useRef(0);

  const flowGraph = useMemo(() => {
    if (!flow) return { nodes: [] as Node[], edges: [] as Edge[] };

    const nodesMap = new Map<string, Node>();
    const edgesList: Edge[] = [];
    const seenEdges = new Set<string>();

    const upsertNode = (
      id: string,
      data: ExecutionNodeData,
      col: number,
      rowIndex: number
    ) => {
      if (nodesMap.has(id) || nodesMap.size >= 24) return;
      nodesMap.set(id, {
        id,
        type: 'executionNode',
        position: { x: 30 + col * 290, y: 24 + rowIndex * 92 },
        selected: selectedFlowNode?.label === data.label && selectedFlowNode?.file_path === data.file_path,
        data: data as unknown as Record<string, unknown>,
      });
    };

    const pushEdge = (source: string, target: string, color = '#FF9B35') => {
      if (!nodesMap.has(source) || !nodesMap.has(target)) return;
      const eid = `${source}->${target}`;
      if (seenEdges.has(eid)) return;
      seenEdges.add(eid);
      edgesList.push({
        id: eid,
        source,
        target,
        type: 'animatedFlow',
        style: { stroke: color, opacity: 0.85 },
      });
    };

    let col0Row = 0;
    flow.entry_points.slice(0, 6).forEach((ep, idx) => {
      const id = `entry:${ep.file_path}:${ep.symbol}`;
      upsertNode(
        id,
        {
          label: ep.symbol,
          file_path: ep.file_path,
          line: ep.line,
          kind: ep.kind === 'route' ? 'route' : 'entry',
          order: idx + 1,
        },
        0,
        col0Row++
      );
    });

    const colRows: Record<number, number> = { 0: col0Row, 1: 0, 2: 0, 3: 0 };
    flow.call_paths.slice(0, 14).forEach((cp, idx) => {
      const srcId =
        flow.entry_points.some((ep) => ep.symbol === cp.from_symbol && ep.file_path === cp.from_file)
          ? `entry:${cp.from_file}:${cp.from_symbol}`
          : `call:${cp.from_file}:${cp.from_symbol}`;
      const dstId = `call:${cp.to_file}:${cp.to_symbol}`;
      const srcCol = srcId.startsWith('entry:') ? 0 : Math.min(2, Math.max(1, (cp.depth || 1) - 1));
      const dstCol = Math.min(3, Math.max(1, cp.depth || 1));

      if (!nodesMap.has(srcId)) {
        upsertNode(
          srcId,
          { label: cp.from_symbol, file_path: cp.from_file, line: cp.from_line, kind: 'call' },
          srcCol,
          colRows[srcCol]++
        );
      }
      if (!nodesMap.has(dstId)) {
        upsertNode(
          dstId,
          {
            label: cp.to_symbol,
            file_path: cp.to_file,
            line: cp.to_line,
            kind: 'call',
            order: idx + 1,
          },
          dstCol,
          colRows[dstCol]++
        );
      }
      pushEdge(srcId, dstId, '#D58D70');
    });

    flow.frontend_backend_flows.slice(0, 6).forEach((fb, idx) => {
      const feId = `fe:${fb.frontend_file}:${fb.frontend_line}`;
      upsertNode(
        feId,
        {
          label: fb.request_target,
          file_path: fb.frontend_file,
          line: fb.frontend_line,
          kind: 'frontend',
        },
        0,
        colRows[0]++
      );
      if (fb.matched_backend_route) {
        const be = fb.matched_backend_route;
        const beId = `be:${be.file_path}:${be.line}`;
        upsertNode(
          beId,
          {
            label: `${be.method} ${be.path}`,
            file_path: be.file_path,
            line: be.line,
            kind: 'route',
            order: idx + 1,
          },
          1,
          colRows[1]++
        );
        pushEdge(feId, beId, '#B98772');
      }
    });

    return { nodes: Array.from(nodesMap.values()), edges: edgesList };
  }, [flow, selectedFlowNode]);

  useEffect(() => {
    if (!selectedRepoId || !isRepoUsable(selectedRepo)) return;
    const cachedSymbols = getCached<FunctionItem[]>(`fnList:${selectedRepoId}`);
    if (cachedSymbols) {
      setSymbols(cachedSymbols);
      return;
    }
    void functionService
      .list(selectedRepoId)
      .then((list) => {
        setSymbols(list);
        setCached(`fnList:${selectedRepoId}`, list);
      })
      .catch(() => {});
  }, [selectedRepoId, selectedRepo?.status, selectedRepo?.vectors_stored, getCached, setCached]);

  const runAnalysis = async (forceRefresh = false, overrideEntry?: string, overrideDepth?: number) => {
    if (!selectedRepoId) return;
    const activeEntry = overrideEntry !== undefined ? overrideEntry : entrySymbol;
    const activeDepth = overrideDepth !== undefined ? overrideDepth : maxDepth;
    const key = `execFlow:${selectedRepoId}:${activeEntry || 'auto'}:${activeDepth}`;

    if (!forceRefresh) {
      const cached = getCached<ExecutionFlowResponse>(key);
      if (cached) {
        setFlow(cached);
        setError(null);
        return;
      }
    }

    setLoading(true);
    setError(null);
    try {
      const res = await executionFlowService.analyze(selectedRepoId, {
        entry_symbol: activeEntry || undefined,
        max_depth: activeDepth,
        include_ai_summary: true,
      });
      setFlow(res);
      setCached(key, res);
      setCached(`execFlow:last:${selectedRepoId}`, {
        entrySymbol: activeEntry,
        maxDepth: activeDepth,
        flow: res,
      });
    } catch (err) {
      setError(extractErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRepoId && isRepoUsable(selectedRepo)) {
      const last = getCached<{ entrySymbol: string; maxDepth: number; flow: ExecutionFlowResponse }>(
        `execFlow:last:${selectedRepoId}`
      );
      if (last) {
        setEntrySymbol(last.entrySymbol);
        setMaxDepth(last.maxDepth);
        setFlow(last.flow);
        setError(null);
        return;
      }
      void runAnalysis(false, entrySymbol, maxDepth);
    } else {
      setFlow(null);
    }
  }, [selectedRepoId, selectedRepo?.status, selectedRepo?.vectors_stored]);

  useEffect(() => {
    if (!flow?.mermaid_diagram) {
      setSvgDiagram('');
      return;
    }
    let cancelled = false;
    const renderMermaid = async () => {
      try {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
          startOnLoad: false,
          theme: theme === 'dark' ? 'dark' : 'default',
          securityLevel: 'strict',
        });
        renderIdRef.current += 1;
        const { svg } = await mermaid.render(`cc-flow-${renderIdRef.current}`, flow.mermaid_diagram);
        if (!cancelled) setSvgDiagram(svg);
      } catch {
        if (!cancelled) setSvgDiagram('');
      }
    };
    void renderMermaid();
    return () => {
      cancelled = true;
    };
  }, [flow?.mermaid_diagram, theme]);

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="No repositories connected"
        description="Connect and index a repository to explore statically inferred execution paths."
        icon={<Activity className="w-6 h-6" />}
      />
    );
  }

  return (
    <div className="space-y-4">
      <GlassCard className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-display font-bold text-cc-text">Execution Flow Explorer</h2>
            <p className="text-xs text-cc-text-secondary">
              Trace entry points, static call graphs, and frontend-to-backend request flows.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedRepoId || ''}
              onChange={(e) => setSelectedRepoId(e.target.value)}
              className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
            >
              {repositories.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.full_name}
                </option>
              ))}
            </select>

            <select
              value={entrySymbol}
              onChange={(e) => setEntrySymbol(e.target.value)}
              className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text max-w-[200px]"
            >
              <option value="">Auto Entry Points</option>
              {symbols.slice(0, 80).map((s) => (
                <option key={s.id} value={s.qualified_name}>
                  {s.qualified_name} ({s.file_path})
                </option>
              ))}
            </select>

            <select
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value))}
              className="rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-3 py-2 text-xs text-cc-text"
            >
              {[2, 3, 4, 5, 6].map((d) => (
                <option key={d} value={d}>
                  Depth {d}
                </option>
              ))}
            </select>

            <GlassButton size="sm" loading={loading} onClick={() => void runAnalysis(true)}>
              <Play className="w-3.5 h-3.5" />
              Trace Flow
            </GlassButton>
          </div>
        </div>

        <div className="rounded-xl border border-cc-cyan/25 bg-cc-cyan/5 px-3.5 py-2 flex items-center gap-2 text-xs text-cc-text-secondary">
          <Info className="w-4 h-4 text-cc-cyan shrink-0" />
          <span>
            <strong className="text-cc-text">Statically Inferred Execution Path:</strong>{' '}
            {flow?.disclaimer ||
              'Paths are computed via Tree-sitter static AST call analysis without executing repository code.'}
          </span>
        </div>
        {loading && <DataStream active tone="cyan" />}
      </GlassCard>

      {error && <ErrorState message={error} onRetry={runAnalysis} />}

      {loading ? (
        <LoadingState message="Tracing static call chains..." />
      ) : flow ? (
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25 }}
          className="space-y-4"
        >
          {/* Interactive Static Execution Graph */}
          {flowGraph.nodes.length > 0 && (
            <GlassCard className="p-0 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-[var(--cc-glass-border)] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-cc-text">
                    Interactive Static Call Graph
                  </h3>
                  <p className="text-[11px] text-cc-muted">
                    Inferred static execution path ({flowGraph.nodes.length} nodes, {flowGraph.edges.length} links) • Click any node to inspect or jump to source
                  </p>
                </div>
                {selectedFlowNode && (
                  <GlassButton
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      navigate(
                        `/repositories/${selectedRepoId}?file=${encodeURIComponent(selectedFlowNode.file_path)}&start=${selectedFlowNode.line}`
                      )
                    }
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open {selectedFlowNode.label} ({selectedFlowNode.file_path}:{selectedFlowNode.line})
                  </GlassButton>
                )}
              </div>
              <div className="h-[340px] w-full">
                <ReactFlow
                  nodes={flowGraph.nodes}
                  edges={flowGraph.edges}
                  nodeTypes={FLOW_NODE_TYPES}
                  edgeTypes={FLOW_EDGE_TYPES}
                  onNodeClick={(_evt, node) =>
                    setSelectedFlowNode(node.data as unknown as ExecutionNodeData)
                  }
                  fitView
                  minZoom={0.35}
                  maxZoom={1.8}
                >
                  <Background color="rgba(148,163,184,0.12)" gap={20} />
                  <Controls />
                </ReactFlow>
              </div>
            </GlassCard>
          )}

          {/* Sequence Diagram */}
          <GlassCard className="space-y-3">
            <h3 className="text-sm font-semibold text-cc-text">Sequence Diagram (Statically Inferred)</h3>
            {svgDiagram ? (
              <div
                className="overflow-x-auto rounded-xl bg-white/[0.02] border border-[var(--cc-glass-border)] p-4 flex justify-center"
                dangerouslySetInnerHTML={{ __html: svgDiagram }}
              />
            ) : (
              <pre className="rounded-xl bg-[var(--cc-code-bg)] p-3 text-xs font-mono text-cc-text overflow-x-auto">
                {flow.mermaid_diagram}
              </pre>
            )}
          </GlassCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Entry Points */}
            <GlassCard className="space-y-3">
              <h3 className="text-sm font-semibold text-cc-text">
                Detected Entry Points ({flow.entry_points.length})
              </h3>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {flow.entry_points.length === 0 ? (
                  <p className="text-xs text-cc-muted">No standard entry files or route decorators detected.</p>
                ) : (
                  flow.entry_points.map((ep, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() =>
                        navigate(
                          `/repositories/${selectedRepoId}?file=${encodeURIComponent(ep.file_path)}&start=${ep.line}`
                        )
                      }
                      className="w-full text-left rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-[var(--cc-glass-border)] p-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-mono font-semibold text-cc-cyan truncate">
                          {ep.symbol}
                        </p>
                        <p className="text-[11px] font-mono text-cc-muted truncate">
                          {ep.file_path}:{ep.line}
                        </p>
                      </div>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-white/5 text-cc-text-secondary shrink-0">
                        {ep.kind}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </GlassCard>

            {/* Call Paths */}
            <GlassCard className="space-y-3">
              <h3 className="text-sm font-semibold text-cc-text">
                Static Call Chains ({flow.call_paths.length})
              </h3>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {flow.call_paths.length === 0 ? (
                  <p className="text-xs text-cc-muted">No cross-symbol static call chains matched.</p>
                ) : (
                  flow.call_paths.map((cp, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] p-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-wrap font-mono text-[11px]">
                        <span className="text-cc-text">{cp.from_symbol}</span>
                        <ArrowRight className="w-3 h-3 text-cc-cyan shrink-0" />
                        <span className="text-cc-cyan">{cp.to_symbol}</span>
                        <span className="text-cc-muted">({cp.to_file}:{cp.to_line})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/repositories/${selectedRepoId}?file=${encodeURIComponent(cp.to_file)}&start=${cp.to_line}`
                          )
                        }
                        className="text-cc-muted hover:text-cc-cyan shrink-0"
                        title="Jump to target"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </GlassCard>
          </div>

          {flow.frontend_backend_flows.length > 0 && (
            <GlassCard className="space-y-2.5">
              <h3 className="text-sm font-semibold text-cc-text">
                Frontend-to-Backend Request Links ({flow.frontend_backend_flows.length})
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {flow.frontend_backend_flows.map((fb, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-white/[0.03] border border-[var(--cc-glass-border)] p-3 text-xs font-mono space-y-1"
                  >
                    <p className="text-cc-text truncate">
                      {fb.frontend_file}:{fb.frontend_line}
                    </p>
                    <p className="text-cc-cyan">→ {fb.request_target}</p>
                    {fb.matched_backend_route && (
                      <p className="text-emerald-300 text-[11px]">
                        Matched backend: {fb.matched_backend_route.method} {fb.matched_backend_route.path} (
                        {fb.matched_backend_route.file_path}:{fb.matched_backend_route.line})
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </GlassCard>
          )}

          {flow.ai_explanation && (
            <GlassCard className="space-y-2">
              <h3 className="text-sm font-semibold text-cc-cyan">Nemotron 3.5 Super VL 120B Flow Summary</h3>
              <div className="cc-markdown text-xs">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{flow.ai_explanation}</ReactMarkdown>
              </div>
            </GlassCard>
          )}
        </motion.div>
      ) : null}
    </div>
  );
};
