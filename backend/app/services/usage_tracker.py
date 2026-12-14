from __future__ import annotations

from typing import Optional

from app.core.logging import logger
from app.database import session as db_session_mod
from app.models.analysis import ApiUsageRecord


def record_api_usage(
    *,
    service: str,
    model: str,
    operation: str,
    requests_count: int = 1,
    prompt_tokens: int = 0,
    completion_tokens: int = 0,
    reasoning_tokens: int = 0,
    total_tokens: int = 0,
    status: str = "success",
    user_id: Optional[str] = None,
) -> None:
    """Persist real LLM or embedding request/token telemetry into SQLite without breaking offline tests."""
    db = db_session_mod.SessionLocal()
    try:
        rec = ApiUsageRecord(
            user_id=user_id,
            service=service[:24],
            model=(model or "unknown")[:120],
            operation=operation[:48],
            requests_count=max(0, int(requests_count)),
            prompt_tokens=max(0, int(prompt_tokens)),
            completion_tokens=max(0, int(completion_tokens)),
            reasoning_tokens=max(0, int(reasoning_tokens)),
            total_tokens=max(0, int(total_tokens or (prompt_tokens + completion_tokens))),
            status=status[:24],
        )
        db.add(rec)
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.debug("Skipped persistent API usage write: %s", exc)
    finally:
        db.close()
