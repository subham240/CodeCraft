from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import logger
from app.models.analysis import ActivityLog, BugFinding
from app.models.repository import Repository, RepositoryFile
from app.prompts.system_prompts import BUG_ANALYSIS_PROMPT
from app.services.llm_service import LLMAPIError, llm_service
from app.services.rag_service import load_user_llm_params
from app.utils.path_security import safe_join_repo_path
from app.utils.secret_filter import redact_inline_secrets

STATIC_RULES = [
    {
        "title": "Arbitrary code execution sink (`eval` / `exec`)",
        "pattern": re.compile(r"\b(eval|exec)\s*\("),
        "severity": "high",
        "confidence": "potential",
        "category": "security",
        "languages": {"python", "javascript", "typescript", "tsx"},
        "explanation": "Dynamic code evaluation can lead to remote code execution if untrusted input reaches this call.",
        "suggested_fix": "Replace eval/exec with safe parsing (e.g., json.loads, ast.literal_eval, or explicit dispatch tables).",
    },
    {
        "title": "Shell command execution with `shell=True` or `os.system`",
        "pattern": re.compile(r"(subprocess\.[A-Za-z_]+\([^)]*shell\s*=\s*True|os\.system\s*\()"),
        "severity": "critical",
        "confidence": "confirmed",
        "category": "command_injection",
        "languages": {"python"},
        "explanation": "Invoking a subshell with shell=True or os.system exposes the process to command injection if any argument is user-controlled.",
        "suggested_fix": "Pass an argument list with shell=False (e.g., subprocess.run(['cmd', arg], shell=False)).",
    },
    {
        "title": "TLS certificate verification disabled (`verify=False`)",
        "pattern": re.compile(r"verify\s*=\s*False"),
        "severity": "high",
        "confidence": "confirmed",
        "category": "security",
        "languages": {"python"},
        "explanation": "Disabling TLS verification allows man-in-the-middle interception of outbound HTTPS requests.",
        "suggested_fix": "Remove verify=False and use trusted system or custom CA certificates.",
    },
    {
        "title": "Potential SQL string interpolation",
        "pattern": re.compile(r"""(?:execute|raw|query)\(\s*(?:f["']|["'][^"']*(?:SELECT|INSERT|UPDATE|DELETE)\b[^"']*["']\s*(?:\+|%|format))""", re.IGNORECASE),
        "severity": "critical",
        "confidence": "potential",
        "category": "sql_injection",
        "languages": {"python", "javascript", "typescript", "java"},
        "explanation": "Constructing SQL queries with string formatting or concatenation risks SQL injection vulnerabilities.",
        "suggested_fix": "Use parameterized queries or ORM bind parameters instead of string interpolation.",
    },
    {
        "title": "Unsafe HTML injection sink (`dangerouslySetInnerHTML` / `innerHTML`)",
        "pattern": re.compile(r"(dangerouslySetInnerHTML|\.innerHTML\s*=)"),
        "severity": "high",
        "confidence": "potential",
        "category": "xss",
        "languages": {"javascript", "typescript", "tsx", "html"},
        "explanation": "Assigning raw HTML directly into the DOM can introduce Cross-Site Scripting (XSS) if content is not strictly sanitized.",
        "suggested_fix": "Render escaped text nodes or sanitize HTML with DOMPurify before rendering.",
    },
    {
        "title": "Bare `except:` or swallowed exception block",
        "pattern": re.compile(r"^\s*except\s*:\s*$"),
        "severity": "medium",
        "confidence": "confirmed",
        "category": "error_handling",
        "languages": {"python"},
        "explanation": "A bare except catches SystemExit and KeyboardInterrupt and hides unexpected runtime failures.",
        "suggested_fix": "Catch specific exception classes (e.g., except ValueError as exc:) and log or handle failures explicitly.",
    },
    {
        "title": "Unsafe deserialization (`pickle.loads` / `yaml.load` without SafeLoader)",
        "pattern": re.compile(r"(pickle\.loads?\(|yaml\.load\([^)]*\))"),
        "severity": "high",
        "confidence": "potential",
        "category": "deserialization",
        "languages": {"python"},
        "explanation": "Deserializing untrusted payloads with pickle or unsafe YAML loaders can trigger arbitrary object instantiation.",
        "suggested_fix": "Use yaml.safe_load() or JSON serialization for untrusted data.",
    },
]


def _extract_snippet_lines(lines: List[str], start_line: int, end_line: int, pad: int = 2) -> tuple[int, int, str]:
    s = max(1, start_line - pad)
    e = min(len(lines), end_line + pad)
    body = "\n".join(lines[s - 1 : e])
    return s, e, redact_inline_secrets(body)


