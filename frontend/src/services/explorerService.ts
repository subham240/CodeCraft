import { apiClient } from './apiClient';
import type { FileContentResponse, RepositoryFileItem, TreeNode } from '@/types';

export const explorerService = {
  async getTree(repoId: string): Promise<TreeNode[]> {
    const { data } = await apiClient.get<TreeNode[]>(`/api/repositories/${repoId}/tree`);
    return data;
  },

  async listFiles(repoId: string): Promise<RepositoryFileItem[]> {
    const { data } = await apiClient.get<RepositoryFileItem[]>(`/api/repositories/${repoId}/files`);
    return data;
  },

  async getFile(repoId: string, path: string): Promise<FileContentResponse> {
    const { data } = await apiClient.get<FileContentResponse>(`/api/repositories/${repoId}/file`, {
      params: { path },
    });
    return data;
  },

  async getImageBlobUrl(repoId: string, path: string): Promise<string> {
    const { data } = await apiClient.get<Blob>(`/api/repositories/${repoId}/image`, {
      params: { path },
      responseType: 'blob',
    });
    return URL.createObjectURL(data);
  },

  async getStatistics(repoId: string): Promise<Record<string, unknown>> {
    const { data } = await apiClient.get<Record<string, unknown>>(
      `/api/repositories/${repoId}/statistics`
    );
    return data;
  },
};
