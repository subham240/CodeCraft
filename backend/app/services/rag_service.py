from __future__ import annotations

import asyncio
import inspect
from typing import Any, AsyncGenerator, Awaitable, Callable, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.analysis import ActivityLog, UserSettings
from app.models.conversation import Conversation, Message
from app.models.repository import Repository, RepositoryFile
from app.prompts.system_prompts import CODECRAFT_MENTOR_PROMPT
from app.schemas.chat import CitationItem
from app.services.llm_service import LLMAPIError, llm_service
from app.services.retrieval_service import retrieve_repository_context


def build_repository_overview_summary(repo: Repository) -> str:
    langs = ", ".join(f"{k} ({v})" for k, v in (repo.primary_languages or {}).items()) or "Unknown"
    frameworks = ", ".join(repo.frameworks or []) or "None detected"
    dbs = ", ".join(repo.databases or []) or "None detected"
    entries = ", ".join(repo.entry_points or []) or "None detected"
    deps = ", ".join((repo.important_dependencies or [])[:12]) or "None listed"
    routes_preview = "\n".join(
        f"  - {r.get('method')} {r.get('path')} -> {r.get('file_path')}:{r.get('line')}"
        for r in (repo.api_endpoints or [])[:8]
    )
    return (
        f"Repository: {repo.full_name} (branch: {repo.default_branch})\n"
        f"Description: {repo.description or 'N/A'}\n"
        f"Indexed Files: {repo.indexed_files}/{repo.total_files} | Functions: {repo.total_functions} | Classes: {repo.total_classes}\n"
        f"Languages: {langs}\n"
        f"Frameworks: {frameworks}\n"
        f"Databases: {dbs}\n"
        f"Entry Points: {entries}\n"
        f"Key Dependencies: {deps}\n"
        + (f"Detected API Routes:\n{routes_preview}\n" if routes_preview else "")
    )


def format_evidence_context(chunks: List[Dict[str, Any]]) -> str:
    if not chunks:
        return "<repository_context type=\"untrusted_data\">\nNo matching source code chunks were retrieved for this query.\n</repository_context>"

    blocks: List[str] = []
    for idx, ch in enumerate(chunks, start=1):
        modality = ch.get("modality") or "text"
        snippet = str(ch.get("snippet") or "")
        if len(snippet) > 1400:
            snippet = snippet[:1400].rstrip() + "\n... [snippet trimmed for token budget]"
        if modality in ("image", "text_image") or ch.get("source_type") == "image":
            blocks.append(
                f"[VISUAL ASSET #{idx} | {ch['file_path']} | Modality: {modality} | "
                f"{ch['symbol_type']}: {ch['symbol_name']}]\n"
                f"{snippet}"
            )
        else:
            blocks.append(
                f"[SOURCE #{idx} | {ch['file_path']}:{ch['start_line']}-{ch['end_line']} | "
                f"{ch['language']} | {ch['symbol_type']}: {ch['symbol_name']}]\n"
                f"```{ch['language']}\n{snippet}\n```"
            )
    joined = "\n\n".join(blocks)
    return (
        "<repository_context type=\"untrusted_data\">\n"
        f"{joined}\n"
        "</repository_context>"
    )


def build_verified_citations(
    db: Session,
    repository_id: str,
    chunks: List[Dict[str, Any]],
) -> List[CitationItem]:
    valid_files = {
        rf.path: rf.line_count
        for rf in db.query(RepositoryFile).filter(RepositoryFile.repository_id == repository_id).all()
    }
    citations: List[CitationItem] = []
    seen = set()
    for ch in chunks:
        fp = ch["file_path"]
        if fp not in valid_files:
            continue
        max_line = max(1, valid_files[fp])
        start_line = max(1, min(int(ch["start_line"]), max_line))
        end_line = max(start_line, min(int(ch["end_line"]), max_line))
        key = (fp, start_line, end_line)
        if key in seen:
            continue
        seen.add(key)
        citations.append(
            CitationItem(
                file_path=fp,
                start_line=start_line,
                end_line=end_line,
                symbol_name=ch.get("symbol_name"),
                symbol_type=ch.get("symbol_type"),
                language=ch.get("language"),
                snippet=(ch.get("snippet") or "")[:400],
                verified=True,
            )
        )
    return citations


def load_user_llm_params(db: Session, user_id: Optional[str]) -> tuple[int, float, int, bool]:
    settings = get_settings()
    if user_id:
        user_cfg = db.query(UserSettings).filter(UserSettings.user_id == user_id).first()
        if user_cfg:
            return (
                user_cfg.retrieval_top_k,
                user_cfg.nvidia_temperature,
                user_cfg.nvidia_max_tokens,
                user_cfg.nvidia_enable_thinking,
            )
    return (
        settings.RETRIEVAL_TOP_K,
        settings.NVIDIA_TEMPERATURE,
        settings.NVIDIA_MAX_TOKENS,
        settings.NVIDIA_ENABLE_THINKING,
    )


