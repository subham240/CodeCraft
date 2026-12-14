import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useLocation, useNavigate } from 'react-router-dom';
import { Bell, ChevronRight, FolderGit2, Maximize2, Menu, Minimize2, Search } from 'lucide-react';
import { ThemeToggle } from './ThemeToggle';
import { useRepos } from '@/context/RepoContext';
import { useAuth } from '@/context/AuthContext';

const ROUTE_META: Record<string, { section: string; title: string }> = {
  '/dashboard': { section: 'Main', title: 'Dashboard' },
  '/repositories': { section: 'Main', title: 'My Repositories' },
  '/mentor': { section: 'AI Tools', title: 'AI Mentor' },
  '/explorer': { section: 'AI Tools', title: 'Code Explorer' },
  '/search': { section: 'AI Tools', title: 'Natural Language Search' },
  '/execution-flow': { section: 'AI Tools', title: 'Execution Flow' },
  '/functions': { section: 'AI Tools', title: 'Function Explorer' },
  '/bugs': { section: 'Code Quality', title: 'Bug Analysis' },
  '/improvements': { section: 'Code Quality', title: 'Code Improvement' },
  '/documentation': { section: 'Code Quality', title: 'Documentation Generator' },
  '/architecture': { section: 'Code Quality', title: 'Architecture' },
  '/settings': { section: 'Workspace', title: 'Settings' },
};

interface GlassNavbarProps {
  onOpenMobileMenu: () => void;
  isFullScreen?: boolean;
  onToggleFullScreen?: () => void;
}

