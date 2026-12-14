from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Repository(Base):
    __tablename__ = "repositories"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    owner_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    full_name: Mapped[str] = mapped_column(String(255), nullable=False)
    github_url: Mapped[str] = mapped_column(String(500), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    default_branch: Mapped[str] = mapped_column(String(100), default="main", nullable=False)
    commit_sha: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    local_path: Mapped[Optional[str]] = mapped_column(String(600), nullable=True)

    status: Mapped[str] = mapped_column(String(32), default="queued", index=True, nullable=False)
    progress_percent: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    current_stage_message: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    primary_languages: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    frameworks: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    databases: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    entry_points: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    api_endpoints: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    important_dependencies: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    architecture_summary: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)

    total_files: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    indexed_files: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    files_discovered: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    files_parsed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    chunks_generated: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    chunks_embedded: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    text_chunks_embedded: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    images_discovered: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    images_selected: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    image_embeddings_completed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    vectors_stored: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    failed_chunks: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tokens_processed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    api_requests_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    embedding_model: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    embedding_dimensions: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    processing_speed_items_per_sec: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    indexing_duration_seconds: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    total_functions: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_classes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    total_lines: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    last_indexed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    owner = relationship("User", back_populates="repositories")
    files = relationship("RepositoryFile", back_populates="repository", cascade="all, delete-orphan")
    symbols = relationship("CodeSymbol", back_populates="repository", cascade="all, delete-orphan")
    conversations = relationship("Conversation", back_populates="repository", cascade="all, delete-orphan")
    bug_findings = relationship("BugFinding", back_populates="repository", cascade="all, delete-orphan")
    vectors = relationship("RepositoryVector", back_populates="repository", cascade="all, delete-orphan")


class RepositoryFile(Base):
    __tablename__ = "repository_files"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    repository_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("repositories.id", ondelete="CASCADE"), index=True, nullable=False
    )
    path: Mapped[str] = mapped_column(String(600), index=True, nullable=False)
    language: Mapped[str] = mapped_column(String(50), default="text", nullable=False)
    category: Mapped[str] = mapped_column(String(32), default="other", nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    line_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    imports: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    is_entry_point: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    repository = relationship("Repository", back_populates="files")


class CodeSymbol(Base):
    __tablename__ = "code_symbols"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    repository_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("repositories.id", ondelete="CASCADE"), index=True, nullable=False
    )
    file_path: Mapped[str] = mapped_column(String(600), index=True, nullable=False)
    language: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(200), index=True, nullable=False)
    qualified_name: Mapped[str] = mapped_column(String(350), nullable=False)
    symbol_type: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    start_line: Mapped[int] = mapped_column(Integer, nullable=False)
    end_line: Mapped[int] = mapped_column(Integer, nullable=False)
    parameters: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    return_type: Mapped[Optional[str]] = mapped_column(String(200), nullable=True)
    calls: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    imports: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    docstring: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    source_code: Mapped[str] = mapped_column(Text, nullable=False)
    chunk_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)

    repository = relationship("Repository", back_populates="symbols")


class IndexedChunkCheckpoint(Base):
    """Per-chunk checkpoint and failure state enabling resumable and incremental indexing."""

    __tablename__ = "indexed_chunk_checkpoints"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    repository_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("repositories.id", ondelete="CASCADE"), index=True, nullable=False
    )
    chunk_id: Mapped[str] = mapped_column(String(600), index=True, nullable=False)
    file_path: Mapped[str] = mapped_column(String(600), index=True, nullable=False)
    source_type: Mapped[str] = mapped_column(String(32), default="code", nullable=False)
    modality: Mapped[str] = mapped_column(String(32), default="text", nullable=False)
    file_hash: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), index=True, nullable=False)
    token_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    embedding_model: Mapped[str] = mapped_column(String(120), nullable=False)
    embedding_dimensions: Mapped[int] = mapped_column(Integer, default=4096, nullable=False)
    commit_sha: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="pending", index=True, nullable=False)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class RepositoryVector(Base):
    """Persistent compressed embedding backup enabling zero-API-cost ChromaDB recovery after container restarts."""

    __tablename__ = "repository_vectors"
    __table_args__ = (UniqueConstraint("repository_id", "chunk_id", name="uq_repo_vector_chunk"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    repository_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("repositories.id", ondelete="CASCADE"), index=True, nullable=False
    )
    chunk_id: Mapped[str] = mapped_column(String(600), index=True, nullable=False)
    document: Mapped[str] = mapped_column(Text, nullable=False)
    metadata_json: Mapped[dict] = mapped_column(JSON, default=dict, nullable=False)
    embedding_zlib: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    repository = relationship("Repository", back_populates="vectors")
