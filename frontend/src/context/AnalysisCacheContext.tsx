import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { useAuth } from './AuthContext';

interface AnalysisCacheContextValue {
  getCached: <T>(key: string) => T | undefined;
  setCached: <T>(key: string, value: T) => void;
  clearCache: (keyPrefix?: string) => void;
}

const AnalysisCacheContext = createContext<AnalysisCacheContextValue | null>(null);

export const AnalysisCacheProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const storeRef = useRef<Map<string, unknown>>(new Map());
  const scopePrefix = user?.id ? `${user.id}:` : 'anon:';

  useEffect(() => {
    // Wipe cached results cleanly when logging out or changing users
    if (!isAuthenticated) {
      storeRef.current.clear();
    }
  }, [isAuthenticated, user?.id]);

  const getCached = useCallback(
    <T,>(key: string): T | undefined => {
      return storeRef.current.get(`${scopePrefix}${key}`) as T | undefined;
    },
    [scopePrefix]
  );

  const setCached = useCallback(
    <T,>(key: string, value: T) => {
      storeRef.current.set(`${scopePrefix}${key}`, value);
    },
    [scopePrefix]
  );

  const clearCache = useCallback(
    (keyPrefix?: string) => {
      if (!keyPrefix) {
        storeRef.current.clear();
        return;
      }
      const target = `${scopePrefix}${keyPrefix}`;
      for (const k of Array.from(storeRef.current.keys())) {
        if (k.startsWith(target)) {
          storeRef.current.delete(k);
        }
      }
    },
    [scopePrefix]
  );

  const value = useMemo(
    () => ({ getCached, setCached, clearCache }),
    [getCached, setCached, clearCache]
  );

  return (
    <AnalysisCacheContext.Provider value={value}>
      {children}
    </AnalysisCacheContext.Provider>
  );
};

export function useAnalysisCache(): AnalysisCacheContextValue {
  const ctx = useContext(AnalysisCacheContext);
  if (ctx) return ctx;
  // Safe fallback for isolated component tests rendered without AnalysisCacheProvider
  return {
    getCached: () => undefined,
    setCached: () => {},
    clearCache: () => {},
  };
}
