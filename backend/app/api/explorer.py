from typing import List

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.repositories import get_owned_repo
from app.core.security import get_current_user
from app.database.session import get_db
from app.models.repository import CodeSymbol, RepositoryFile
from app.models.user import User
from app.schemas.repository import (
    FileContentResponse,
    RepositoryFileItem,
    RepositoryStatisticsResponse,
    TreeNode,
)
from app.services.repository_analyzer import build_file_tree, read_repository_file, read_repository_image

router = APIRouter(prefix="/api/repositories/{repo_id}", tags=["Repository Exploration"])


@router.get("/tree", response_model=List[TreeNode])
def get_tree(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    files = db.query(RepositoryFile).filter(RepositoryFile.repository_id == repo.id).all()
    return build_file_tree(files)


@router.get("/files", response_model=List[RepositoryFileItem])
def list_files(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    files = (
        db.query(RepositoryFile)
        .filter(RepositoryFile.repository_id == repo.id)
        .order_by(RepositoryFile.path.asc())
        .all()
    )
    return [
        RepositoryFileItem(
            path=f.path,
            language=f.language,
            category=f.category,
            size_bytes=f.size_bytes,
            line_count=f.line_count,
            imports=f.imports or [],
            is_entry_point=f.is_entry_point,
        )
        for f in files
    ]


@router.get("/file", response_model=FileContentResponse)
def get_file_content(
    repo_id: str,
    path: str = Query(..., min_length=1, max_length=600),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    try:
        content = read_repository_file(repo, path, db=db)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    rf = (
        db.query(RepositoryFile)
        .filter(RepositoryFile.repository_id == repo.id, RepositoryFile.path == path)
        .first()
    )
    symbols = (
        db.query(CodeSymbol)
        .filter(CodeSymbol.repository_id == repo.id, CodeSymbol.file_path == path)
        .order_by(CodeSymbol.start_line.asc())
        .all()
    )

    # Identify related files in the same repository sharing imports or path stems
    all_files = db.query(RepositoryFile).filter(RepositoryFile.repository_id == repo.id).all()
    imports = rf.imports if rf else []
    related: List[str] = []
    file_stem = path.rsplit("/", 1)[-1].rsplit(".", 1)[0]
    for other in all_files:
        if other.path == path:
            continue
        other_stem = other.path.rsplit("/", 1)[-1].rsplit(".", 1)[0]
        if any(other_stem in imp for imp in imports) or any(file_stem in oimp for oimp in (other.imports or [])):
            related.append(other.path)
        if len(related) >= 10:
            break

    return FileContentResponse(
        repository_id=repo.id,
        path=path,
        language=rf.language if rf else "text",
        line_count=rf.line_count if rf else len(content.splitlines()),
        size_bytes=rf.size_bytes if rf else len(content.encode("utf-8")),
        content=content,
        imports=imports,
        symbols=[
            {
                "id": s.id,
                "name": s.name,
                "qualified_name": s.qualified_name,
                "symbol_type": s.symbol_type,
                "start_line": s.start_line,
                "end_line": s.end_line,
                "parameters": s.parameters or [],
                "return_type": s.return_type,
                "calls": s.calls or [],
            }
            for s in symbols
        ],
        related_files=related,
    )


@router.get("/image")
def get_repository_image(
    repo_id: str,
    path: str = Query(..., min_length=1, max_length=600),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    try:
        raw_bytes, media_type = read_repository_image(repo, path, db=db)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    return Response(
        content=raw_bytes,
        media_type=media_type,
        headers={"Cache-Control": "private, max-age=300"},
    )


@router.get("/statistics", response_model=RepositoryStatisticsResponse)
def get_statistics(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    return RepositoryStatisticsResponse(
        repository_id=repo.id,
        name=repo.name,
        status=repo.status,
        total_files=repo.total_files,
        indexed_files=repo.indexed_files,
        total_functions=repo.total_functions,
        total_classes=repo.total_classes,
        total_lines=repo.total_lines,
        size_bytes=repo.size_bytes,
        primary_languages=repo.primary_languages or {},
        frameworks=repo.frameworks or [],
        databases=repo.databases or [],
        entry_points=repo.entry_points or [],
        api_endpoints=repo.api_endpoints or [],
        important_dependencies=repo.important_dependencies or [],
    )
