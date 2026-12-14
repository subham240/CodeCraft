from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded

from app.api import analysis, auth, chat, explorer, repositories, system
from app.core.config import get_settings
from app.core.logging import logger, setup_logging
from app.core.rate_limit import limiter
from app.database import session as db_session_mod
from app.database.init_db import init_db
from app.models.repository import Repository


def _recover_interrupted_jobs() -> None:
    """Mark any half-finished indexing jobs from a previous server stop cleanly as failed so users can Re-index."""
    db = db_session_mod.SessionLocal()
    try:
        interrupted = (
            db.query(Repository)
            .filter(Repository.status.in_(["queued", "cloning", "parsing", "embedding", "indexing"]))
            .all()
        )
        if interrupted:
            for r in interrupted:
                r.status = "failed"
                r.progress_percent = 0
                r.current_stage_message = "Interrupted by previous server restart."
                r.error_message = "Indexing was interrupted when the backend stopped. Click Re-index to retry."
            db.commit()
            logger.info(f"Marked {len(interrupted)} interrupted indexing job(s) ready for Re-index.")
    except Exception as exc:
        logger.debug(f"Interrupted-job recovery check skipped: {exc}")
    finally:
        db.close()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    setup_logging(settings.DEBUG)
    cfg_summary = settings.validate_configuration()
    logger.info(
        "CodeCraft configuration validated | provider=%s model=%s dims=%s emb_key=%s chat_key=%s collection=%s",
        cfg_summary["embedding_provider"],
        cfg_summary["embedding_model"],
        cfg_summary["embedding_dimensions"],
        cfg_summary["embedding_key"],
        cfg_summary["nvidia_chat_key"],
        cfg_summary["chroma_collection"],
    )
    init_db()
    _recover_interrupted_jobs()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="CodeCraft API",
        description="AI-Powered GitHub Repository Intelligence Platform powered by NVIDIA Nemotron 3.5 Super VL 120B & Nemotron 3.5 Embed 8B",
        version=settings.APP_VERSION,
        lifespan=lifespan,
    )

    app.state.limiter = limiter

    @app.exception_handler(RateLimitExceeded)
    async def rate_limit_handler(_request: Request, exc: RateLimitExceeded):
        return JSONResponse(
            status_code=429,
            content={"detail": f"Rate limit exceeded: {exc.detail}"},
        )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "Accept"],
    )

    app.include_router(auth.router)
    app.include_router(repositories.router)
    app.include_router(explorer.router)
    app.include_router(chat.router)
    app.include_router(analysis.router)
    app.include_router(system.router)

    return app


app = create_app()
