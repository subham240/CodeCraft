import { apiClient } from './apiClient';
import type { DashboardSummary, Repository, RepositoryStatus } from '@/types';

export const repositoryService = {
  async getDashboardSummary(): Promise<DashboardSummary> {
    const { data } = await apiClient.get<DashboardSummary>('/api/repositories/dashboard/summary');
    return data;
  },

  async list(): Promise<Repository[]> {
    const { data } = await apiClient.get<Repository[]>('/api/repositories');
    return data;
  },

  async get(repoId: string): Promise<Repository> {
    const { data } = await apiClient.get<Repository>(`/api/repositories/${repoId}`);
    return data;
  },

  async connect(github_url: string, auto_index = true): Promise<Repository> {
    const { data } = await apiClient.post<Repository>('/api/repositories/connect', {
      github_url,
      auto_index,
    });
    return data;
  },

  async triggerIndex(repoId: string): Promise<RepositoryStatus> {
    const { data } = await apiClient.post<RepositoryStatus>(`/api/repositories/${repoId}/index`);
    return data;
  },

  async cancelIndex(repoId: string): Promise<RepositoryStatus> {
    const { data } = await apiClient.post<RepositoryStatus>(`/api/repositories/${repoId}/cancel`);
    return data;
  },

  async getStatus(repoId: string): Promise<RepositoryStatus> {
    const { data } = await apiClient.get<RepositoryStatus>(`/api/repositories/${repoId}/status`);
    return data;
  },

  async remove(repoId: string): Promise<{ message: string }> {
    const { data } = await apiClient.delete<{ message: string }>(`/api/repositories/${repoId}`);
    return data;
  },
};
