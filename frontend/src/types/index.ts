export interface User {
  id: string;
  full_name: string;
  email: string;
  is_active: boolean;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  expires_at: string;
  user: User;
}

export interface Repository {
  id: string;
  name: string;
  full_name: string;
  github_url: string;
  description?: string | null;
  default_branch: string;
  commit_sha?: string | null;
  status: 'pending' | 'queued' | 'cloning' | 'parsing' | 'embedding' | 'indexing' | 'completed' | 'cancelled' | 'failed';
  progress_percent: number;
  current_stage_message?: string | null;
  error_message?: string | null;
  primary_languages: Record<string, number>;
  frameworks: string[];
  databases: string[];
  entry_points: string[];
  api_endpoints: Array<{
    method: string;
    path: string;
    handler: string;
    file_path: string;
    line: number;
  }>;
  important_dependencies: string[];
  total_files: number;
  indexed_files: number;
  files_discovered?: number;
  files_parsed?: number;
  chunks_generated?: number;
  chunks_embedded?: number;
  text_chunks_embedded?: number;
  images_discovered?: number;
  images_selected?: number;
  image_embeddings_completed?: number;
  vectors_stored?: number;
  failed_chunks?: number;
  tokens_processed?: number;
  api_requests_count?: number;
  embedding_model?: string | null;
  embedding_dimensions?: number | null;
  processing_speed_items_per_sec?: number | null;
  indexing_duration_seconds?: number | null;
  cancel_requested?: boolean;
  total_functions: number;
  total_classes: number;
  total_lines: number;
  size_bytes: number;
  last_indexed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RepositoryStatus {
  id: string;
  name: string;
  commit_sha?: string | null;
  status: Repository['status'];
  progress_percent: number;
  current_stage_message?: string | null;
  error_message?: string | null;
  total_files: number;
  indexed_files: number;
  files_discovered?: number;
  files_parsed?: number;
  chunks_generated?: number;
  chunks_embedded?: number;
  text_chunks_embedded?: number;
  images_discovered?: number;
  images_selected?: number;
  image_embeddings_completed?: number;
  vectors_stored?: number;
  failed_chunks?: number;
  tokens_processed?: number;
  api_requests_count?: number;
  embedding_model?: string | null;
  embedding_dimensions?: number | null;
  processing_speed_items_per_sec?: number | null;
  indexing_duration_seconds?: number | null;
  cancel_requested?: boolean;
  total_functions: number;
  total_classes: number;
  last_indexed_at?: string | null;
}

export interface TreeNode {
  name: string;
  path: string;
  type: 'directory' | 'file';
  language?: string;
  size_bytes?: number;
  line_count?: number;
  children: TreeNode[];
}

export interface RepositoryFileItem {
  path: string;
  language: string;
  category: string;
  size_bytes: number;
  line_count: number;
  imports: string[];
  is_entry_point: boolean;
}

export interface FileSymbolItem {
  id: string;
  name: string;
  qualified_name: string;
  symbol_type: string;
  start_line: number;
  end_line: number;
  parameters: string[];
  return_type?: string | null;
  calls: string[];
}

export interface FileContentResponse {
  repository_id: string;
  path: string;
  language: string;
  line_count: number;
  size_bytes: number;
  content: string;
  imports: string[];
  symbols: FileSymbolItem[];
  related_files: string[];
}

export interface ActivityItem {
  id: string;
  repository_id?: string | null;
  event_type: string;
  title: string;
  detail?: string | null;
  status: string;
  created_at: string;
}

export interface DashboardSummary {
  total_repositories: number;
  indexed_files: number;
  analyzed_functions: number;
  ai_conversations: number;
  activity_series: Array<{ date: string; indexed_files: number; events: number }>;
  pipeline_stages: Record<string, number>;
  recent_repositories: Repository[];
  recent_activity: ActivityItem[];
}

export interface CitationItem {
  file_path: string;
  start_line: number;
  end_line: number;
  symbol_name?: string | null;
  symbol_type?: string | null;
  language?: string | null;
  snippet?: string | null;
  verified: boolean;
}

export interface ChatMessage {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: CitationItem[];
  model_used?: string | null;
  created_at: string;
}

export interface Conversation {
  id: string;
  repository_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  messages: ChatMessage[];
}

export interface ExplainResponse {
  repository_id: string;
  file_path: string;
  symbol_name?: string | null;
  explanation: string;
  citations: CitationItem[];
  related_symbols: Array<{
    name: string;
    file_path: string;
    start_line: number;
    end_line: number;
    relation: string;
  }>;
  model_used: string;
  token_usage?: Record<string, number> | null;
}

export interface SearchResultItem {
  file_path: string;
  source_type?: string;
  modality?: string;
  language: string;
  symbol_name: string;
  parent_symbol?: string;
  symbol_type: string;
  start_line: number;
  end_line: number;
  score: number;
  match_type: string;
  snippet: string;
  image_width?: number;
  image_height?: number;
  imports: string[];
}

export interface FunctionItem {
  id: string;
  file_path: string;
  language: string;
  name: string;
  qualified_name: string;
  symbol_type: string;
  start_line: number;
  end_line: number;
  parameters: string[];
  return_type?: string | null;
  calls: string[];
  called_by: Array<{ name: string; file_path: string; start_line: number }>;
  imports: string[];
  docstring?: string | null;
  source_code: string;
}

export interface ExecutionFlowResponse {
  repository_id: string;
  analysis_type: string;
  disclaimer: string;
  entry_points: Array<{ file_path: string; symbol: string; kind: string; line: number }>;
  call_paths: Array<{
    from_file: string;
    from_symbol: string;
    from_line: number;
    to_file: string;
    to_symbol: string;
    to_line: number;
    depth: number;
    chain: string[];
  }>;
  frontend_backend_flows: Array<{
    frontend_file: string;
    frontend_line: number;
    request_target: string;
    matched_backend_route?: { method: string; path: string; file_path: string; line: number } | null;
  }>;
  mermaid_diagram: string;
  ai_explanation?: string | null;
}

export interface BugFinding {
  id: string;
  title: string;
  severity: 'critical' | 'high' | 'medium' | 'low';
  confidence: 'confirmed' | 'potential';
  category: string;
  file_path: string;
  start_line: number;
  end_line: number;
  supporting_code: string;
  explanation: string;
  suggested_fix: string;
  source: string;
  created_at: string;
}

export interface BugAnalysisResponse {
  repository_id: string;
  total_findings: number;
  counts_by_severity: Record<string, number>;
  findings: BugFinding[];
  ai_review_used?: boolean | null;
  analysis_note?: string | null;
}

export interface ImprovementResponse {
  repository_id: string;
  file_path: string;
  symbol_name?: string | null;
  original_code: string;
  suggested_code: string;
  explanation: string;
  expected_benefit: string;
  potential_risks: string;
  duplication_notes: string[];
  model_used: string;
  token_usage?: Record<string, number> | null;
}

export interface DocumentationResponse {
  repository_id: string;
  doc_type: string;
  title: string;
  markdown: string;
  sources_used: string[];
  model_used: string;
  token_usage?: Record<string, number> | null;
}

export interface ArchitectureNodeData {
  id: string;
  label: string;
  file_path: string;
  layer: string;
  language: string;
  line_count: number;
  symbol_count: number;
  is_entry_point: boolean;
  in_degree: number;
  out_degree: number;
  imports: string[];
  position: { x: number; y: number };
}

export interface ArchitectureResponse {
  repository_id: string;
  repository_name: string;
  nodes: ArchitectureNodeData[];
  edges: Array<{ id: string; source: string; target: string; type: string; label: string }>;
  modules: Record<string, string[]>;
  api_endpoints: Array<{ method: string; path: string; handler: string; file_path: string; line: number }>;
  databases: string[];
  frameworks: string[];
  entry_points: string[];
  important_dependencies: string[];
  metrics: Record<string, number>;
}

export interface UserSettingsData {
  theme: 'dark' | 'light';
  auto_indexing: boolean;
  retrieval_top_k: number;
  nvidia_temperature: number;
  nvidia_max_tokens: number;
  nvidia_enable_thinking: boolean;
  max_repo_size_mb: number;
  max_repo_files: number;
  nvidia_model: string;
  nvidia_base_url: string;
  nvidia_configured: boolean;
  nvidia_api_key_masked?: string | null;
  max_prompt_tokens?: number;
  max_output_tokens_cap?: number;
  session_token_budget?: number;
  session_tokens_used?: number;
  embedding_provider: string;
  embedding_model: string;
  embedding_dimensions: number;
  embedding_configured: boolean;
  embedding_api_key_masked?: string | null;
  using_shared_embedding_key?: boolean;
  app_version: string;
}

export interface ApiKeyUpdatePayload {
  nvidia_api_key?: string;
  nvidia_embedding_api_key?: string;
  use_same_key_for_embeddings: boolean;
  verify_key: boolean;
  reset_session_usage?: boolean;
}

export interface ApiKeyUpdateResult {
  updated: boolean;
  verified: boolean;
  verification_detail: string;
  nvidia_configured: boolean;
  embedding_configured: boolean;
  nvidia_api_key_masked?: string | null;
  embedding_api_key_masked?: string | null;
  using_shared_embedding_key: boolean;
  services: HealthServicesResponse;
}

export interface ApiUsageRecordItem {
  id: string;
  service: string;
  model: string;
  operation: string;
  requests_count: number;
  prompt_tokens: number;
  completion_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  status: string;
  created_at: string;
}

export interface ApiUsageSummary {
  chat_model: string;
  embedding_model: string;
  nvidia_configured: boolean;
  embedding_configured: boolean;
  nvidia_api_key_masked?: string | null;
  embedding_api_key_masked?: string | null;
  using_shared_embedding_key: boolean;
  limits: {
    max_prompt_tokens: number;
    user_max_output_tokens: number;
    max_output_tokens_cap: number;
    session_token_budget: number;
    retrieval_top_k: number;
    max_context_chars: number;
    embedding_max_input_tokens: number;
    embedding_batch_size: number;
    embedding_dimensions: number;
    max_repo_size_mb: number;
    max_repo_files: number;
  };
  session_llm: {
    requests: number;
    prompt_tokens: number;
    completion_tokens: number;
    reasoning_tokens: number;
    total_tokens: number;
    remaining_tokens: number;
    usage_percent: number;
  };
  persistent_llm: {
    requests: number;
    prompt_tokens: number;
    completion_tokens: number;
    reasoning_tokens: number;
    total_tokens: number;
  };
  embeddings: {
    total_requests: number;
    total_tokens: number;
    total_vectors_stored: number;
    repositories_indexed: number;
  };
  recent_events: ApiUsageRecordItem[];
  last_error?: string | null;
}

export interface ServiceStatusItem {
  name: string;
  status: 'online' | 'degraded' | 'offline' | 'unconfigured';
  detail: string;
}

export interface HealthServicesResponse {
  overall_status: string;
  services: ServiceStatusItem[];
  checked_at: string;
}

export function isRepoUsable(
  repo?: Pick<Repository, 'status' | 'vectors_stored' | 'indexed_files'> | null
): boolean {
  if (!repo) return false;
  if (repo.status === 'completed') return true;
  return (
    (repo.status === 'failed' || repo.status === 'cancelled') &&
    ((repo.vectors_stored ?? 0) > 0 || repo.indexed_files > 0)
  );
}
