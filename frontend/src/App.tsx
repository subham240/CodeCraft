import React, { Suspense, lazy } from 'react';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ProtectedRoute } from '@/components/layout/ProtectedRoute';
import { LoadingState } from '@/components/ui/GlassPrimitives';
import { AuthProvider } from '@/context/AuthContext';
import { AnalysisCacheProvider } from '@/context/AnalysisCacheContext';
import { RepoProvider } from '@/context/RepoContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { AppShellLayout } from '@/layouts/AppShellLayout';
import { ForgotPasswordPage } from '@/pages/ForgotPasswordPage';
import { LoginPage } from '@/pages/LoginPage';
import { SignupPage } from '@/pages/SignupPage';

const LandingPage = lazy(() => import('@/pages/LandingPage').then((m) => ({ default: m.LandingPage })));
const DashboardPage = lazy(() => import('@/pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const RepositoriesPage = lazy(() => import('@/pages/RepositoriesPage').then((m) => ({ default: m.RepositoriesPage })));
const WorkspacePage = lazy(() => import('@/pages/WorkspacePage').then((m) => ({ default: m.WorkspacePage })));
const MentorPage = lazy(() => import('@/pages/MentorPage').then((m) => ({ default: m.MentorPage })));
const CodeExplorerPage = lazy(() => import('@/pages/CodeExplorerPage').then((m) => ({ default: m.CodeExplorerPage })));
const FunctionExplorerPage = lazy(() => import('@/pages/FunctionExplorerPage').then((m) => ({ default: m.FunctionExplorerPage })));
const ExecutionFlowPage = lazy(() => import('@/pages/ExecutionFlowPage').then((m) => ({ default: m.ExecutionFlowPage })));
const SearchPage = lazy(() => import('@/pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const BugsPage = lazy(() => import('@/pages/BugsPage').then((m) => ({ default: m.BugsPage })));
const ImprovementsPage = lazy(() => import('@/pages/ImprovementsPage').then((m) => ({ default: m.ImprovementsPage })));
const DocumentationPage = lazy(() => import('@/pages/DocumentationPage').then((m) => ({ default: m.DocumentationPage })));
const ArchitecturePage = lazy(() => import('@/pages/ArchitecturePage').then((m) => ({ default: m.ArchitecturePage })));
const SettingsPage = lazy(() => import('@/pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

export const App: React.FC = () => (
  <MotionConfig reducedMotion="user">
    <ThemeProvider>
      <AuthProvider>
        <AnalysisCacheProvider>
          <RepoProvider>
            <BrowserRouter>
            <Suspense fallback={<LoadingState message="Loading CodeCraft module..." />}>
              <Routes>
                <Route path="/" element={<LandingPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/signup" element={<SignupPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />

                <Route
                  element={
                    <ProtectedRoute>
                      <AppShellLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route path="/dashboard" element={<DashboardPage />} />
                  <Route path="/repositories" element={<RepositoriesPage />} />
                  <Route path="/repositories/:repoId" element={<WorkspacePage />} />
                  <Route path="/mentor" element={<MentorPage />} />
                  <Route path="/explorer" element={<CodeExplorerPage />} />
                  <Route path="/functions" element={<FunctionExplorerPage />} />
                  <Route path="/execution-flow" element={<ExecutionFlowPage />} />
                  <Route path="/search" element={<SearchPage />} />
                  <Route path="/bugs" element={<BugsPage />} />
                  <Route path="/improvements" element={<ImprovementsPage />} />
                  <Route path="/documentation" element={<DocumentationPage />} />
                  <Route path="/architecture" element={<ArchitecturePage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                </Route>

                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </RepoProvider>
        </AnalysisCacheProvider>
      </AuthProvider>
    </ThemeProvider>
  </MotionConfig>
);

export default App;
