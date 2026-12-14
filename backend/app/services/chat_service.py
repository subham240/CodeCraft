from __future__ import annotations

from typing import List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.conversation import Conversation, Message
from app.models.repository import CodeSymbol, Repository
from app.prompts.system_prompts import EXPLAIN_SYMBOL_PROMPT
from app.schemas.chat import CitationItem, ExplainRequest, ExplainResponse
from app.services.llm_service import llm_service
from app.services.rag_service import load_user_llm_params
from app.services.repository_analyzer import read_repository_file


def list_conversations_for_repo(db: Session, repo_id: str, user_id: str) -> List[Conversation]:
    return (
        db.query(Conversation)
        .filter(Conversation.repository_id == repo_id, Conversation.user_id == user_id)
        .order_by(Conversation.updated_at.desc())
        .all()
    )


def delete_conversations_for_repo(
    db: Session, repo_id: str, user_id: str, conversation_id: Optional[str] = None
) -> int:
    q = db.query(Conversation).filter(
        Conversation.repository_id == repo_id,
        Conversation.user_id == user_id,
    )
    if conversation_id:
        q = q.filter(Conversation.id == conversation_id)
    convs = q.all()
    count = len(convs)
    for conv in convs:
        db.delete(conv)
    db.commit()
    return count


async def explain_code_target(
    db: Session, repo: Repository, payload: ExplainRequest, user_id: Optional[str] = None
) -> ExplainResponse:
    settings = get_settings()
    _top_k, temp, max_tokens, thinking = load_user_llm_params(db, user_id)
    content = read_repository_file(repo, payload.file_path)
    lines = content.splitlines()
    total_lines = len(lines)

    target_sym: Optional[CodeSymbol] = None
    if payload.symbol_name:
        target_sym = (
            db.query(CodeSymbol)
            .filter(
                CodeSymbol.repository_id == repo.id,
                CodeSymbol.file_path == payload.file_path,
                (CodeSymbol.qualified_name == payload.symbol_name) | (CodeSymbol.name == payload.symbol_name),
            )
            .first()
        )

    if target_sym:
        start_line = target_sym.start_line
        end_line = target_sym.end_line
    else:
        start_line = max(1, payload.start_line or 1)
        end_line = min(total_lines, payload.end_line or min(total_lines, 100))

    snippet = "\n".join(lines[start_line - 1 : end_line])[:4500]

    # Static callers in the same repo
    related_symbols: List[dict] = []
    if target_sym:
        all_syms = db.query(CodeSymbol).filter(CodeSymbol.repository_id == repo.id).all()
        for sym in all_syms:
            if sym.id == target_sym.id:
                continue
            calls = sym.calls or []
            if target_sym.name in calls or sym.name in (target_sym.calls or []):
                relation = "calls_target" if target_sym.name in calls else "called_by_target"
                related_symbols.append(
                    {
                        "name": sym.qualified_name,
                        "file_path": sym.file_path,
                        "start_line": sym.start_line,
                        "end_line": sym.end_line,
                        "relation": relation,
                    }
                )
            if len(related_symbols) >= 6:
                break

    meta_block = ""
    if target_sym:
        meta_block = (
            f"Symbol: {target_sym.qualified_name} ({target_sym.symbol_type})\n"
            f"Parameters: {', '.join(target_sym.parameters or []) or 'None'}\n"
            f"Return Type: {target_sym.return_type or 'Unspecified'}\n"
            f"Calls made: {', '.join(target_sym.calls or []) or 'None detected'}\n"
            f"Imports in file: {', '.join(target_sym.imports or []) or 'None'}\n"
            f"Static callers/callees in repo: {related_symbols}\n"
        )

    user_prompt = (
        f"Explain `{payload.file_path}` (Lines {start_line}-{end_line}) in repository `{repo.full_name}`.\n"
        + (f"Specific question: {payload.question}\n" if payload.question else "")
        + (f"\nStatic Metadata:\n{meta_block}\n" if meta_block else "")
        + f"\n<repository_context type=\"untrusted_data\">\n[SOURCE | {payload.file_path}:{start_line}-{end_line}]\n```\n{snippet}\n```\n</repository_context>"
    )

    llm_service.last_usage = None
    explanation = await llm_service.complete(
        [
            {"role": "system", "content": EXPLAIN_SYMBOL_PROMPT},
            {"role": "user", "content": user_prompt},
        ],
        temperature=temp,
        max_tokens=min(max_tokens, 1024),
        enable_thinking=thinking,
    )
    usage_dict = (
        llm_service.last_usage.to_dict()
        if llm_service.last_usage and llm_service.last_usage.total_tokens > 0
        else None
    )

    citation = CitationItem(
        file_path=payload.file_path,
        start_line=start_line,
        end_line=end_line,
        symbol_name=target_sym.qualified_name if target_sym else payload.file_path.split("/")[-1],
        symbol_type=target_sym.symbol_type if target_sym else "file",
        language=target_sym.language if target_sym else None,
        snippet=snippet[:400],
        verified=True,
    )

    return ExplainResponse(
        repository_id=repo.id,
        file_path=payload.file_path,
        symbol_name=target_sym.qualified_name if target_sym else payload.symbol_name,
        explanation=explanation,
        citations=[citation],
        related_symbols=related_symbols,
        model_used=settings.NVIDIA_CHAT_MODEL,
        token_usage=usage_dict,
    )
