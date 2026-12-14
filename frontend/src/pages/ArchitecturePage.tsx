import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Database,
  ExternalLink,
  Layers,
  Maximize2,
  Network,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react';
import { ArchitectureGraph } from '@/components/architecture/ArchitectureGraph';
import {
  EmptyState,
  ErrorState,
  GlassButton,
  GlassCard,
  GlassInput,
  LoadingState,
} from '@/components/ui/GlassPrimitives';
import { useAnalysisCache } from '@/context/AnalysisCacheContext';
import { useRepos } from '@/context/RepoContext';
import { architectureService, extractErrorMessage } from '@/services';
import { isRepoUsable, type ArchitectureNodeData, type ArchitectureResponse } from '@/types';

export const ArchitecturePage: React.FC = () => {
  const { repositories, selectedRepoId, setSelectedRepoId, selectedRepo } = useRepos();
  const { getCached, setCached } = useAnalysisCache();
  const navigate = useNavigate();

  const [arch, setArch] = useState<ArchitectureResponse | null>(null);
  const [selectedNode, setSelectedNode] = useState<ArchitectureNodeData | null>(null);
  const [layerFilter, setLayerFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [showFilesDrawer, setShowFilesDrawer] = useState(false);
  const [fitSignal, setFitSignal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedRepoId || !isRepoUsable(selectedRepo)) {
      setArch(null);
      setSelectedNode(null);
      return;
    }
    const cached = getCached<ArchitectureResponse>(`arch:${selectedRepoId}`);
    if (cached) {
      setArch(cached);
      setSelectedNode(null);
      setFitSignal((v) => v + 1);
      return;
    }
    let mounted = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      setSelectedNode(null);
      try {
        const data = await architectureService.getGraph(selectedRepoId);
        if (!mounted) return;
        setArch(data);
        setCached(`arch:${selectedRepoId}`, data);
        setFitSignal((v) => v + 1);
      } catch (err) {
        if (mounted) setError(extractErrorMessage(err));
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [selectedRepoId, selectedRepo?.status]);

  const filteredNodes = useMemo(() => {
    if (!arch) return [];
    const q = search.toLowerCase().trim();
    return arch.nodes.filter((n) => {
      if (layerFilter !== 'all' && n.layer !== layerFilter) return false;
      if (q && !n.label.toLowerCase().includes(q) && !n.file_path.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [arch, layerFilter, search]);

  const filteredEdges = useMemo(() => {
    if (!arch) return [];
    const visibleIds = new Set(filteredNodes.map((n) => n.id));
    return arch.edges.filter((e) => visibleIds.has(e.source) && visibleIds.has(e.target));
  }, [arch, filteredNodes]);

  if (repositories.length === 0) {
    return (
      <EmptyState
        title="No repositories connected"
        description="Connect and index a repository to inspect its interactive module and dependency graph."
        icon={<Network className="w-6 h-6" />}
      />
    );
  }

  return (
    <div className="w-full h-[calc(100vh-76px)] min-h-[560px] flex flex-col">
      {error && (
        <div className="mb-2">
          <ErrorState message={error} />
        </div>
      )}

      {loading ? (
        <LoadingState message="Building interactive repository architecture graph..." />
      ) : arch ? (
        /* Single Full-Screen Architecture Canvas */
        <GlassCard className="relative flex-1 min-h-0 w-full p-0 overflow-hidden flex flex-col">
          {/* Compact Top Control Strip inside the Single Full-Screen Architecture Card */}
          <div className="px-3 py-2 border-b border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg-secondary)] flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 pr-2 border-r border-[var(--cc-glass-border)]">
                <Network className="w-4 h-4 text-[#FF9B35]" />
                <span className="text-xs font-display font-semibold text-cc-text">Architecture</span>
              </div>

              <select
                value={selectedRepoId || ''}
                onChange={(e) => setSelectedRepoId(e.target.value)}
                aria-label="Select repository architecture"
                className="rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-2.5 py-1 text-xs text-cc-text focus:outline-none focus:border-[#FF9B35]/60 max-w-[210px]"
              >
                {repositories.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.full_name} ({r.status})
                  </option>
                ))}
              </select>

              <select
                value={layerFilter}
                onChange={(e) => setLayerFilter(e.target.value)}
                aria-label="Filter layer"
                className="rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] px-2.5 py-1 text-xs text-cc-text focus:outline-none focus:border-[#FF9B35]/60"
              >
                <option value="all">All Layers</option>
                <option value="frontend">Frontend</option>
                <option value="backend">Backend</option>
                <option value="database">Database</option>
                <option value="config">Config</option>
                <option value="tests">Tests</option>
                <option value="docs">Docs</option>
              </select>

              <div className="relative hidden sm:block">
                <Search className="w-3.5 h-3.5 text-cc-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter modules..."
                  aria-label="Filter architecture modules"
                  className="w-40 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] pl-7 pr-2.5 py-1 text-xs text-cc-text placeholder:text-cc-muted focus:outline-none focus:border-[#FF9B35]/60"
                />
              </div>

              <span className="hidden lg:inline-flex items-center gap-2 pl-2 border-l border-[var(--cc-glass-border)] text-[11px] font-mono text-cc-text-secondary">
                <span>{filteredNodes.length} nodes</span>
                <span>·</span>
                <span>{filteredEdges.length} links</span>
                <span>·</span>
                <span>{arch.metrics.total_functions ?? 0} fns</span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFitSignal((v) => v + 1)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-card-bg)] hover:border-[#FF9B35]/60 px-2.5 py-1 text-xs font-medium text-cc-text transition-colors"
                title="Fit graph to view"
              >
                <Maximize2 className="w-3.5 h-3.5 text-[#FF9B35]" />
                <span>Fit View</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFilesDrawer((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                  showFilesDrawer
                    ? 'border-[#FF9B35] bg-[#FF9B35]/15 text-[#FF9B35]'
                    : 'border-[var(--cc-glass-border)] bg-[var(--cc-card-bg)] hover:border-[#D58D70]/60 text-cc-text'
                }`}
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
                <span>Modules ({filteredNodes.length})</span>
              </button>
            </div>
          </div>

          {/* Unobstructed Full-Screen Graph Canvas Area */}
          <div className="relative flex-1 min-h-0 w-full">
            <ArchitectureGraph
              nodes={filteredNodes}
              edges={filteredEdges}
              selectedNodeId={selectedNode?.id}
              onSelectNode={(node) => setSelectedNode(node)}
              fitSignal={fitSignal}
            />

            {/* Optional Left Modules & Metrics Drawer (closed by default so graph stays 100% full screen) */}
            {showFilesDrawer && (
              <div className="absolute top-3 left-3 bottom-14 z-20 w-72 rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-card-bg)]/95 backdrop-blur-md p-3.5 flex flex-col gap-3 shadow-lg">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-cc-text">
                  Repository Modules
                </span>
                <button
                  type="button"
                  onClick={() => setShowFilesDrawer(false)}
                  className="p-1 rounded-lg text-cc-muted hover:text-cc-text"
                  aria-label="Close modules drawer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center">
                <div className="rounded-lg bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-1.5">
                  <p className="text-xs font-bold font-mono text-cc-text">{arch.metrics.indexed_files ?? 0}</p>
                  <p className="text-[9px] text-cc-muted uppercase">Files</p>
                </div>
                <div className="rounded-lg bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-1.5">
                  <p className="text-xs font-bold font-mono text-[#FF9B35]">{arch.metrics.total_functions ?? 0}</p>
                  <p className="text-[9px] text-cc-muted uppercase">Fns</p>
                </div>
                <div className="rounded-lg bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-1.5">
                  <p className="text-xs font-bold font-mono text-[#D58D70]">{arch.metrics.graph_edges ?? 0}</p>
                  <p className="text-[9px] text-cc-muted uppercase">Links</p>
                </div>
                <div className="rounded-lg bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-1.5">
                  <p className="text-xs font-bold font-mono text-emerald-400">{arch.api_endpoints.length}</p>
                  <p className="text-[9px] text-cc-muted uppercase">Routes</p>
                </div>
              </div>

              {(arch.frameworks.length > 0 || arch.databases.length > 0) && (
                <div className="flex flex-wrap gap-1">
                  {arch.frameworks.map((fw) => (
                    <span
                      key={fw}
                      className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-[#FF9B35]/10 border border-[#FF9B35]/30 text-[#FF9B35]"
                    >
                      <Layers className="w-2.5 h-2.5" />
                      {fw}
                    </span>
                  ))}
                  {arch.databases.map((dbName) => (
                    <span
                      key={dbName}
                      className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300"
                    >
                      <Database className="w-2.5 h-2.5" />
                      {dbName}
                    </span>
                  ))}
                </div>
              )}

              <GlassInput
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search module path..."
                icon={<Search className="w-3.5 h-3.5" />}
              />

              <div className="flex-1 min-h-0 overflow-y-auto space-y-1 pr-1">
                {filteredNodes.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => setSelectedNode(n)}
                    className={`w-full text-left rounded-lg px-2.5 py-1.5 text-xs font-mono truncate transition-colors ${
                      selectedNode?.id === n.id
                        ? 'bg-[#D58D70] text-[#080807] font-semibold'
                        : 'text-cc-text-secondary hover:bg-[var(--cc-bg-elevated)] hover:text-cc-text'
                    }`}
                  >
                    {n.file_path || n.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Optional Right Node Inspector Overlay (only appears when user clicks a node) */}
          {selectedNode && (
            <div className="absolute top-3 right-3 bottom-28 z-20 w-80 max-w-[90vw] rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-card-bg)]/95 backdrop-blur-md p-4 flex flex-col gap-3 overflow-y-auto shadow-lg">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-[#FF9B35]/15 text-[#FF9B35] border border-[#FF9B35]/30">
                    {selectedNode.layer}
                  </span>
                  <h3 className="text-sm font-mono font-bold text-cc-text break-all pt-1.5">
                    {selectedNode.label}
                  </h3>
                  {selectedNode.file_path && (
                    <p className="text-[11px] font-mono text-cc-muted break-all">
                      {selectedNode.file_path}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedNode(null)}
                  className="p-1 rounded-lg text-cc-muted hover:text-cc-text shrink-0"
                  aria-label="Close node inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {selectedNode.file_path && (
                <GlassButton
                  size="sm"
                  className="w-full shrink-0"
                  onClick={() =>
                    navigate(
                      `/repositories/${selectedRepoId}?file=${encodeURIComponent(selectedNode.file_path)}`
                    )
                  }
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Source File
                </GlassButton>
              )}

              <div className="rounded-xl bg-[var(--cc-glass-bg-secondary)] border border-[var(--cc-glass-border)] p-3 space-y-2 text-xs">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-cc-muted">
                  Dependency Blast Radius
                </p>
                <div className="flex justify-between">
                  <span className="text-cc-text-secondary">Incoming Dependents</span>
                  <span className="font-mono font-bold text-[#FF9B35]">{selectedNode.in_degree}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-cc-text-secondary">Outgoing Imports</span>
                  <span className="font-mono font-bold text-[#D58D70]">{selectedNode.out_degree}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-cc-text-secondary">AST Symbols</span>
                  <span className="font-mono font-bold text-cc-text">{selectedNode.symbol_count}</span>
                </div>
              </div>

              {selectedNode.imports.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-cc-muted">
                    Imports ({selectedNode.imports.length})
                  </p>
                  <div className="space-y-1 max-h-40 overflow-y-auto">
                    {selectedNode.imports.map((imp, idx) => (
                      <p key={idx} className="text-[11px] font-mono text-cc-text-secondary truncate">
                        {imp}
                      </p>
                    ))}
                  </div>
                </div>
              )}

              {arch.api_endpoints.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-cc-muted">
                    API Endpoints ({arch.api_endpoints.length})
                  </p>
                  <div className="space-y-1 max-h-32 overflow-y-auto">
                    {arch.api_endpoints.slice(0, 12).map((ep, idx) => (
                      <div key={idx} className="text-[11px] font-mono text-cc-text-secondary truncate">
                        <span className="text-emerald-300">{ep.method}</span> {ep.path}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
          </div>
        </GlassCard>
      ) : (
        <EmptyState
          title="Select an indexed repository"
          description="Choose a repository whose indexing is complete to explore its full-screen architecture graph."
          icon={<Network className="w-6 h-6" />}
        />
      )}
    </div>
  );
};
