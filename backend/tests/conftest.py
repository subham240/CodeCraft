from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_codecraft.db"
    chroma_dir = tmp_path / "chroma"
    repos_dir = tmp_path / "repos"
    chroma_dir.mkdir(parents=True, exist_ok=True)
    repos_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setenv("SQLITE_DB_PATH", db_file.as_posix())
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("CHROMA_PERSIST_DIR", chroma_dir.as_posix())
    monkeypatch.setenv("REPOS_STORAGE_DIR", repos_dir.as_posix())
    monkeypatch.setenv("JWT_SECRET_KEY", "test-secret-key-for-pytest-only-12345")
    monkeypatch.setenv("NVIDIA_API_KEY", "")
    monkeypatch.setenv("NVIDIA_EMBEDDING_API_KEY", "")
    monkeypatch.setenv("EMBEDDING_PROVIDER", "nvidia")
    monkeypatch.setenv("EMBEDDING_MODEL", "nvidia/nemotron-3.5-embed-8b")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "4096")
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "codecraft_nemotron_35_embed_8b_v1")

    from app.core.config import get_settings

    get_settings.cache_clear()

    # Re-bind engine and SessionLocal to isolated temp SQLite file
    from sqlalchemy import create_engine, event
    from sqlalchemy.orm import sessionmaker
    import app.database.session as db_session_mod
    import app.database.init_db as db_init_mod
    from app.database.base import Base

    test_engine = create_engine(f"sqlite:///{db_file.as_posix()}", connect_args={"check_same_thread": False})

    @event.listens_for(test_engine, "connect")
    def _pragmas(conn, _rec):
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.close()

    TestSession = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)
    monkeypatch.setattr(db_session_mod, "engine", test_engine)
    monkeypatch.setattr(db_session_mod, "SessionLocal", TestSession)
    monkeypatch.setattr(db_init_mod, "engine", test_engine)

    from app.models import analysis, conversation, repository, user  # noqa: F401
    Base.metadata.create_all(bind=test_engine)

    from app.core.rate_limit import limiter
    try:
        limiter._storage.reset()
    except Exception:
        pass

    from app.main import create_app
    app = create_app()
    with TestClient(app) as tc:
        yield tc, TestSession, repos_dir

    test_engine.dispose()
    get_settings.cache_clear()
