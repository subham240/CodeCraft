import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { GlassSidebar } from '@/components/layout/GlassSidebar';
import { GlassNavbar } from '@/components/layout/GlassNavbar';
import { PageTransition } from '@/components/motion';

export const AppShellLayout: React.FC = () => {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isFullScreen, setIsFullScreen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    if (!isFullScreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        setIsFullScreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullScreen]);

  return (
    <div className="min-h-screen w-full bg-cc-bg text-cc-text flex">
      {!isFullScreen && (
        <GlassSidebar
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed((v) => !v)}
          mobileOpen={mobileOpen}
          onCloseMobile={() => setMobileOpen(false)}
        />
      )}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen bg-cc-bg">
        <GlassNavbar
          onOpenMobileMenu={() => {
            if (isFullScreen) {
              setIsFullScreen(false);
            } else {
              setMobileOpen(true);
            }
          }}
          isFullScreen={isFullScreen}
          onToggleFullScreen={() => setIsFullScreen((v) => !v)}
        />
        <main className="flex-1 min-w-0 min-h-0 flex flex-col p-3 sm:p-4">
          <PageTransition routeKey={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>
    </div>
  );
};