def _parse_json_array(raw_text: str) -> List[Dict[str, Any]]:
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\[[\s\S]*\])\s*```", cleaned)
    if fence_match:
        cleaned = fence_match.group(1)
    elif not cleaned.startswith("["):
        arr_match = re.search(r"(\[[\s\S]*\])", cleaned)
        if arr_match:
            cleaned = arr_match.group(1)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, list) else []
    except Exception:
        return []


async def analyze_repository_bugs(
    db: Session,
    repo: Repository,
    user_id: str,
    include_ai_review: bool = True,
    max_files: int = 25,
) -> List[BugFinding]:
    settings = get_settings()
    if not repo.local_path:
        raise ValueError("Repository files are not available locally for analysis.")

    repo_files = (
        db.query(RepositoryFile)
        .filter(RepositoryFile.repository_id == repo.id)
        .order_by(RepositoryFile.is_entry_point.desc(), RepositoryFile.line_count.desc())
        .all()
    )
    valid_file_map = {rf.path: rf for rf in repo_files}

    # Clear old findings on re-scan
    db.query(BugFinding).filter(BugFinding.repository_id == repo.id).delete()
    db.commit()

    findings: List[BugFinding] = []
    seen_keys = set()

    # 1. Deterministic Static Analysis Pass
    for rf in repo_files:
        if rf.category == "tests":
            continue
        try:
            full_path = safe_join_repo_path(repo.local_path, rf.path)
            content = full_path.read_text(encoding="utf-8", errors="replace")
        except Exception:
            continue

        lines = content.splitlines()
        for rule in STATIC_RULES:
            if rf.language not in rule["languages"]:
                continue
            for idx, line in enumerate(lines, start=1):
                if rule["pattern"].search(line):
                    if "yaml.load(" in line and "SafeLoader" in line:
                        continue
                    s, e, code_ctx = _extract_snippet_lines(lines, idx, idx)
                    key = (rf.path, idx, rule["title"])
                    if key in seen_keys:
                        continue
                    seen_keys.add(key)
                    findings.append(
                        BugFinding(
                            repository_id=repo.id,
                            title=rule["title"],
                            severity=rule["severity"],
                            confidence=rule["confidence"],
                            category=rule["category"],
                            file_path=rf.path,
                            start_line=s,
                            end_line=e,
                            supporting_code=code_ctx,
                            explanation=rule["explanation"],
                            suggested_fix=rule["suggested_fix"],
                            source="static",
                        )
                    )
                    if len(findings) >= 60:
                        break

    # 2. Contextual AI Audit via NVIDIA Nemotron 3.5 Super VL 120B
    if include_ai_review and settings.nvidia_configured:
        code_files = [
            rf
            for rf in repo_files
            if rf.language in {"python", "javascript", "typescript", "tsx", "java", "c", "cpp"}
            and rf.category != "tests"
        ][: min(max_files, 5)]

        batch_blocks: List[str] = []
        file_lines_cache: Dict[str, List[str]] = {}
        char_budget = 5500
        used = 0
        for rf in code_files:
            try:
                p = safe_join_repo_path(repo.local_path, rf.path)
                raw = redact_inline_secrets(p.read_text(encoding="utf-8", errors="replace"))
            except Exception:
                continue
            lines = raw.splitlines()
            file_lines_cache[rf.path] = lines
            excerpt = "\n".join(f"{i+1}: {ln}" for i, ln in enumerate(lines[:80]))
            if used + len(excerpt) > char_budget and batch_blocks:
                break
            batch_blocks.append(f"[FILE: {rf.path} | Lines 1-{min(80, len(lines))}]\n{excerpt}")
            used += len(excerpt)

        if batch_blocks:
            _top_k, _temp, max_tokens, thinking = load_user_llm_params(db, user_id)
            try:
                raw_ai = await llm_service.complete(
                    [
                        {"role": "system", "content": BUG_ANALYSIS_PROMPT},
                        {
                            "role": "user",
                            "content": (
                                f"Inspect these source files from `{repo.full_name}` and return JSON findings.\n\n"
                                "<repository_context type=\"untrusted_data\">\n"
                                + "\n\n".join(batch_blocks)
                                + "\n</repository_context>"
                            ),
                        },
                    ],
                    temperature=0.1,
                    max_tokens=min(max_tokens, 1024),
                    enable_thinking=thinking,
                )
                ai_items = _parse_json_array(raw_ai)
                for item in ai_items[:20]:
                    fp = str(item.get("file_path") or "").strip()
                    if fp not in valid_file_map:
                        continue
                    lines = file_lines_cache.get(fp)
                    if not lines:
                        continue
                    s_line = max(1, min(int(item.get("start_line") or 1), len(lines)))
                    e_line = max(s_line, min(int(item.get("end_line") or s_line), len(lines)))
                    sev = str(item.get("severity") or "medium").lower()
                    if sev not in {"critical", "high", "medium", "low"}:
                        sev = "medium"
                    conf = str(item.get("confidence") or "potential").lower()
                    if conf not in {"confirmed", "potential"}:
                        conf = "potential"
                    title = str(item.get("title") or "Potential code issue")[:250]
                    key = (fp, s_line, title)
                    if key in seen_keys:
                        continue
                    seen_keys.add(key)
                    s, e, code_ctx = _extract_snippet_lines(lines, s_line, e_line, pad=1)
                    findings.append(
                        BugFinding(
                            repository_id=repo.id,
                            title=title,
                            severity=sev,
                            confidence=conf,
                            category=str(item.get("category") or "reliability")[:80],
                            file_path=fp,
                            start_line=s,
                            end_line=e,
                            supporting_code=code_ctx,
                            explanation=str(item.get("explanation") or "")[:1500],
                            suggested_fix=str(item.get("suggested_fix") or "")[:1500],
                            source="nemotron_ai",
                        )
                    )
            except LLMAPIError as exc:
                logger.warning(f"Nemotron AI bug review skipped: {exc}")

    for finding in findings:
        db.add(finding)

    db.add(
        ActivityLog(
            user_id=user_id,
            repository_id=repo.id,
            event_type="bug_scan",
            title=f"Bug analysis on {repo.name}",
            detail=f"Detected {len(findings)} findings",
            status="warning" if findings else "success",
        )
    )
    db.commit()

    severity_order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    saved = (
        db.query(BugFinding)
        .filter(BugFinding.repository_id == repo.id)
        .all()
    )
    return sorted(saved, key=lambda f: (severity_order.get(f.severity, 9), f.file_path, f.start_line))
