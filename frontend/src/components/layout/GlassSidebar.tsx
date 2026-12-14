import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  Bug,
  ChevronLeft,
  ChevronRight,
  Code2,
  FileText,
  FolderGit2,
  GitBranch,
  Home,
  LogOut,
  Network,
  Search,
  Settings,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { CodeCraftLogo } from '@/components/ui/CodeCraftLogo';
import { StatusIndicator, cn } from '@/components/ui/GlassPrimitives';
import { useAuth } from '@/context/AuthContext';
import { useRepos } from '@/context/RepoContext';

interface GlassSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_GROUPS = [
  {
    title: 'MAIN',
    items: [
      { to: '/dashboard', label: 'Dashboard', icon: Home },
      { to: '/repositories', label: 'My Repositories', icon: FolderGit2 },
    ],
  },
  {
    title: 'AI TOOLS',
    items: [
      { to: '/mentor', label: 'AI Mentor', icon: Bot },
      { to: '/explorer', label: 'Code Explorer', icon: Code2 },
      { to: '/search', label: 'Natural Language Search', icon: Search },
      { to: '/execution-flow', label: 'Execution Flow', icon: Activity },
      { to: '/functions', label: 'Function Explorer', icon: Sparkles },
    ],
  },
  {
    title: 'CODE QUALITY',
    items: [
      { to: '/bugs', label: 'Bug Analysis', icon: Bug },
      { to: '/improvements', label: 'Code Improvement', icon: Wand2 },
      { to: '/documentation', label: 'Documentation Generator', icon: FileText },
      { to: '/architecture', label: 'Architecture', icon: Network },
    ],
  },
];

export const GlassSidebar: React.FC<GlassSidebarProps> = ({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const { user, logout } = useAuth();
  const { repositories, setSelectedRepoId } = useRepos();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const initials = (user?.full_name || 'Dev')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const sidebarContent = (
    <aside
      className={cn(
        'h-full flex flex-col justify-between bg-[var(--cc-sidebar-bg)] border-r border-[var(--cc-glass-border)] transition-all duration-200 overflow-hidden select-none',
        collapsed ? 'w-[74px]' : 'w-[248px]'
      )}
    >
      {/* Top logo & collapse toggle */}
      <div className="flex flex-col min-h-0 flex-1">
        <div className="h-12 px-3.5 border-b border-[var(--cc-glass-border)] flex items-center justify-between gap-2 shrink-0">
          <NavLink to="/" className="truncate" onClick={onCloseMobile}>
            <CodeCraftLogo size="sm" showText={!collapsed} />
          </NavLink>
          <button
            type="button"
            onClick={onToggleCollapse}
            className="hidden lg:flex p-1.5 rounded-lg text-cc-text-secondary hover:text-cc-text hover:bg-[var(--cc-bg-elevated)] transition-colors"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden p-1.5 rounded-lg text-cc-text-secondary hover:text-cc-text"
            aria-label="Close navigation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-3 py-3.5 space-y-5">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-cc-muted">
                  {group.title}
                </p>
              )}
              <div className="space-y-0.5">
                {group.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    onClick={onCloseMobile}
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors',
                        collapsed && 'justify-center px-0',
                        isActive
                          ? 'bg-[#D58D70] text-[#080807] font-semibold'
                          : 'text-cc-text-secondary hover:text-cc-text hover:bg-[var(--cc-bg-elevated)] font-medium'
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon
                          className={cn(
                            'w-4 h-4 shrink-0',
                            isActive ? 'text-[#080807]' : 'text-[#B98772]'
                          )}
                        />
                        {!collapsed && <span className="truncate">{label}</span>}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}

          {/* Compact Connected Repositories Shortcut */}
          {!collapsed && repositories.length > 0 && (
            <div className="pt-3 border-t border-[var(--cc-glass-border)] space-y-1">
              <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-cc-muted">
                RECENT REPOS
              </p>
              {repositories.slice(0, 3).map((repo) => (
                <button
                  key={repo.id}
                  type="button"
                  onClick={() => {
                    setSelectedRepoId(repo.id);
                    navigate(`/repositories/${repo.id}`);
                    onCloseMobile();
                  }}
                  className="w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-cc-text-secondary hover:text-cc-text hover:bg-[var(--cc-bg-elevated)] transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <GitBranch className="w-3.5 h-3.5 text-[#FF9B35] shrink-0" />
                    <span className="truncate font-medium">{repo.name}</span>
                  </span>
                  <StatusIndicator status={repo.status} label="" />
                </button>
              ))}
            </div>
          )}
        </nav>
      </div>

      {/* Bottom Settings, User Profile & Logout */}
      <div className="p-3 border-t border-[var(--cc-glass-border)] space-y-2">
        <NavLink
          to="/settings"
          onClick={onCloseMobile}
          title={collapsed ? 'Settings' : undefined}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] transition-colors',
              collapsed && 'justify-center px-0',
              isActive
                ? 'bg-[#D58D70] text-[#080807] font-semibold'
                : 'text-cc-text-secondary hover:text-cc-text hover:bg-[var(--cc-bg-elevated)] font-medium'
            )
          }
        >
          {({ isActive }) => (
            <>
              <Settings className={cn('w-4 h-4 shrink-0', isActive ? 'text-[#080807]' : 'text-[#B98772]')} />
              {!collapsed && <span className="truncate">Settings</span>}
            </>
          )}
        </NavLink>

        <div
          className={cn(
            'rounded-xl border border-[var(--cc-glass-border)] bg-[var(--cc-glass-bg)] p-2 flex items-center justify-between gap-2',
            collapsed && 'justify-center p-1.5'
          )}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--cc-bg-elevated)] border border-[var(--cc-glass-border)] flex items-center justify-center text-xs font-bold text-[#FF9B35] shrink-0">
              {initials}
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-xs font-semibold text-cc-text truncate">{user?.full_name || 'Developer'}</p>
                <p className="text-[10px] text-cc-muted truncate">{user?.email}</p>
              </div>
            )}
          </div>
          {!collapsed && (
            <button
              type="button"
              onClick={handleLogout}
              title="Log out"
              className="p-1.5 rounded-lg text-cc-text-secondary hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:block h-screen sticky top-0 shrink-0">{sidebarContent}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-black/75">
          <div className="h-full">{sidebarContent}</div>
          <div className="flex-1" onClick={onCloseMobile} />
        </div>
      )}
    </>
  );
};
