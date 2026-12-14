import asyncio
import time
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, text
from sqlalchemy.orm import Session

from app.core.config import get_settings, update_env_keys
from app.core.security import get_current_user
from app.database.session import get_db
from app.models.analysis import ApiUsageRecord, UserSettings
from app.models.repository import Repository
from app.models.user import User
from app.schemas.analysis import (
    ApiKeyUpdateRequest,
    ApiKeyUpdateResponse,
    ApiUsageRecordItem,
    ApiUsageSummaryResponse,
    HealthServicesResponse,
    ServiceStatusItem,
    SettingsResponse,
    SettingsUpdateRequest,
)
from app.services.embedding_service import embedding_service
from app.services.llm_service import llm_service
from app.services.vector_service import vector_service

router = APIRouter(tags=["System & Settings"])

_HEALTH_PROBE_CACHE: dict[str, object] = {"ts": 0.0, "key_sig": "", "result": None}
_HEALTH_CACHE_TTL_SECONDS = 15.0


@router.get("/api/health")
def health_check():
    settings = get_settings()
    return {
        "status": "ok",
        "service": settings.APP_NAME,
        "version": settings.APP_VERSION,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/api/health/services", response_model=HealthServicesResponse)
async def health_services(
    db: Session = Depends(get_db),
    refresh: bool = Query(default=False),
):
    services: list[ServiceStatusItem] = [
        ServiceStatusItem(name="Backend API", status="online", detail="FastAPI server operational")
    ]

    settings = get_settings()
    db_service_name = "PostgreSQL" if settings.is_postgres else "SQLite"
    try:
        db.execute(text("SELECT 1"))
        services.append(ServiceStatusItem(name=db_service_name, status="online", detail="Database connection healthy"))
    except Exception as exc:
        services.append(ServiceStatusItem(name=db_service_name, status="offline", detail=str(exc)))

    chroma_status, chroma_detail = vector_service.check_status()
    services.append(ServiceStatusItem(name="ChromaDB", status=chroma_status, detail=chroma_detail))

    err_sig = "err" if llm_service.recent_error_active else "ok"
    key_sig = f"{settings.NVIDIA_CHAT_MODEL}:{settings.EMBEDDING_MODEL}:{settings.nvidia_configured}:{settings.embedding_configured}:{err_sig}"
    now = time.monotonic()
    cached = _HEALTH_PROBE_CACHE.get("result")
    if (
        not refresh
        and cached is not None
        and _HEALTH_PROBE_CACHE.get("key_sig") == key_sig
        and (now - float(_HEALTH_PROBE_CACHE.get("ts") or 0.0)) < _HEALTH_CACHE_TTL_SECONDS
    ):
        (emb_status, emb_detail), (nv_status, nv_detail) = cached
    else:
        (emb_status, emb_detail), (nv_status, nv_detail) = await asyncio.gather(
            embedding_service.check_status(),
            llm_service.check_status(),
        )
        _HEALTH_PROBE_CACHE["ts"] = now
        _HEALTH_PROBE_CACHE["key_sig"] = key_sig
        _HEALTH_PROBE_CACHE["result"] = ((emb_status, emb_detail), (nv_status, nv_detail))

    services.append(ServiceStatusItem(name="Embedding Service", status=emb_status, detail=emb_detail))
    services.append(ServiceStatusItem(name="NVIDIA API", status=nv_status, detail=nv_detail))

    overall = "online" if all(s.status == "online" for s in services) else "degraded"
    return HealthServicesResponse(
        overall_status=overall,
        services=services,
        checked_at=datetime.now(timezone.utc),
    )


def _get_or_create_settings(db: Session, user_id: str) -> UserSettings:
    settings = get_settings()
    cfg = db.query(UserSettings).filter(UserSettings.user_id == user_id).first()
    if not cfg:
        cfg = UserSettings(
            user_id=user_id,
            theme="dark",
            auto_indexing=True,
            retrieval_top_k=settings.RETRIEVAL_TOP_K,
            nvidia_temperature=settings.NVIDIA_TEMPERATURE,
            nvidia_max_tokens=settings.NVIDIA_MAX_TOKENS,
            nvidia_enable_thinking=settings.NVIDIA_ENABLE_THINKING,
            max_repo_size_mb=settings.MAX_REPO_SIZE_MB,
            max_repo_files=settings.MAX_REPO_FILES,
        )
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def _to_settings_response(cfg: UserSettings) -> SettingsResponse:
    settings = get_settings()
    return SettingsResponse(
        theme=cfg.theme,
        auto_indexing=cfg.auto_indexing,
        retrieval_top_k=cfg.retrieval_top_k,
        nvidia_temperature=cfg.nvidia_temperature,
        nvidia_max_tokens=cfg.nvidia_max_tokens,
        nvidia_enable_thinking=cfg.nvidia_enable_thinking,
        max_repo_size_mb=cfg.max_repo_size_mb,
        max_repo_files=cfg.max_repo_files,
        nvidia_model=settings.NVIDIA_CHAT_MODEL,
        nvidia_base_url=settings.NVIDIA_BASE_URL,
        nvidia_configured=settings.nvidia_configured,
        nvidia_api_key_masked=settings.nvidia_api_key_masked,
        max_prompt_tokens=settings.NVIDIA_MAX_PROMPT_TOKENS,
        max_output_tokens_cap=settings.NVIDIA_MAX_TOKENS_CAP,
        session_token_budget=settings.NVIDIA_SESSION_TOKEN_BUDGET,
        session_tokens_used=int(llm_service.usage_totals.get("total_tokens", 0)),
        embedding_provider=settings.EMBEDDING_PROVIDER,
        embedding_model=settings.EMBEDDING_MODEL,
        embedding_dimensions=settings.EMBEDDING_DIMENSIONS,
        embedding_configured=settings.embedding_configured,
        embedding_api_key_masked=settings.embedding_api_key_masked,
        using_shared_embedding_key=settings.using_shared_embedding_key,
        app_version=settings.APP_VERSION,
    )


def _validate_submitted_key(raw: str | None, label: str) -> str | None:
    if raw is None:
        return None
    trimmed = raw.strip()
    if not trimmed:
        return None
    if any(ch.isspace() or ord(ch) < 32 for ch in trimmed):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{label} cannot contain spaces or control characters.",
        )
    if len(trimmed) < 12 or trimmed.lower().startswith("your_"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"{label} looks incomplete or is a placeholder value.",
        )
    return trimmed


