from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import List

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.database.session import get_db
from app.models.analysis import ActivityLog, UserSettings
from app.models.conversation import Conversation
from app.models.repository import Repository
from app.models.user import User
from app.schemas.repository import (
    ActivityItem,
    ConnectRepositoryRequest,
    DashboardSummaryResponse,
    RepositoryResponse,
    RepositoryStatusResponse,
)
from app.services.github_service import delete_repository_files, fetch_github_metadata
from app.services.repository_analyzer import run_repository_indexing_pipeline
from app.services.vector_service import vector_service

router = APIRouter(prefix="/api/repositories", tags=["Repositories"])


def get_owned_repo(db: Session, repo_id: str, user: User) -> Repository:
    repo = db.query(Repository).filter(Repository.id == repo_id, Repository.owner_id == user.id).first()
    if not repo:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository not found or access denied.",
        )
    return repo


def ensure_repo_usable(repo: Repository) -> None:
    """Allow querying/exploring completed repos AND partially indexed repos that already stored vectors or parsed files."""
    if repo.status == "completed":
        return
    if repo.status in ("failed", "cancelled") and ((repo.vectors_stored or 0) > 0 or (repo.indexed_files or 0) > 0):
        return
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=f"Repository indexing is not complete yet (current status: {repo.status}).",
    )


@router.get("/dashboard/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repos = (
        db.query(Repository)
        .filter(Repository.owner_id == current_user.id)
        .order_by(Repository.updated_at.desc())
        .all()
    )
    conversations_count = db.query(Conversation).filter(Conversation.user_id == current_user.id).count()
    activities = (
        db.query(ActivityLog)
        .filter(ActivityLog.user_id == current_user.id)
        .order_by(ActivityLog.created_at.desc())
        .limit(12)
        .all()
    )

    stages = {
        "queued": 0,
        "pending": 0,
        "cloning": 0,
        "parsing": 0,
        "embedding": 0,
        "indexing": 0,
        "completed": 0,
        "cancelled": 0,
        "failed": 0,
    }
    indexed_files = 0
    analyzed_functions = 0
    for r in repos:
        indexed_files += r.indexed_files
        analyzed_functions += r.total_functions
        if r.status in stages:
            stages[r.status] += 1

    # Build real activity series over the last 7 days from actual ActivityLog + Repository timestamps
    now = datetime.now(timezone.utc).date()
    day_buckets: dict[str, dict[str, int]] = {}
    for offset in range(6, -1, -1):
        day = now - timedelta(days=offset)
        label = day.strftime("%b %d")
        day_buckets[label] = {"indexed_files": 0, "events": 0}

    all_events = (
        db.query(ActivityLog)
        .filter(ActivityLog.user_id == current_user.id)
        .all()
    )
    for ev in all_events:
        ev_date = ev.created_at.date() if ev.created_at else now
        label = ev_date.strftime("%b %d")
        if label in day_buckets:
            day_buckets[label]["events"] += 1

    for r in repos:
        r_date = (r.last_indexed_at or r.created_at).date()
        label = r_date.strftime("%b %d")
        if label in day_buckets:
            day_buckets[label]["indexed_files"] += r.indexed_files

    activity_series = [
        {"date": label, "indexed_files": vals["indexed_files"], "events": vals["events"]}
        for label, vals in day_buckets.items()
    ]

    return DashboardSummaryResponse(
        total_repositories=len(repos),
        indexed_files=indexed_files,
        analyzed_functions=analyzed_functions,
        ai_conversations=conversations_count,
        activity_series=activity_series,
        pipeline_stages=stages,
        recent_repositories=[RepositoryResponse.model_validate(r) for r in repos[:6]],
        recent_activity=[ActivityItem.model_validate(a) for a in activities],
    )


