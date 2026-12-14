from __future__ import annotations

import re
from pathlib import Path
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.repository import CodeSymbol, Repository, RepositoryFile
from app.prompts.system_prompts import EXECUTION_FLOW_PROMPT
from app.schemas.analysis import ExecutionFlowRequest, ExecutionFlowResponse
from app.services.llm_service import LLMAPIError, llm_service
from app.services.rag_service import load_user_llm_params
from app.utils.path_security import safe_join_repo_path

FRONTEND_HTTP_RE = re.compile(
    r"""(?:fetch|axios\.(?:get|post|put|delete|patch)|apiClient\.(?:get|post|put|delete|patch))\(\s*["'`]([^"'`]+)["'`]""",
    re.IGNORECASE,
)


def _sanitize_mermaid_id(raw: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9_]", "_", raw)
    if not cleaned or cleaned[0].isdigit():
        cleaned = f"n_{cleaned}"
    return cleaned[:40]


async def analyze_execution_flow(
    db: Session, repo: Repository, payload: ExecutionFlowRequest, user_id: Optional[str] = None
) -> ExecutionFlowResponse:
    settings = get_settings()
    _top_k, temp, max_tokens, thinking = load_user_llm_params(db, user_id)
    symbols = db.query(CodeSymbol).filter(CodeSymbol.repository_id == repo.id).all()
    files = db.query(RepositoryFile).filter(RepositoryFile.repository_id == repo.id).all()

    sym_by_name: Dict[str, List[CodeSymbol]] = {}
    for sym in symbols:
        sym_by_name.setdefault(sym.name, []).append(sym)
        sym_by_name.setdefault(sym.qualified_name, []).append(sym)

    # 1. Identify entry points
    entry_points: List[Dict[str, Any]] = []
    seen_entry = set()
    for ep_path in repo.entry_points or []:
        file_syms = [s for s in symbols if s.file_path == ep_path]
        main_sym = next((s for s in file_syms if s.name in {"main", "app", "create_app", "App"}), None)
        entry_name = main_sym.qualified_name if main_sym else Path(ep_path).name
        key = (ep_path, entry_name)
        if key not in seen_entry:
            seen_entry.add(key)
            entry_points.append(
                {
                    "file_path": ep_path,
                    "symbol": entry_name,
                    "kind": "application_entry",
                    "line": main_sym.start_line if main_sym else 1,
                }
            )

    for route in repo.api_endpoints or []:
        key = (route.get("file_path", ""), route.get("handler", ""))
        if key not in seen_entry:
            seen_entry.add(key)
            entry_points.append(
                {
                    "file_path": route.get("file_path", ""),
                    "symbol": route.get("handler", "handler"),
                    "kind": f"api_route:{route.get('method', 'GET')} {route.get('path', '/')}",
                    "line": route.get("line", 1),
                }
            )

    # 2. Trace static call chains from selected or primary entry symbol
    roots: List[CodeSymbol] = []
    if payload.entry_symbol and payload.entry_symbol in sym_by_name:
        roots = sym_by_name[payload.entry_symbol][:2]
    elif payload.file_path:
        roots = [s for s in symbols if s.file_path == payload.file_path][:5]
    else:
        for ep in entry_points[:5]:
            matches = [
                s
                for s in symbols
                if s.file_path == ep["file_path"] and (s.qualified_name == ep["symbol"] or s.name == ep["symbol"])
            ]
            roots.extend(matches[:1])
        if not roots:
            roots = [s for s in symbols if s.calls][:5]

    call_paths: List[Dict[str, Any]] = []
    visited_edges = set()

    def _walk_calls(current: CodeSymbol, depth: int, path_chain: List[str]) -> None:
        if depth >= payload.max_depth or len(call_paths) >= 45:
            return
        for callee_name in current.calls or []:
            candidates = sym_by_name.get(callee_name, [])
            if not candidates:
                continue
            target = candidates[0]
            if target.id == current.id:
                continue
            edge_key = (current.file_path, current.qualified_name, target.file_path, target.qualified_name)
            if edge_key in visited_edges:
                continue
            visited_edges.add(edge_key)
            next_chain = path_chain + [f"{target.file_path}::{target.qualified_name}"]
            call_paths.append(
                {
                    "from_file": current.file_path,
                    "from_symbol": current.qualified_name,
                    "from_line": current.start_line,
                    "to_file": target.file_path,
                    "to_symbol": target.qualified_name,
                    "to_line": target.start_line,
                    "depth": depth + 1,
                    "chain": next_chain,
                }
            )
            _walk_calls(target, depth + 1, next_chain)

    for root in roots:
        _walk_calls(root, 0, [f"{root.file_path}::{root.qualified_name}"])

    # 3. Frontend -> Backend request flows (static URL pattern correlation)
    frontend_backend_flows: List[Dict[str, Any]] = []
    if repo.local_path:
        backend_routes = repo.api_endpoints or []
        frontend_files = [f for f in files if f.category == "frontend" and f.language in {"javascript", "typescript", "tsx"}]
        for ff in frontend_files[:40]:
            try:
                p = safe_join_repo_path(repo.local_path, ff.path)
                content = p.read_text(encoding="utf-8", errors="replace")
            except Exception:
                continue
            for m in FRONTEND_HTTP_RE.finditer(content):
                url_str = m.group(1)
                line_num = content[: m.start()].count("\n") + 1
                matched_route = next(
                    (
                        r
                        for r in backend_routes
                        if r.get("path") and (r["path"] in url_str or url_str.rstrip("/") in r["path"])
                    ),
                    None,
                )
                frontend_backend_flows.append(
                    {
                        "frontend_file": ff.path,
                        "frontend_line": line_num,
                        "request_target": url_str,
                        "matched_backend_route": matched_route,
                    }
                )
                if len(frontend_backend_flows) >= 25:
                    break

    # 4. Generate valid Mermaid sequenceDiagram
    mermaid_lines = ["sequenceDiagram"]
    participants: Dict[str, str] = {}

    def _participant(label: str) -> str:
        pid = _sanitize_mermaid_id(label)
        if pid not in participants:
            participants[pid] = label
            safe_label = label.replace('"', "'")
            mermaid_lines.append(f'    participant {pid} as "{safe_label}"')
        return pid

    if call_paths:
        for edge in call_paths[:16]:
            src = _participant(f"{Path(edge['from_file']).name}:{edge['from_symbol']}")
            dst = _participant(f"{Path(edge['to_file']).name}:{edge['to_symbol']}")
            mermaid_lines.append(f"    {src}->>{dst}: calls {edge['to_symbol']}() [L{edge['from_line']}]")
    elif frontend_backend_flows:
        for flow in frontend_backend_flows[:12]:
            src = _participant(Path(flow["frontend_file"]).name)
            dst_name = (
                f"{flow['matched_backend_route']['file_path']}"
                if flow["matched_backend_route"]
                else "Backend API"
            )
            dst = _participant(dst_name)
            mermaid_lines.append(f"    {src}->>{dst}: {flow['request_target']}")
    else:
        u = _participant("User / Caller")
        app_node = _participant(entry_points[0]["file_path"] if entry_points else repo.name)
        mermaid_lines.append(f"    {u}->>{app_node}: Entry invocation (no multi-hop static calls detected)")

    mermaid_diagram = "\n".join(mermaid_lines)

    # 5. Optional AI summary via Nemotron 3.5 Super VL 120B
    ai_explanation: Optional[str] = None
    if payload.include_ai_summary and settings.nvidia_configured:
        summary_context = (
            f"Repository: {repo.full_name}\n"
            f"Entry Points: {entry_points[:6]}\n"
            f"Static Call Paths: {call_paths[:10]}\n"
            f"Frontend-Backend Flows: {frontend_backend_flows[:6]}\n"
        )
        try:
            ai_explanation = await llm_service.complete(
                [
                    {"role": "system", "content": EXECUTION_FLOW_PROMPT},
                    {
                        "role": "user",
                        "content": f"Explain the statically inferred execution flow for `{repo.full_name}`:\n\n{summary_context}",
                    },
                ],
                temperature=temp,
                max_tokens=min(max_tokens, 900),
                enable_thinking=thinking,
            )
        except LLMAPIError as exc:
            ai_explanation = f"AI summary unavailable: {exc}"

    return ExecutionFlowResponse(
        repository_id=repo.id,
        analysis_type="statically_inferred",
        disclaimer=(
            "Execution paths are statically inferred from Tree-sitter AST call relationships, "
            "imports, and route patterns. Repository code was not executed."
        ),
        entry_points=entry_points[:25],
        call_paths=call_paths,
        frontend_backend_flows=frontend_backend_flows,
        mermaid_diagram=mermaid_diagram,
        ai_explanation=ai_explanation,
    )