def _build_usage_summary(db: Session, current_user: User) -> ApiUsageSummaryResponse:
    settings = get_settings()
    cfg = _get_or_create_settings(db, current_user.id)

    llm_row = (
        db.query(
            func.coalesce(func.sum(ApiUsageRecord.requests_count), 0),
            func.coalesce(func.sum(ApiUsageRecord.prompt_tokens), 0),
            func.coalesce(func.sum(ApiUsageRecord.completion_tokens), 0),
            func.coalesce(func.sum(ApiUsageRecord.reasoning_tokens), 0),
            func.coalesce(func.sum(ApiUsageRecord.total_tokens), 0),
        )
        .filter(ApiUsageRecord.service == "llm")
        .one()
    )

    emb_row = (
        db.query(
            func.coalesce(func.sum(ApiUsageRecord.requests_count), 0),
            func.coalesce(func.sum(ApiUsageRecord.total_tokens), 0),
        )
        .filter(ApiUsageRecord.service == "embedding")
        .one()
    )

    user_repos = db.query(Repository).filter(Repository.owner_id == current_user.id).all()
    repo_vectors = sum(int(r.vectors_stored or 0) for r in user_repos)
    repos_indexed = sum(1 for r in user_repos if r.status == "completed")
    # Include historical per-repo embedding telemetry if usage_records table started empty on existing DB
    repo_emb_requests = sum(int(r.api_requests_count or 0) for r in user_repos)
    repo_emb_tokens = sum(int(r.tokens_processed or 0) for r in user_repos)

    sess_totals = dict(llm_service.usage_totals)
    session_used = int(sess_totals.get("total_tokens", 0))
    budget = int(settings.NVIDIA_SESSION_TOKEN_BUDGET)
    remaining = max(0, budget - session_used) if budget > 0 else 0
    pct = round(min(100.0, (session_used / budget) * 100.0), 1) if budget > 0 else 0.0

    recent_rows = (
        db.query(ApiUsageRecord)
        .order_by(ApiUsageRecord.created_at.desc())
        .limit(12)
        .all()
    )

    return ApiUsageSummaryResponse(
        chat_model=settings.NVIDIA_CHAT_MODEL,
        embedding_model=settings.EMBEDDING_MODEL,
        nvidia_configured=settings.nvidia_configured,
        embedding_configured=settings.embedding_configured,
        nvidia_api_key_masked=settings.nvidia_api_key_masked,
        embedding_api_key_masked=settings.embedding_api_key_masked,
        using_shared_embedding_key=settings.using_shared_embedding_key,
        limits={
            "max_prompt_tokens": int(settings.NVIDIA_MAX_PROMPT_TOKENS),
            "user_max_output_tokens": int(cfg.nvidia_max_tokens),
            "max_output_tokens_cap": int(settings.NVIDIA_MAX_TOKENS_CAP),
            "session_token_budget": budget,
            "retrieval_top_k": int(cfg.retrieval_top_k),
            "max_context_chars": int(settings.MAX_CONTEXT_CHARS),
            "embedding_max_input_tokens": int(settings.EMBEDDING_MAX_INPUT_TOKENS),
            "embedding_batch_size": int(settings.EMBEDDING_BATCH_SIZE),
            "embedding_dimensions": int(settings.EMBEDDING_DIMENSIONS),
            "max_repo_size_mb": int(cfg.max_repo_size_mb),
            "max_repo_files": int(cfg.max_repo_files),
        },
        session_llm={
            "requests": int(sess_totals.get("requests", 0)),
            "prompt_tokens": int(sess_totals.get("prompt_tokens", 0)),
            "completion_tokens": int(sess_totals.get("completion_tokens", 0)),
            "reasoning_tokens": int(sess_totals.get("reasoning_tokens", 0)),
            "total_tokens": session_used,
            "remaining_tokens": remaining,
            "usage_percent": pct,
        },
        persistent_llm={
            "requests": int(llm_row[0] or 0),
            "prompt_tokens": int(llm_row[1] or 0),
            "completion_tokens": int(llm_row[2] or 0),
            "reasoning_tokens": int(llm_row[3] or 0),
            "total_tokens": int(llm_row[4] or 0),
        },
        embeddings={
            "total_requests": max(int(emb_row[0] or 0), repo_emb_requests),
            "total_tokens": max(int(emb_row[1] or 0), repo_emb_tokens),
            "total_vectors_stored": repo_vectors,
            "repositories_indexed": repos_indexed,
        },
        recent_events=[ApiUsageRecordItem.model_validate(item) for item in recent_rows],
        last_error=llm_service._last_error_detail if llm_service.recent_error_active else None,
    )