@router.post("/connect", response_model=RepositoryResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("12/minute")
async def connect_repository(
    request: Request,
    payload: ConnectRepositoryRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    settings = get_settings()
    user_cfg = db.query(UserSettings).filter(UserSettings.user_id == current_user.id).first()
    max_size_mb = user_cfg.max_repo_size_mb if user_cfg else settings.MAX_REPO_SIZE_MB
    max_files = user_cfg.max_repo_files if user_cfg else settings.MAX_REPO_FILES

    try:
        meta = await fetch_github_metadata(payload.github_url, max_repo_size_mb=max_size_mb)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    existing = (
        db.query(Repository)
        .filter(
            Repository.owner_id == current_user.id,
            Repository.github_url == meta.parsed.normalized_url,
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Repository '{meta.parsed.full_name}' is already connected.",
        )

    initial_langs = {meta.language.lower(): 1} if meta.language else {}
    repo = Repository(
        owner_id=current_user.id,
        name=meta.parsed.repo,
        full_name=meta.parsed.full_name,
        github_url=meta.parsed.normalized_url,
        description=meta.description,
        default_branch=meta.default_branch,
        status="queued" if payload.auto_index else "pending",
        progress_percent=5 if payload.auto_index else 0,
        current_stage_message="Queued for repository indexing..." if payload.auto_index else "Connected. Click Index to start analysis.",
        primary_languages=initial_langs,
    )
    db.add(repo)
    db.add(
        ActivityLog(
            user_id=current_user.id,
            repository_id=repo.id,
            event_type="repository_connected",
            title=f"Connected {meta.parsed.full_name}",
            detail=meta.parsed.normalized_url,
            status="info",
        )
    )
    db.commit()
    db.refresh(repo)

    if payload.auto_index:
        background_tasks.add_task(run_repository_indexing_pipeline, repo.id, max_size_mb, max_files)

    return RepositoryResponse.model_validate(repo)


@router.get("", response_model=List[RepositoryResponse])
def list_repositories(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repos = (
        db.query(Repository)
        .filter(Repository.owner_id == current_user.id)
        .order_by(Repository.updated_at.desc())
        .all()
    )
    return [RepositoryResponse.model_validate(r) for r in repos]


@router.get("/{repo_id}", response_model=RepositoryResponse)
def get_repository(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    return RepositoryResponse.model_validate(repo)


@router.post("/{repo_id}/index", response_model=RepositoryStatusResponse)
def trigger_repository_index(
    repo_id: str,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    if repo.status in {"cloning", "parsing", "embedding", "indexing"}:
        return RepositoryStatusResponse.model_validate(repo)

    settings = get_settings()
    user_cfg = db.query(UserSettings).filter(UserSettings.user_id == current_user.id).first()
    max_size_mb = user_cfg.max_repo_size_mb if user_cfg else settings.MAX_REPO_SIZE_MB
    max_files = user_cfg.max_repo_files if user_cfg else settings.MAX_REPO_FILES

    repo.status = "queued"
    repo.progress_percent = 5
    repo.current_stage_message = "Queued for indexing..."
    repo.error_message = None
    repo.cancel_requested = False
    db.commit()
    db.refresh(repo)

    background_tasks.add_task(run_repository_indexing_pipeline, repo.id, max_size_mb, max_files)
    return RepositoryStatusResponse.model_validate(repo)


@router.post("/{repo_id}/cancel", response_model=RepositoryStatusResponse)
def cancel_repository_index(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    if repo.status in {"queued", "cloning", "parsing", "embedding", "indexing"}:
        repo.cancel_requested = True
        repo.current_stage_message = "Cancellation requested — stopping safely after current step..."
        db.commit()
        db.refresh(repo)
    return RepositoryStatusResponse.model_validate(repo)


@router.get("/{repo_id}/status", response_model=RepositoryStatusResponse)
def get_repository_status(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    return RepositoryStatusResponse.model_validate(repo)


@router.delete("/{repo_id}")
def delete_repository(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    local_path = repo.local_path
    repo_name = repo.full_name

    vector_service.delete_repository_vectors(repo.id, include_previous=True)
    delete_repository_files(local_path, repo.id)

    db.delete(repo)
    db.add(
        ActivityLog(
            user_id=current_user.id,
            event_type="repository_deleted",
            title=f"Removed {repo_name}",
            detail="Deleted local repository files, symbols, conversations, and vector embeddings.",
            status="info",
        )
    )
    db.commit()
    return {"message": f"Repository '{repo_name}' deleted."}
