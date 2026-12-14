import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { repositoryService } from '@/services';
import { useAuth } from './AuthContext';
import { useAnalysisCache } from './AnalysisCacheContext';
import type { Repository } from '@/types';

interface RepoContextValue {
  repositories: Repository[];
  selectedRepoId: string | null;
  selectedRepo: Repository | null;
  loadingRepos: boolean;
  setSelectedRepoId: (id: string | null) => void;
  refreshRepositories: () => Promise<Repository[]>;
}

const RepoContext = createContext<RepoContextValue | undefined>(undefined);
const SELECTED_REPO_KEY = 'codecraft_selected_repo';

export const RepoProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const { clearCache } = useAnalysisCache();
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [selectedRepoId, setSelectedRepoIdState] = useState<string | null>(() =>
    localStorage.getItem(SELECTED_REPO_KEY)
  );
  const [loadingRepos, setLoadingRepos] = useState<boolean>(false);

  const setSelectedRepoId = useCallback((id: string | null) => {
    setSelectedRepoIdState(id);
    if (id) localStorage.setItem(SELECTED_REPO_KEY, id);
    else localStorage.removeItem(SELECTED_REPO_KEY);
  }, []);

  const refreshRepositories = useCallback(async () => {
    if (!isAuthenticated) {
      setRepositories([]);
      return [];
    }
    setLoadingRepos(true);
    try {
      const list = await repositoryService.list();
      setRepositories(list);
      for (const r of list) {
        if (['queued', 'cloning', 'parsing', 'embedding', 'indexing'].includes(r.status)) {
          clearCache(`execFlow:${r.id}`);
          clearCache(`execFlow:last:${r.id}`);
          clearCache(`bugs:report:${r.id}`);
          clearCache(`bugs:explain:${r.id}`);
          clearCache(`improvements:`);
          clearCache(`docs:`);
          clearCache(`fn:`);
          clearCache(`fileExplain:${r.id}`);
          clearCache(`search:`);
          clearCache(`arch:${r.id}`);
        }
      }
      if (list.length > 0) {
        const currentExists = selectedRepoId && list.some((r) => r.id === selectedRepoId);
        if (!currentExists) {
          setSelectedRepoId(list[0].id);
        }
      } else {
        setSelectedRepoId(null);
      }
      return list;
    } catch {
      return [];
    } finally {
      setLoadingRepos(false);
    }
  }, [isAuthenticated, selectedRepoId, setSelectedRepoId]);

  useEffect(() => {
    if (isAuthenticated) {
      void refreshRepositories();
    } else {
      setRepositories([]);
    }
  }, [isAuthenticated]);

  const selectedRepo = repositories.find((r) => r.id === selectedRepoId) || null;

  return (
    <RepoContext.Provider
      value={{
        repositories,
        selectedRepoId,
        selectedRepo,
        loadingRepos,
        setSelectedRepoId,
        refreshRepositories,
      }}
    >
      {children}
    </RepoContext.Provider>
  );
};

export function useRepos(): RepoContextValue {
  const ctx = useContext(RepoContext);
  if (!ctx) throw new Error('useRepos must be used within RepoProvider');
  return ctx;
}