@router.get("/api/settings", response_model=SettingsResponse)
def get_user_settings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = _get_or_create_settings(db, current_user.id)
    return _to_settings_response(cfg)


@router.put("/api/settings", response_model=SettingsResponse)
def update_user_settings(
    payload: SettingsUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cfg = _get_or_create_settings(db, current_user.id)
    for field, value in payload.model_dump(exclude_none=True).items():
        setattr(cfg, field, value)
    db.commit()
    db.refresh(cfg)
    return _to_settings_response(cfg)


@router.get("/api/usage/summary", response_model=ApiUsageSummaryResponse)
def get_api_usage_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return _build_usage_summary(db, current_user)


@router.post("/api/usage/reset-session", response_model=ApiUsageSummaryResponse)
def reset_session_usage_counter(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    llm_service.clear_runtime_state(reset_session=True)
    _HEALTH_PROBE_CACHE["result"] = None
    return _build_usage_summary(db, current_user)


@router.put("/api/settings/api-key", response_model=ApiKeyUpdateResponse)
async def update_nvidia_api_keys(
    payload: ApiKeyUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _ = current_user
    chat_key = _validate_submitted_key(payload.nvidia_api_key, "NVIDIA Chat API key")
    emb_key = (
        None
        if payload.use_same_key_for_embeddings
        else _validate_submitted_key(payload.nvidia_embedding_api_key, "NVIDIA Embedding API key")
    )

    if chat_key is None and emb_key is None and not payload.use_same_key_for_embeddings:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide at least one NVIDIA API key to update.",
        )

    current_settings = get_settings()
    if chat_key is None and emb_key is None and payload.use_same_key_for_embeddings and not current_settings.nvidia_configured:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enter your NVIDIA API key first before saving.",
        )

    verified = False
    verification_detail = "Saved directly to backend configuration without probing NVIDIA NIM."
    if payload.verify_key:
        keys_to_probe: list[tuple[str, str]] = []
        if chat_key:
            keys_to_probe.append(("NVIDIA Chat API key", chat_key))
        if emb_key and emb_key != chat_key:
            keys_to_probe.append(("NVIDIA Embedding API key", emb_key))
        if not keys_to_probe and current_settings.nvidia_configured:
            keys_to_probe.append(("NVIDIA API key", current_settings.NVIDIA_API_KEY))

        details: list[str] = []
        for label, probe_key in keys_to_probe:
            probe_status, probe_msg = await llm_service.verify_api_key(probe_key)
            if probe_status == "offline":
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"{label} rejected by NVIDIA endpoint (HTTP 401/403). Key was not saved.",
                )
            if "unable to reach" in probe_msg.lower() or "http 5" in probe_msg.lower():
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail=f"Could not verify {label} with NVIDIA right now ({probe_msg}). Uncheck 'Verify before saving' to save without live verification.",
                )
            details.append(f"{label}: {probe_msg}")
        verified = bool(details)
        verification_detail = " | ".join(details) if details else verification_detail

    updates: dict[str, str] = {}
    if chat_key is not None:
        updates["NVIDIA_API_KEY"] = chat_key
    if payload.use_same_key_for_embeddings:
        updates["NVIDIA_EMBEDDING_API_KEY"] = ""
    elif emb_key is not None:
        updates["NVIDIA_EMBEDDING_API_KEY"] = emb_key

    if updates:
        update_env_keys(updates)

    llm_service.clear_runtime_state(reset_session=payload.reset_session_usage)
    _HEALTH_PROBE_CACHE["result"] = None

    refreshed_settings = get_settings()
    fresh_health = await health_services(db=db, refresh=True)
    return ApiKeyUpdateResponse(
        updated=True,
        verified=verified,
        verification_detail=verification_detail,
        nvidia_configured=refreshed_settings.nvidia_configured,
        embedding_configured=refreshed_settings.embedding_configured,
        nvidia_api_key_masked=refreshed_settings.nvidia_api_key_masked,
        embedding_api_key_masked=refreshed_settings.embedding_api_key_masked,
        using_shared_embedding_key=refreshed_settings.using_shared_embedding_key,
        services=fresh_health,
    )
