from __future__ import annotations

import json
import re
from typing import List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.repository import CodeSymbol, Repository
from app.prompts.system_prompts import IMPROVEMENT_PROMPT
from app.schemas.analysis import ImprovementRequest, ImprovementResponse
from app.services.llm_service import llm_service
from app.services.rag_service import load_user_llm_params
from app.services.repository_analyzer import read_repository_file


def _parse_json_object(raw: str) -> dict:
    cleaned = raw.strip()
    fence = re.search(r"```(?:json)?\s*(\{[\s\S]*\})\s*```", cleaned)
    if fence:
        cleaned = fence.group(1)
    elif not cleaned.startswith("{"):
        obj = re.search(r"(\{[\s\S]*\})", cleaned)
        if obj:
            cleaned = obj.group(1)
    try:
        data = json.loads(cleaned)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _detect_local_duplication_notes(db: Session, repo_id: str, file_path: str, code_text: str) -> List[str]:
    notes: List[str] = []
    lines = [ln.strip() for ln in code_text.splitlines() if len(ln.strip()) > 24]
    if len(lines) > 120:
        notes.append(f"Selected block is {len(lines)} non-empty lines; consider decomposing into smaller helpers.")

    # Check identical multi-line signatures or duplicate helper names across repo
    sym_names = [
        s.name
        for s in db.query(CodeSymbol)
        .filter(CodeSymbol.repository_id == repo_id, CodeSymbol.file_path == file_path)
        .all()
    ]
    if sym_names:
        duplicates = (
            db.query(CodeSymbol)
            .filter(
                CodeSymbol.repository_id == repo_id,
                CodeSymbol.file_path != file_path,
                CodeSymbol.name.in_(sym_names),
            )
            .all()
        )
        for dup in duplicates[:5]:
            notes.append(f"Symbol `{dup.name}` also appears in `{dup.file_path}:{dup.start_line}` (check for duplicated logic).")
    return notes


async def generate_code_improvement(
    db: Session, repo: Repository, payload: ImprovementRequest, user_id: Optional[str] = None
) -> ImprovementResponse:
    settings = get_settings()
    _top_k, temp, max_tokens, thinking = load_user_llm_params(db, user_id)
    content = read_repository_file(repo, payload.file_path)
    lines = content.splitlines()

    original_code = content
    if payload.symbol_name:
        sym = (
            db.query(CodeSymbol)
            .filter(
                CodeSymbol.repository_id == repo.id,
                CodeSymbol.file_path == payload.file_path,
                (CodeSymbol.qualified_name == payload.symbol_name) | (CodeSymbol.name == payload.symbol_name),
            )
            .first()
        )
        if sym:
            original_code = "\n".join(lines[sym.start_line - 1 : sym.end_line])
    elif len(lines) > 120:
        original_code = "\n".join(lines[:120])

    dup_notes = _detect_local_duplication_notes(db, repo.id, payload.file_path, original_code)

    llm_service.last_usage = None
    raw_resp = await llm_service.complete(
        [
            {"role": "system", "content": IMPROVEMENT_PROMPT},
            {
                "role": "user",
                "content": (
                    f"Repository: {repo.full_name}\n"
                    f"File: {payload.file_path}\n"
                    f"Focus: {payload.focus}\n"
                    + (f"Target Symbol: {payload.symbol_name}\n" if payload.symbol_name else "")
                    + f"\n<repository_context type=\"untrusted_data\">\n```\n{original_code}\n```\n</repository_context>"
                ),
            },
        ],
        temperature=temp,
        max_tokens=min(max_tokens, 1280),
        enable_thinking=thinking,
        response_format={"type": "json_object"},
    )
    usage_dict = (
        llm_service.last_usage.to_dict()
        if llm_service.last_usage and llm_service.last_usage.total_tokens > 0
        else None
    )

    parsed = _parse_json_object(raw_resp)
    suggested_code = str(parsed.get("suggested_code") or original_code)
    explanation = str(parsed.get("explanation") or raw_resp)
    expected_benefit = str(
        parsed.get("expected_benefit") or "Improved clarity, maintainability, and defensive error handling."
    )
    potential_risks = str(
        parsed.get("potential_risks") or "Verify behavior with unit tests before applying changes manually."
    )

    return ImprovementResponse(
        repository_id=repo.id,
        file_path=payload.file_path,
        symbol_name=payload.symbol_name,
        original_code=original_code,
        suggested_code=suggested_code,
        explanation=explanation,
        expected_benefit=expected_benefit,
        potential_risks=potential_risks,
        duplication_notes=dup_notes,
        model_used=settings.NVIDIA_CHAT_MODEL,
        token_usage=usage_dict,
    )
