import asyncio
import json
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.repositories import ensure_repo_usable, get_owned_repo
from app.core.config import get_settings
from app.core.rate_limit import limiter
from app.core.security import get_current_user
from app.database import session as db_session_mod
from app.database.session import get_db
from app.models.conversation import Conversation, Message
from app.models.repository import Repository
from app.models.user import User
from app.schemas.chat import (
    ChatRequest,
    ConversationResponse,
    ExplainRequest,
    ExplainResponse,
    MessageResponse,
)
from app.services.chat_service import (
    delete_conversations_for_repo,
    explain_code_target,
    list_conversations_for_repo,
)
from app.services.embedding_service import EmbeddingAPIError
from app.services.llm_service import LLMAPIError, llm_service
from app.services.rag_service import prepare_and_stream_rag_chat, run_rag_chat_non_stream

router = APIRouter(tags=["AI Mentor & Explanation"])


@router.post("/api/chat/{repo_id}")
@limiter.limit("30/minute")
async def chat_with_repository(
    request: Request,
    repo_id: str,
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    ensure_repo_usable(repo)

    if not payload.stream:
        try:
            conv, _user_msg, assistant_msg = await run_rag_chat_non_stream(
                db=db,
                repo=repo,
                user_id=current_user.id,
                question=payload.message,
                conversation_id=payload.conversation_id,
                top_k=payload.top_k,
            )
            return {
                "conversation_id": conv.id,
                "message": MessageResponse.model_validate(assistant_msg).model_dump(mode="json"),
            }
        except (LLMAPIError, EmbeddingAPIError) as exc:
            raise HTTPException(status_code=exc.status_code, detail=str(exc))

    settings = get_settings()
    if not settings.nvidia_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="NVIDIA_API_KEY is not configured. Add your key to D:\\CodeCraft\\backend\\.env and restart the backend.",
        )
    try:
        llm_service._check_session_budget()
    except LLMAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))

    repo_id_str = str(repo.id)
    user_id_str = str(current_user.id)
    question_text = payload.message
    conv_id_opt = payload.conversation_id
    top_k_opt = payload.top_k

    def _rollback_aborted_turn(target_conv_id: str) -> None:
        clean_db = db_session_mod.SessionLocal()
        try:
            conv_row = clean_db.query(Conversation).filter(Conversation.id == target_conv_id).first()
            if not conv_row:
                return
            msgs = (
                clean_db.query(Message)
                .filter(Message.conversation_id == target_conv_id)
                .order_by(Message.created_at.desc())
                .all()
            )
            if msgs and msgs[0].role == "user":
                clean_db.delete(msgs[0])
                clean_db.flush()
                if len(msgs) == 1:
                    clean_db.delete(conv_row)
            clean_db.commit()
        except Exception:
            clean_db.rollback()
        finally:
            clean_db.close()

    async def event_stream():
        status_queue: asyncio.Queue[Dict[str, Any]] = asyncio.Queue()

        async def _push_status(detail: str) -> None:
            await status_queue.put({"type": "status", "detail": detail})

        # Emit immediate status frame before embedding retrieval so the UI updates without waiting.
        yield f"data: {json.dumps({'type': 'status', 'detail': 'Searching repository context...'})}\n\n"

        prep_db = db_session_mod.SessionLocal()
        try:
            prep_repo = prep_db.query(Repository).filter(Repository.id == repo_id_str).first()
            if not prep_repo:
                yield f"data: {json.dumps({'type': 'error', 'detail': 'Repository no longer exists.'})}\n\n"
                return
            conv, citations, stream_gen = await prepare_and_stream_rag_chat(
                db=prep_db,
                repo=prep_repo,
                user_id=user_id_str,
                question=question_text,
                conversation_id=conv_id_opt,
                top_k=top_k_opt,
                on_status=_push_status,
            )
            conv_id = str(conv.id)
            citations_payload = [c.model_dump() for c in citations]
        except (LLMAPIError, EmbeddingAPIError) as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': str(exc)})}\n\n"
            return
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'detail': f'Failed preparing chat response: {exc}'})}\n\n"
            return
        finally:
            prep_db.close()

        meta_payload = {
            "type": "meta",
            "conversation_id": conv_id,
            "citations": citations_payload,
            "model_used": settings.NVIDIA_CHAT_MODEL,
        }
        yield f"data: {json.dumps(meta_payload)}\n\n"
        yield f"data: {json.dumps({'type': 'status', 'detail': 'Generating answer...'})}\n\n"

        chunks_acc: List[str] = []

        async def _produce_tokens() -> None:
            try:
                async for token in stream_gen:
                    await status_queue.put({"type": "token", "content": token})
                await status_queue.put({"type": "_eof"})
            except LLMAPIError as exc:
                await status_queue.put({"type": "_err", "detail": str(exc)})
            except Exception as exc:
                await status_queue.put({"type": "_err", "detail": f"Streaming interrupted: {exc}"})

        producer = asyncio.create_task(_produce_tokens())
        try:
            while True:
                item = await status_queue.get()
                kind = item.get("type")
                if kind == "status":
                    yield f"data: {json.dumps(item)}\n\n"
                elif kind == "token":
                    tok = str(item.get("content") or "")
                    if tok:
                        chunks_acc.append(tok)
                        yield f"data: {json.dumps({'type': 'token', 'content': tok})}\n\n"
                elif kind == "_err":
                    if not chunks_acc:
                        _rollback_aborted_turn(conv_id)
                    yield f"data: {json.dumps({'type': 'error', 'detail': item.get('detail') or 'Streaming failed.'})}\n\n"
                    return
                elif kind == "_eof":
                    break

            full_answer = "".join(chunks_acc).strip()
            if not full_answer:
                full_answer = "No response content was generated by the model."

            # Persist complete assistant message in SQLite only if conversation still exists
            save_db = db_session_mod.SessionLocal()
            msg_id = ""
            try:
                conv_row = save_db.query(Conversation).filter(Conversation.id == conv_id).first()
                if conv_row:
                    assistant_msg = Message(
                        conversation_id=conv_id,
                        role="assistant",
                        content=full_answer,
                        citations=citations_payload,
                        model_used=settings.NVIDIA_CHAT_MODEL,
                    )
                    save_db.add(assistant_msg)
                    conv_row.updated_at = datetime.now(timezone.utc)
                    save_db.commit()
                    save_db.refresh(assistant_msg)
                    msg_id = assistant_msg.id
            finally:
                save_db.close()

            done_payload: dict = {"type": "done", "conversation_id": conv_id, "message_id": msg_id}
            if llm_service.last_stream_usage and llm_service.last_stream_usage.total_tokens > 0:
                done_payload["usage"] = llm_service.last_stream_usage.to_dict()
            yield f"data: {json.dumps(done_payload)}\n\n"
        finally:
            if not producer.done():
                producer.cancel()

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/api/chat/history/{repo_id}", response_model=List[ConversationResponse])
def get_chat_history(
    repo_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    convs = list_conversations_for_repo(db, repo.id, current_user.id)
    return [ConversationResponse.model_validate(c) for c in convs]


@router.delete("/api/chat/history/{repo_id}")
def delete_chat_history(
    repo_id: str,
    conversation_id: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    deleted = delete_conversations_for_repo(db, repo.id, current_user.id, conversation_id=conversation_id)
    return {"deleted_conversations": deleted}


@router.post("/api/explain/{repo_id}", response_model=ExplainResponse)
@limiter.limit("20/minute")
async def explain_code(
    request: Request,
    repo_id: str,
    payload: ExplainRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    repo = get_owned_repo(db, repo_id, current_user)
    ensure_repo_usable(repo)
    try:
        return await explain_code_target(db, repo, payload, user_id=current_user.id)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))
    except LLMAPIError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc))
