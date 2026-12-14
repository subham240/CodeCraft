from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy.orm import Session

from app.api.repositories import ensure_repo_usable, get_owned_repo
from app.core.config import get_settings
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.database.session import get_db
from app.models.analysis import BugFinding
from app.models.user import User
from app.schemas.analysis import (
    ArchitectureResponse,
    BugAnalysisResponse,
    BugAnalyzeRequest,
    BugFindingItem,
    DocumentationRequest,
    DocumentationResponse,
    ExecutionFlowRequest,
    ExecutionFlowResponse,
    FunctionItem,
    ImprovementRequest,
    ImprovementResponse,
    SearchRequest,
    SearchResponse,
    SearchResultItem,
)
from app.services.architecture_service import build_architecture_graph
from app.services.bug_analysis_service import analyze_repository_bugs
from app.services.documentation_service import generate_repository_documentation
from app.services.embedding_service import EmbeddingAPIError
from app.services.execution_flow_service import analyze_execution_flow
from app.services.function_service import list_repository_functions
from app.services.improvement_service import generate_code_improvement
from app.services.llm_service import LLMAPIError
from app.services.retrieval_service import retrieve_repository_context

router = APIRouter(tags=["Code Intelligence & Analysis"])


@router.post("/api/search/{repo_id}", response_model=SearchResponse)
def natural_language_search(
    repo_id: str,
    payload: SearchRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    ensure_repo_usable(repo)
    try:
        raw_results = retrieve_repository_context(
            db=db,
            repository_id=repo.id,
            query=payload.query,
            top_k=payload.top_k,
            language=payload.language,
            symbol_type=payload.symbol_type,
            mode=payload.mode,
            source_filter=payload.source_filter,
        )
    except EmbeddingAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))
    items = [
        SearchResultItem(
            file_path=r["file_path"],
            source_type=r.get("source_type", "code"),
            modality=r.get("modality", "text"),
            language=r["language"],
            symbol_name=r["symbol_name"],
            parent_symbol=r.get("parent_symbol", ""),
            symbol_type=r["symbol_type"],
            start_line=r["start_line"],
            end_line=r["end_line"],
            score=r["score"],
            match_type=r.get("match_type", "hybrid"),
            snippet=r["snippet"],
            image_width=int(r.get("image_width") or 0),
            image_height=int(r.get("image_height") or 0),
            imports=r.get("imports", []),
        )
        for r in raw_results
    ]
    return SearchResponse(
        repository_id=repo.id,
        query=payload.query,
        total_results=len(items),
        results=items,
    )


@router.get("/api/functions/{repo_id}", response_model=List[FunctionItem])
def get_functions(
    repo_id: str,
    search: Optional[str] = Query(default=None),
    language: Optional[str] = Query(default=None),
    file_path: Optional[str] = Query(default=None),
    symbol_type: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    return list_repository_functions(
        db=db,
        repository_id=repo.id,
        search=search,
        language=language,
        file_path=file_path,
        symbol_type=symbol_type,
        limit=limit,
    )


@router.post("/api/execution-flow/{repo_id}", response_model=ExecutionFlowResponse)
@limiter.limit("15/minute")
async def get_execution_flow(
    request: Request,
    repo_id: str,
    payload: ExecutionFlowRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    ensure_repo_usable(repo)
    return await analyze_execution_flow(db, repo, payload, user_id=current_user.id)


@router.post("/api/bugs/analyze/{repo_id}", response_model=BugAnalysisResponse)
@limiter.limit("10/minute")
async def analyze_bugs(
    request: Request,
    repo_id: str,
    payload: BugAnalyzeRequest = BugAnalyzeRequest(),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    ensure_repo_usable(repo)
    try:
        findings = await analyze_repository_bugs(
            db=db,
            repo=repo,
            user_id=current_user.id,
            include_ai_review=payload.include_ai_review,
            max_files=payload.max_files,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    counts = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for f in findings:
        if f.severity in counts:
            counts[f.severity] += 1

    settings = get_settings()
    ai_used = bool(payload.include_ai_review and settings.nvidia_configured)
    note = (
        None
        if (not payload.include_ai_review or settings.nvidia_configured)
        else "Static analysis completed. Contextual Nemotron 3.5 Super VL 120B AI review was skipped because NVIDIA_API_KEY is not configured in backend/.env."
    )

    return BugAnalysisResponse(
        repository_id=repo.id,
        total_findings=len(findings),
        counts_by_severity=counts,
        findings=[BugFindingItem.model_validate(f) for f in findings],
        ai_review_used=ai_used,
        analysis_note=note,
    )


@router.get("/api/bugs/{repo_id}/findings", response_model=BugAnalysisResponse)
def get_bug_findings(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    findings = db.query(BugFinding).filter(BugFinding.repository_id == repo.id).all()
    severity_order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    findings = sorted(findings, key=lambda f: (severity_order.get(f.severity, 9), f.file_path, f.start_line))
    counts = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for f in findings:
        if f.severity in counts:
            counts[f.severity] += 1
    return BugAnalysisResponse(
        repository_id=repo.id,
        total_findings=len(findings),
        counts_by_severity=counts,
        findings=[BugFindingItem.model_validate(f) for f in findings],
    )


@router.post("/api/improvements/{repo_id}", response_model=ImprovementResponse)
@limiter.limit("15/minute")
async def suggest_improvements(
    request: Request,
    repo_id: str,
    payload: ImprovementRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    ensure_repo_usable(repo)
    try:
        return await generate_code_improvement(db, repo, payload, user_id=current_user.id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except LLMAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))


@router.post("/api/documentation/{repo_id}", response_model=DocumentationResponse)
@limiter.limit("12/minute")
async def generate_docs(
    request: Request,
    repo_id: str,
    payload: DocumentationRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    ensure_repo_usable(repo)
    try:
        return await generate_repository_documentation(db, repo, payload, user_id=current_user.id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except LLMAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))


@router.get("/api/architecture/{repo_id}", response_model=ArchitectureResponse)
def get_architecture(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    return build_architecture_graph(db, repo)
