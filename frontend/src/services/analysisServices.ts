import { apiClient } from './apiClient';
import type {
  ApiKeyUpdatePayload,
  ApiKeyUpdateResult,
  ApiUsageSummary,
  ArchitectureResponse,
  BugAnalysisResponse,
  DocumentationResponse,
  ExecutionFlowResponse,
  FunctionItem,
  HealthServicesResponse,
  ImprovementResponse,
  SearchResultItem,
  UserSettingsData,
} from '@/types';

export const functionService = {
  async list(
    repoId: string,
    params?: { search?: string; language?: string; file_path?: string; symbol_type?: string }
  ): Promise<FunctionItem[]> {
    const { data } = await apiClient.get<FunctionItem[]>(`/api/functions/${repoId}`, { params });
    return data;
  },
};

export const executionFlowService = {
  async analyze(
    repoId: string,
    payload: { entry_symbol?: string; file_path?: string; max_depth?: number; include_ai_summary?: boolean }
  ): Promise<ExecutionFlowResponse> {
    const { data } = await apiClient.post<ExecutionFlowResponse>(`/api/execution-flow/${repoId}`, payload);
    return data;
  },
};

export const searchService = {
  async query(
    repoId: string,
    payload: {
      query: string;
      top_k?: number;
      language?: string;
      symbol_type?: string;
      mode?: 'hybrid' | 'semantic' | 'keyword';
      source_filter?: 'all' | 'code' | 'documentation' | 'images';
    }
  ): Promise<{ repository_id: string; query: string; total_results: number; results: SearchResultItem[] }> {
    const { data } = await apiClient.post(`/api/search/${repoId}`, payload);
    return data;
  },
};

export const bugService = {
  async analyze(repoId: string, include_ai_review = true): Promise<BugAnalysisResponse> {
    const { data } = await apiClient.post<BugAnalysisResponse>(`/api/bugs/analyze/${repoId}`, {
      include_ai_review,
      max_files: 25,
    });
    return data;
  },

  async getFindings(repoId: string): Promise<BugAnalysisResponse> {
    const { data } = await apiClient.get<BugAnalysisResponse>(`/api/bugs/${repoId}/findings`);
    return data;
  },
};

export const improvementService = {
  async analyze(
    repoId: string,
    payload: { file_path: string; symbol_name?: string; focus: 'general' | 'performance' | 'readability' | 'error_handling' | 'security' }
  ): Promise<ImprovementResponse> {
    const { data } = await apiClient.post<ImprovementResponse>(`/api/improvements/${repoId}`, payload);
    return data;
  },
};

export const documentationService = {
  async generate(
    repoId: string,
    payload: { doc_type: string; target_path?: string; target_symbol?: string }
  ): Promise<DocumentationResponse> {
    const { data } = await apiClient.post<DocumentationResponse>(`/api/documentation/${repoId}`, payload);
    return data;
  },
};

export const architectureService = {
  async getGraph(repoId: string): Promise<ArchitectureResponse> {
    const { data } = await apiClient.get<ArchitectureResponse>(`/api/architecture/${repoId}`);
    return data;
  },
};

export const settingsService = {
  async getSettings(): Promise<UserSettingsData> {
    const { data } = await apiClient.get<UserSettingsData>('/api/settings');
    return data;
  },

  async updateSettings(payload: Partial<UserSettingsData>): Promise<UserSettingsData> {
    const { data } = await apiClient.put<UserSettingsData>('/api/settings', payload);
    return data;
  },

  async getServicesHealth(refresh = false): Promise<HealthServicesResponse> {
    const { data } = await apiClient.get<HealthServicesResponse>('/api/health/services', {
      params: refresh ? { refresh: true } : undefined,
    });
    return data;
  },

  async getUsageSummary(): Promise<ApiUsageSummary> {
    const { data } = await apiClient.get<ApiUsageSummary>('/api/usage/summary');
    return data;
  },

  async resetSessionUsage(): Promise<ApiUsageSummary> {
    const { data } = await apiClient.post<ApiUsageSummary>('/api/usage/reset-session');
    return data;
  },

  async updateApiKey(payload: ApiKeyUpdatePayload): Promise<ApiKeyUpdateResult> {
    const { data } = await apiClient.put<ApiKeyUpdateResult>('/api/settings/api-key', payload);
    return data;
  },
};
