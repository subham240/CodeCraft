from __future__ import annotations

from sqlalchemy import inspect, text

from app.database.base import Base
from app.database.session import engine

_REPOSITORY_COLUMN_MIGRATIONS = {
    "commit_sha": "VARCHAR(64)",
    "files_discovered": "INTEGER NOT NULL DEFAULT 0",
    "files_parsed": "INTEGER NOT NULL DEFAULT 0",
    "chunks_generated": "INTEGER NOT NULL DEFAULT 0",
    "chunks_embedded": "INTEGER NOT NULL DEFAULT 0",
    "text_chunks_embedded": "INTEGER NOT NULL DEFAULT 0",
    "images_discovered": "INTEGER NOT NULL DEFAULT 0",
    "images_selected": "INTEGER NOT NULL DEFAULT 0",
    "image_embeddings_completed": "INTEGER NOT NULL DEFAULT 0",
    "vectors_stored": "INTEGER NOT NULL DEFAULT 0",
    "failed_chunks": "INTEGER NOT NULL DEFAULT 0",
    "tokens_processed": "INTEGER NOT NULL DEFAULT 0",
    "api_requests_count": "INTEGER NOT NULL DEFAULT 0",
    "embedding_model": "VARCHAR(120)",
    "embedding_dimensions": "INTEGER",
    "processing_speed_items_per_sec": "FLOAT",
    "indexing_duration_seconds": "FLOAT",
    "cancel_requested": "BOOLEAN NOT NULL DEFAULT FALSE",
}

_CHECKPOINT_COLUMN_MIGRATIONS = {
    "source_type": "VARCHAR(32) NOT NULL DEFAULT 'code'",
    "modality": "VARCHAR(32) NOT NULL DEFAULT 'text'",
}


def init_db() -> None:
    # Import all models so SQLAlchemy registers every table before create_all
    from app.models import analysis, conversation, repository, user  # noqa: F401

    Base.metadata.create_all(bind=engine)

    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    with engine.begin() as conn:
        if "repositories" in tables:
            existing_cols = {col["name"] for col in inspector.get_columns("repositories")}
            for col_name, ddl_type in _REPOSITORY_COLUMN_MIGRATIONS.items():
                if col_name not in existing_cols:
                    conn.execute(text(f"ALTER TABLE repositories ADD COLUMN {col_name} {ddl_type}"))

        if "indexed_chunk_checkpoints" in tables:
            cp_cols = {col["name"] for col in inspector.get_columns("indexed_chunk_checkpoints")}
            for col_name, ddl_type in _CHECKPOINT_COLUMN_MIGRATIONS.items():
                if col_name not in cp_cols:
                    conn.execute(text(f"ALTER TABLE indexed_chunk_checkpoints ADD COLUMN {col_name} {ddl_type}"))
