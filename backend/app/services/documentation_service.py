from __future__ import annotations

from typing import List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.repository import CodeSymbol, Repository, RepositoryFile
from app.prompts.system_prompts import DOCUMENTATION_PROMPT
from app.schemas.analysis import DocumentationRequest, DocumentationResponse
from app.services.llm_service import llm_service
from app.services.rag_service import (
    build_repository_overview_summary,
    format_evidence_context,
    load_user_llm_params,
)
from app.services.repository_analyzer import read_repository_file
from app.services.retrieval_service import retrieve_repository_context


async def generate_repository_documentation(
    db: Session, repo: Repository, payload: DocumentationRequest, user_id: Optional[str] = None
) -> DocumentationResponse:
    settings = get_settings()
    cfg_top_k, temp, max_tokens, thinking = load_user_llm_params(db, user_id)
    overview = build_repository_overview_summary(repo)

    files = (
        db.query(RepositoryFile)
        .filter(RepositoryFile.repository_id == repo.id)
        .order_by(RepositoryFile.path.asc())
        .all()
    )
    file_list_preview = "\n".join(f"- {f.path} ({f.language}, {f.line_count} lines)" for f in files[:30])

    sources_used: List[str] = []
    extra_context = ""

    if payload.target_path:
        raw = read_repository_file(repo, payload.target_path)
        lines = raw.splitlines()
        excerpt = "\n".join(lines[:120])
        sources_used.append(payload.target_path)
        extra_context = f"[TARGET FILE: {payload.target_path}]\n```\n{excerpt}\n```"
    else:
        query_map = {
            "readme": "project entry point setup dependencies configuration main features",
            "overview": "project architecture modules components main entry point",
            "installation": "requirements package.json setup install run command environment variables",
            "api": "API router endpoints request response schema handlers",
            "module": "services modules classes responsibilities",
            "function": payload.target_symbol or "main functions classes core logic",
            "architecture": "architecture database models services frontend backend communication",
            "setup": "env configuration database setup run locally uvicorn vite",
        }
        chunks = retrieve_repository_context(
            db, repo.id, query_map.get(payload.doc_type, "project overview"), top_k=min(max(cfg_top_k, 4), 5)
        )
        sources_used = list(dict.fromkeys(c["file_path"] for c in chunks))
        extra_context = format_evidence_context(chunks)

    if payload.doc_type == "function" and payload.target_symbol:
        syms = (
            db.query(CodeSymbol)
            .filter(
                CodeSymbol.repository_id == repo.id,
                (CodeSymbol.name == payload.target_symbol) | (CodeSymbol.qualified_name == payload.target_symbol),
            )
            .limit(5)
            .all()
        )
        if syms:
            extra_context += "\n\nMatched Symbols:\n" + "\n\n".join(
                f"{s.file_path}:{s.start_line}-{s.end_line}\n```\n{s.source_code}\n```" for s in syms
            )
            sources_used.extend(s.file_path for s in syms)

    title_map = {
        "readme": f"{repo.name} — README",
        "overview": f"{repo.name} — Project Overview",
        "installation": f"{repo.name} — Installation Guide",
        "api": f"{repo.name} — API Documentation",
        "module": f"{repo.name} — Module Documentation",
        "function": f"{repo.name} — Function Reference",
        "architecture": f"{repo.name} — Architecture Documentation",
        "setup": f"{repo.name} — Local Setup Guide",
    }

    llm_service.last_usage = None
    markdown = await llm_service.complete(
        [
            {"role": "system", "content": DOCUMENTATION_PROMPT},
            {
                "role": "user",
                "content": (
                    f"Generate `{payload.doc_type}` Markdown documentation for `{repo.full_name}`.\n\n"
                    f"Repository Summary:\n{overview}\n\n"
                    f"Repository Files:\n{file_list_preview}\n\n"
                    f"Retrieved Source Context:\n{extra_context}"
                ),
            },
        ],
        temperature=temp,
        max_tokens=min(max_tokens, 1280),
        enable_thinking=thinking,
    )
    usage_dict = (
        llm_service.last_usage.to_dict()
        if llm_service.last_usage and llm_service.last_usage.total_tokens > 0
        else None
    )

    return DocumentationResponse(
        repository_id=repo.id,
        doc_type=payload.doc_type,
        title=title_map.get(payload.doc_type, f"{repo.name} Documentation"),
        markdown=markdown,
        sources_used=list(dict.fromkeys(sources_used)),
        model_used=settings.NVIDIA_CHAT_MODEL,
        token_usage=usage_dict,
    )
