from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class SearchRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=1000)
    top_k: int = Field(default=12, ge=1, le=40)
    language: Optional[str] = None
    symbol_type: Optional[str] = None
    mode: str = Field(default="hybrid", pattern="^(hybrid|semantic|keyword)$")
    source_filter: str = Field(default="all", pattern="^(all|code|documentation|images)$")


class SearchResultItem(BaseModel):
    file_path: str
    source_type: str = "code"
    modality: str = "text"
    language: str
    symbol_name: str
    parent_symbol: str = ""
    symbol_type: str
    start_line: int
    end_line: int
    score: float
    match_type: str
    snippet: str
    image_width: int = 0
    image_height: int = 0
    imports: List[str] = Field(default_factory=list)


class SearchResponse(BaseModel):
    repository_id: str
    query: str
    total_results: int
    results: List[SearchResultItem] = Field(default_factory=list)


class FunctionItem(BaseModel):
    id: str
    file_path: str
    language: str
    name: str
    qualified_name: str
    symbol_type: str
    start_line: int
    end_line: int
    parameters: List[str] = Field(default_factory=list)
    return_type: Optional[str] = None
    calls: List[str] = Field(default_factory=list)
    called_by: List[Dict[str, Any]] = Field(default_factory=list)
    imports: List[str] = Field(default_factory=list)
    docstring: Optional[str] = None
    source_code: str


class ExecutionFlowRequest(BaseModel):
    entry_symbol: Optional[str] = None
    file_path: Optional[str] = None
    max_depth: int = Field(default=4, ge=1, le=8)
    include_ai_summary: bool = True


class ExecutionFlowResponse(BaseModel):
    repository_id: str
    analysis_type: str = "statically_inferred"
    disclaimer: str
    entry_points: List[Dict[str, Any]] = Field(default_factory=list)
    call_paths: List[Dict[str, Any]] = Field(default_factory=list)
    frontend_backend_flows: List[Dict[str, Any]] = Field(default_factory=list)
    mermaid_diagram: str
    ai_explanation: Optional[str] = None


class BugFindingItem(BaseModel):
    id: str
    title: str
    severity: str
    confidence: str
    category: str
    file_path: str
    start_line: int
    end_line: int
    supporting_code: str
    explanation: str
    suggested_fix: str
    source: str
    created_at: datetime

    model_config = {"from_attributes": True}


class BugAnalyzeRequest(BaseModel):
    include_ai_review: bool = True
    max_files: int = Field(default=25, ge=1, le=100)


class BugAnalysisResponse(BaseModel):
    repository_id: str
    total_findings: int
    counts_by_severity: Dict[str, int]
    findings: List[BugFindingItem]
    ai_review_used: Optional[bool] = None
    analysis_note: Optional[str] = None


class ImprovementRequest(BaseModel):
    file_path: str = Field(..., min_length=1, max_length=600)
    symbol_name: Optional[str] = None
    focus: str = Field(default="general", pattern="^(general|performance|readability|error_handling|security)$")


class ImprovementResponse(BaseModel):
    repository_id: str
    file_path: str
    symbol_name: Optional[str] = None
    original_code: str
    suggested_code: str
    explanation: str
    expected_benefit: str
    potential_risks: str
    duplication_notes: List[str] = Field(default_factory=list)
    model_used: str
    token_usage: Optional[Dict[str, int]] = None


class DocumentationRequest(BaseModel):
    doc_type: str = Field(
        default="readme",
        pattern="^(readme|overview|installation|api|module|function|architecture|setup)$",
    )
    target_path: Optional[str] = None
    target_symbol: Optional[str] = None


class DocumentationResponse(BaseModel):
    repository_id: str
    doc_type: str
    title: str
    markdown: str
    sources_used: List[str] = Field(default_factory=list)
    model_used: str
    token_usage: Optional[Dict[str, int]] = None


class ArchitectureResponse(BaseModel):
    repository_id: str
    repository_name: str
    nodes: List[Dict[str, Any]]
    edges: List[Dict[str, Any]]
    modules: Dict[str, List[str]]
    api_endpoints: List[Dict[str, Any]]
    databases: List[str]
    frameworks: List[str]
    entry_points: List[str]
    important_dependencies: List[str]
    metrics: Dict[str, Any]


class SettingsResponse(BaseModel):
    theme: str
    auto_indexing: bool
    retrieval_top_k: int
    nvidia_temperature: float
    nvidia_max_tokens: int
    nvidia_enable_thinking: bool
    max_repo_size_mb: int
    max_repo_files: int
    nvidia_model: str
    nvidia_base_url: str
    nvidia_configured: bool
    nvidia_api_key_masked: Optional[str] = None
    max_prompt_tokens: int
    max_output_tokens_cap: int
    session_token_budget: int
    session_tokens_used: int
    embedding_provider: str
    embedding_model: str
    embedding_dimensions: int
    embedding_configured: bool
    embedding_api_key_masked: Optional[str] = None
    using_shared_embedding_key: bool = True
    app_version: str


class SettingsUpdateRequest(BaseModel):
    theme: Optional[str] = Field(default=None, pattern="^(dark|light)$")
    auto_indexing: Optional[bool] = None
    retrieval_top_k: Optional[int] = Field(default=None, ge=1, le=20)
    nvidia_temperature: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    nvidia_max_tokens: Optional[int] = Field(default=None, ge=128, le=4096)
    nvidia_enable_thinking: Optional[bool] = None
    max_repo_size_mb: Optional[int] = Field(default=None, ge=5, le=500)
    max_repo_files: Optional[int] = Field(default=None, ge=50, le=10000)


class ServiceStatusItem(BaseModel):
    name: str
    status: str  # "online" | "degraded" | "offline" | "unconfigured"
    detail: str


class HealthServicesResponse(BaseModel):
    overall_status: str
    services: List[ServiceStatusItem]
    checked_at: datetime


class ApiKeyUpdateRequest(BaseModel):
    nvidia_api_key: Optional[str] = Field(default=None, max_length=256)
    nvidia_embedding_api_key: Optional[str] = Field(default=None, max_length=256)
    use_same_key_for_embeddings: bool = True
    verify_key: bool = True
    reset_session_usage: bool = False


class ApiKeyUpdateResponse(BaseModel):
    updated: bool
    verified: bool
    verification_detail: str
    nvidia_configured: bool
    embedding_configured: bool
    nvidia_api_key_masked: Optional[str] = None
    embedding_api_key_masked: Optional[str] = None
    using_shared_embedding_key: bool = True
    services: HealthServicesResponse


class ApiUsageRecordItem(BaseModel):
    id: str
    service: str
    model: str
    operation: str
    requests_count: int
    prompt_tokens: int
    completion_tokens: int
    reasoning_tokens: int
    total_tokens: int
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class ApiUsageSummaryResponse(BaseModel):
    chat_model: str
    embedding_model: str
    nvidia_configured: bool
    embedding_configured: bool
    nvidia_api_key_masked: Optional[str] = None
    embedding_api_key_masked: Optional[str] = None
    using_shared_embedding_key: bool = True
    limits: Dict[str, int]
    session_llm: Dict[str, Any]
    persistent_llm: Dict[str, int]
    embeddings: Dict[str, int]
    recent_events: List[ApiUsageRecordItem] = Field(default_factory=list)
    last_error: Optional[str] = None