export const GlassNavbar: React.FC<GlassNavbarProps> = ({
  onOpenMobileMenu,
  isFullScreen = false,
  onToggleFullScreen,
}) => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { repositories, selectedRepoId, setSelectedRepoId } = useRepos();
  const { user, logout } = useAuth();
  const [globalQuery, setGlobalQuery] = useState('');
  const [showNotifs, setShowNotifs] = useState(false);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showNotifs) return;
    const handleOutside = (e: MouseEvent) => {
      if (notifContainerRef.current && !notifContainerRef.current.contains(e.target as Node)) {
        setShowNotifs(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowNotifs(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showNotifs]);

  const meta =
    ROUTE_META[pathname] ||
    (pathname.startsWith('/repositories/')
      ? { section: 'Repositories', title: 'Repository Workspace' }
      : { section: 'Workspace', title: 'CodeCraft' });

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalQuery.trim()) return;
    navigate(`/search?q=${encodeURIComponent(globalQuery.trim())}`);
  };

  return (
    <header className="h-12 border-b border-[var(--cc-glass-border)] bg-[var(--cc-bg-secondary)] px-3 sm:px-4 flex items-center justify-between gap-3 sticky top-0 z-30 shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className={
            isFullScreen
              ? 'p-1.5 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] text-cc-text hover:border-[#D58D70]/60 transition-colors'
              : 'lg:hidden p-1.5 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] text-cc-text'
          }
          aria-label={isFullScreen ? 'Show sidebar navigation' : 'Open menu'}
          title={isFullScreen ? 'Show sidebar navigation' : 'Open menu'}
        >
          <Menu className="w-4 h-4" />
        </button>

        {/* Breadcrumb + Current Page Title */}
        <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
          <span className="hidden sm:inline text-cc-muted">CodeCraft</span>
          <ChevronRight className="hidden sm:inline w-3.5 h-3.5 text-cc-muted shrink-0" />
          <span className="hidden md:inline text-cc-text-secondary">{meta.section}</span>
          <ChevronRight className="hidden md:inline w-3.5 h-3.5 text-cc-muted shrink-0" />
          <h1 className="font-display font-semibold text-cc-text truncate">{meta.title}</h1>
        </div>
      </div>

      <div className="flex items-center gap-2.5 flex-1 justify-end max-w-2xl">
        {/* Repository Selector */}
        {repositories.length > 0 && (
          <div className="hidden md:flex items-center gap-1.5 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] px-2.5 py-1.5 max-w-[220px]">
            <FolderGit2 className="w-3.5 h-3.5 text-[#FF9B35] shrink-0" />
            <select
              value={selectedRepoId || ''}
              onChange={(e) => setSelectedRepoId(e.target.value || null)}
              className="bg-transparent text-xs font-medium text-cc-text focus:outline-none truncate pr-1"
              aria-label="Active repository"
            >
              {repositories.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.full_name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Global Search */}
        <form onSubmit={handleGlobalSearch} className="relative flex-1 max-w-xs hidden sm:block">
          <Search className="w-3.5 h-3.5 text-cc-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={globalQuery}
            onChange={(e) => setGlobalQuery(e.target.value)}
            placeholder="Search code or ask AI..."
            className="w-full rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-input-bg)] pl-8 pr-3 py-1.5 text-xs text-cc-text placeholder:text-cc-muted focus:outline-none focus:border-[#FF9B35]/70"
          />
        </form>

        {/* Notifications */}
        <div className="relative" ref={notifContainerRef}>
          <button
            type="button"
            onClick={() => setShowNotifs((v) => !v)}
            className="p-2 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] hover:border-[#D58D70]/60 text-cc-text-secondary hover:text-cc-text relative transition-colors"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {repositories.some((r) => r.status === 'failed' || r.status === 'completed') && (
              <span className="w-2 h-2 rounded-full bg-[#FF9B35] absolute top-1.5 right-1.5" />
            )}
          </button>
          <AnimatePresence>
            {showNotifs && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.97 }}
                transition={{ duration: 0.16 }}
                className="absolute right-0 mt-2 w-72 cc-glass-panel rounded-xl p-3 z-40"
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-cc-text">Repository Updates</span>
                  <button
                    type="button"
                    onClick={() => setShowNotifs(false)}
                    className="text-[11px] text-cc-muted hover:text-cc-text"
                  >
                    Close
                  </button>
                </div>
                {repositories.length === 0 ? (
                  <p className="text-xs text-cc-muted py-2">No connected repositories yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-56 overflow-y-auto">
                    {repositories.slice(0, 5).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setSelectedRepoId(r.id);
                          setShowNotifs(false);
                          navigate(`/repositories/${r.id}`);
                        }}
                        className="w-full text-left rounded-lg px-2.5 py-2 hover:bg-[var(--cc-bg-elevated)] transition-colors"
                      >
                        <p className="text-xs font-medium text-cc-text truncate">{r.full_name}</p>
                        <p className="text-[11px] text-cc-muted truncate">
                          {r.status} · {r.current_stage_message || `${r.indexed_files} files`}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {onToggleFullScreen && (
          <button
            type="button"
            onClick={onToggleFullScreen}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] hover:border-[#FF9B35]/60 px-2.5 py-1.5 text-xs font-medium text-cc-text-secondary hover:text-cc-text transition-colors"
            aria-label={isFullScreen ? 'Exit full-screen tab' : 'Expand tab full screen'}
            title={isFullScreen ? 'Exit full screen (Esc)' : 'Expand tab full screen'}
          >
            {isFullScreen ? <Minimize2 className="w-3.5 h-3.5 text-[#FF9B35]" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{isFullScreen ? 'Exit Full Screen' : 'Full Screen'}</span>
          </button>
        )}

        <ThemeToggle compact />

        <button
          type="button"
          onClick={() => navigate('/settings')}
          className="hidden sm:inline-flex items-center gap-2 rounded-lg border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] hover:border-[#D58D70]/60 px-2.5 py-1.5 text-xs font-medium text-cc-text transition-colors"
          title="Account & Settings"
        >
          <span className="w-5 h-5 rounded bg-[#191715] border border-[#292522] text-[#FF9B35] flex items-center justify-center text-[10px] font-bold">
            {(user?.full_name || 'D')[0].toUpperCase()}
          </span>
          <span className="hidden xl:inline max-w-[100px] truncate">{user?.full_name}</span>
        </button>

        <button
          type="button"
          onClick={async () => {
            await logout();
            navigate('/login');
          }}
          className="lg:hidden text-xs text-cc-muted hover:text-rose-400 px-2 py-1"
        >
          Logout
        </button>
      </div>
    </header>
  );
};
