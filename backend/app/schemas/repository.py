from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class ConnectRepositoryRequest(BaseModel):
    github_url: str = Field(..., min_length=10, max_length=500)
    auto_index: bool = True


class RepositoryResponse(BaseModel):
    id: str
    name: str
    full_name: str
    github_url: str
    description: Optional[str] = None
    default_branch: str
    commit_sha: Optional[str] = None
    status: str
    progress_percent: int
    current_stage_message: Optional[str] = None
    error_message: Optional[str] = None
    primary_languages: Dict[str, Any] = Field(default_factory=dict)
    frameworks: List[str] = Field(default_factory=list)
    databases: List[str] = Field(default_factory=list)
    entry_points: List[str] = Field(default_factory=list)
    api_endpoints: List[Dict[str, Any]] = Field(default_factory=list)
    important_dependencies: List[str] = Field(default_factory=list)
    total_files: int = 0
    indexed_files: int = 0
    files_discovered: int = 0
    files_parsed: int = 0
    chunks_generated: int = 0
    chunks_embedded: int = 0
    text_chunks_embedded: int = 0
    images_discovered: int = 0
    images_selected: int = 0
    image_embeddings_completed: int = 0
    vectors_stored: int = 0
    failed_chunks: int = 0
    tokens_processed: int = 0
    api_requests_count: int = 0
    embedding_model: Optional[str] = None
    embedding_dimensions: Optional[int] = None
    processing_speed_items_per_sec: Optional[float] = None
    indexing_duration_seconds: Optional[float] = None
    cancel_requested: bool = False
    total_functions: int = 0
    total_classes: int = 0
    total_lines: int = 0
    size_bytes: int = 0
    last_indexed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class RepositoryStatusResponse(BaseModel):
    id: str
    name: str
    commit_sha: Optional[str] = None
    status: str
    progress_percent: int
    current_stage_message: Optional[str] = None
    error_message: Optional[str] = None
    total_files: int = 0
    indexed_files: int = 0
    files_discovered: int = 0
    files_parsed: int = 0
    chunks_generated: int = 0
    chunks_embedded: int = 0
    text_chunks_embedded: int = 0
    images_discovered: int = 0
    images_selected: int = 0
    image_embeddings_completed: int = 0
    vectors_stored: int = 0
    failed_chunks: int = 0
    tokens_processed: int = 0
    api_requests_count: int = 0
    embedding_model: Optional[str] = None
    embedding_dimensions: Optional[int] = None
    processing_speed_items_per_sec: Optional[float] = None
    indexing_duration_seconds: Optional[float] = None
    cancel_requested: bool = False
    total_functions: int = 0
    total_classes: int = 0
    last_indexed_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


class TreeNode(BaseModel):
    name: str
    path: str
    type: str  # "directory" | "file"
    language: Optional[str] = None
    size_bytes: Optional[int] = None
    line_count: Optional[int] = None
    children: List["TreeNode"] = Field(default_factory=list)


TreeNode.model_rebuild()


class RepositoryFileItem(BaseModel):
    path: str
    language: str
    category: str
    size_bytes: int
    line_count: int
    imports: List[str] = Field(default_factory=list)
    is_entry_point: bool = False


class FileContentResponse(BaseModel):
    repository_id: str
    path: str
    language: str
    line_count: int
    size_bytes: int
    content: str
    imports: List[str] = Field(default_factory=list)
    symbols: List[Dict[str, Any]] = Field(default_factory=list)
    related_files: List[str] = Field(default_factory=list)


class RepositoryStatisticsResponse(BaseModel):
    repository_id: str
    name: str
    status: str
    total_files: int
    indexed_files: int
    total_functions: int
    total_classes: int
    total_lines: int
    size_bytes: int
    primary_languages: Dict[str, Any] = Field(default_factory=dict)
    frameworks: List[str] = Field(default_factory=list)
    databases: List[str] = Field(default_factory=list)
    entry_points: List[str] = Field(default_factory=list)
    api_endpoints: List[Dict[str, Any]] = Field(default_factory=list)
    important_dependencies: List[str] = Field(default_factory=list)


class ActivityItem(BaseModel):
    id: str
    repository_id: Optional[str] = None
    event_type: str
    title: str
    detail: Optional[str] = None
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


class DashboardSummaryResponse(BaseModel):
    total_repositories: int
    indexed_files: int
    analyzed_functions: int
    ai_conversations: int
    activity_series: List[Dict[str, Any]] = Field(default_factory=list)
    pipeline_stages: Dict[str, int] = Field(default_factory=dict)
    recent_repositories: List[RepositoryResponse] = Field(default_factory=list)
    recent_activity: List[ActivityItem] = Field(default_factory=list)