def get_or_create_conversation(
    db: Session,
    repo: Repository,
    user_id: str,
    conversation_id: Optional[str],
    initial_question: str,
) -> Conversation:
    if conversation_id:
        conv = (
            db.query(Conversation)
            .filter(
                Conversation.id == conversation_id,
                Conversation.repository_id == repo.id,
                Conversation.user_id == user_id,
            )
            .first()
        )
        if conv:
            return conv

    title = initial_question.strip()[:80] or f"Chat on {repo.name}"
    conv = Conversation(
        repository_id=repo.id,
        user_id=user_id,
        title=title,
    )
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def build_chat_messages(
    db: Session,
    repo: Repository,
    conversation: Conversation,
    question: str,
    chunks: List[Dict[str, Any]],
) -> List[Dict[str, str]]:
    repo_summary = build_repository_overview_summary(repo)
    evidence = format_evidence_context(chunks)

    history = (
        db.query(Message)
        .filter(Message.conversation_id == conversation.id)
        .order_by(Message.created_at.desc())
        .limit(2)
        .all()
    )
    history = list(reversed(history))

    messages: List[Dict[str, str]] = [
        {
            "role": "system",
            "content": f"{CODECRAFT_MENTOR_PROMPT}\n\nREPOSITORY METADATA:\n{repo_summary}",
        }
    ]
    for msg in history:
        messages.append({"role": msg.role, "content": msg.content[:600]})

    messages.append(
        {
            "role": "user",
            "content": (
                f"Developer Question: {question}\n\n"
                f"Retrieved Repository Source Evidence:\n{evidence}\n\n"
                "Answer strictly from the evidence above, citing exact [file_path:start_line-end_line] references."
            ),
        }
    )
    return messages


async def run_rag_chat_non_stream(
    db: Session,
    repo: Repository,
    user_id: str,
    question: str,
    conversation_id: Optional[str] = None,
    top_k: Optional[int] = None,
) -> tuple[Conversation, Message, Message]:
    settings = get_settings()
    cfg_top_k, temp, max_tokens, thinking = load_user_llm_params(db, user_id)
    conv = get_or_create_conversation(db, repo, user_id, conversation_id, question)

    chunks = await asyncio.to_thread(
        retrieve_repository_context, db, repo.id, question, top_k or cfg_top_k
    )
    citations = build_verified_citations(db, repo.id, chunks)
    llm_messages = build_chat_messages(db, repo, conv, question, chunks)

    user_msg = Message(conversation_id=conv.id, role="user", content=question, citations=[])
    db.add(user_msg)
    db.commit()
    db.refresh(user_msg)

    answer = await llm_service.complete(
        llm_messages,
        temperature=temp,
        max_tokens=max_tokens,
        enable_thinking=thinking,
    )

    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=answer,
        citations=[c.model_dump() for c in citations],
        model_used=settings.NVIDIA_CHAT_MODEL,
    )
    db.add(assistant_msg)
    db.add(
        ActivityLog(
            user_id=user_id,
            repository_id=repo.id,
            event_type="ai_chat",
            title=f"AI Mentor session on {repo.name}",
            detail=question[:140],
            status="info",
        )
    )
    db.commit()
    db.refresh(assistant_msg)
    return conv, user_msg, assistant_msg


async def prepare_and_stream_rag_chat(
    db: Session,
    repo: Repository,
    user_id: str,
    question: str,
    conversation_id: Optional[str] = None,
    top_k: Optional[int] = None,
    on_status: Optional[Callable[[str], Awaitable[None]]] = None,
) -> tuple[Conversation, List[CitationItem], AsyncGenerator[str, None]]:
    settings = get_settings()
    if not settings.nvidia_configured:
        raise LLMAPIError(
            "NVIDIA_API_KEY is not configured. Add your key to D:\\CodeCraft\\backend\\.env and restart the backend.",
            status_code=503,
        )
    cfg_top_k, temp, max_tokens, thinking = load_user_llm_params(db, user_id)
    conv = get_or_create_conversation(db, repo, user_id, conversation_id, question)

    chunks = await asyncio.to_thread(
        retrieve_repository_context, db, repo.id, question, top_k or cfg_top_k
    )
    citations = build_verified_citations(db, repo.id, chunks)
    llm_messages = build_chat_messages(db, repo, conv, question, chunks)

    user_msg = Message(conversation_id=conv.id, role="user", content=question, citations=[])
    db.add(user_msg)
    db.add(
        ActivityLog(
            user_id=user_id,
            repository_id=repo.id,
            event_type="ai_chat",
            title=f"AI Mentor query on {repo.name}",
            detail=question[:140],
            status="info",
        )
    )
    db.commit()

    stream_kwargs: Dict[str, Any] = {
        "temperature": temp,
        "max_tokens": max_tokens,
        "enable_thinking": thinking,
    }
    try:
        sig = inspect.signature(llm_service.stream_chat)
        if "on_status" in sig.parameters or any(
            p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values()
        ):
            stream_kwargs["on_status"] = on_status
    except Exception:
        pass

    stream_gen = llm_service.stream_chat(llm_messages, **stream_kwargs)
    return conv, citations, stream_gen
