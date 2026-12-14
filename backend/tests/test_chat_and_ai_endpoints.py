from __future__ import annotations

import json
from pathlib import Path

from app.models.repository import CodeSymbol, Repository, RepositoryFile
from app.services.code_parser import parse_source_file
from app.services.llm_service import LLMAPIError, LLMCompletionResult, LLMUsage, llm_service


def _seed_ai_repo(SessionLocal, repos_dir: Path, owner_id: str) -> str:
    repo_id = "ai-test-repo"
    repo_dir = repos_dir / repo_id
    (repo_dir / "src").mkdir(parents=True, exist_ok=True)
    app_code = '''from fastapi import FastAPI

app = FastAPI()

@app.get("/items")
def get_items(limit: int = 10):
    return {"items": [], "limit": limit}
'''
    (repo_dir / "src" / "server.py").write_text(app_code, encoding="utf-8")

    db = SessionLocal()
    try:
        db.add(
            Repository(
                id=repo_id,
                owner_id=owner_id,
                name="ai-test",
                full_name="demo/ai-test",
                github_url="https://github.com/demo/ai-test",
                default_branch="main",
                local_path=str(repo_dir),
                status="completed",
                progress_percent=100,
                primary_languages={"python": 1},
                frameworks=["FastAPI"],
                entry_points=["src/server.py"],
                api_endpoints=[{"method": "GET", "path": "/items", "handler": "get_items", "file_path": "src/server.py", "line": 5}],
                total_files=1,
                indexed_files=1,
                total_functions=1,
                total_classes=0,
                total_lines=7,
            )
        )
        parsed = parse_source_file(repo_id, "src/server.py", app_code)
        db.add(
            RepositoryFile(
                repository_id=repo_id,
                path="src/server.py",
                language="python",
                category="backend",
                size_bytes=len(app_code),
                line_count=parsed.line_count,
                imports=parsed.imports,
                is_entry_point=True,
            )
        )
        for sym in parsed.symbols:
            db.add(
                CodeSymbol(
                    repository_id=repo_id,
                    file_path="src/server.py",
                    language="python",
                    name=sym.name,
                    qualified_name=sym.qualified_name,
                    symbol_type=sym.symbol_type,
                    start_line=sym.start_line,
                    end_line=sym.end_line,
                    parameters=sym.parameters,
                    calls=sym.calls,
                    imports=parsed.imports,
                    source_code=sym.source_code,
                )
            )
        db.commit()
    finally:
        db.close()
    return repo_id


def test_streaming_chat_explain_improvements_and_docs(client, monkeypatch):
    tc, TestSession, repos_dir = client

    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "AI Tester", "email": "ai@codecraft.dev", "password": "Password!123"},
    )
    token = reg.json()["access_token"]
    uid = reg.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}
    repo_id = _seed_ai_repo(TestSession, repos_dir, uid)

    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-test-mock-key-1234567890")
    from app.core.config import get_settings
    get_settings.cache_clear()

    async def fake_stream_chat(*_args, **_kwargs):
        for chunk in ["`get_items` ", "returns a list ", "at [src/server.py:5-7]."]:
            yield chunk

    async def fake_complete(messages, **_kwargs):
        sys_txt = messages[0]["content"]
        llm_service.last_usage = LLMUsage(prompt_tokens=42, completion_tokens=18, total_tokens=60)
        if "Refactoring" in sys_txt:
            return json.dumps(
                {
                    "suggested_code": "def get_items(limit: int = 10) -> dict:\n    return {'items': [], 'limit': max(1, limit)}",
                    "explanation": "Add return type annotation and guard negative limit.",
                    "expected_benefit": "Prevents invalid negative pagination limits.",
                    "potential_risks": "Callers passing 0 get 1.",
                }
            )
        if "Technical Writer" in sys_txt:
            return "# ai-test\n\nFastAPI service exposing `GET /items` in `src/server.py`."
        return "**Purpose:** Handles `GET /items` in `src/server.py` lines 5-7."

    # Bypass remote embedding call during unit test by mocking semantic query in retrieval
    monkeypatch.setattr("app.services.retrieval_service.embedding_service.embed_query", lambda _q: [0.1] * 4096)
    monkeypatch.setattr("app.services.retrieval_service.vector_service.query_repository", lambda **_kw: [])
    monkeypatch.setattr(llm_service, "stream_chat", fake_stream_chat)
    monkeypatch.setattr(llm_service, "complete", fake_complete)

    # 1. Streaming SSE chat + conversation persistence
    with tc.stream(
        "POST",
        f"/api/chat/{repo_id}",
        json={"message": "Explain get_items", "stream": True},
        headers=headers,
    ) as resp:
        assert resp.status_code == 200
        body = "".join(resp.iter_text())
        assert '"type": "meta"' in body
        assert '"nvidia/nemotron-3.5-super-vl-120b-a12b"' in body
        assert '"type": "token"' in body
        assert '"type": "done"' in body
        assert "src/server.py" in body

    hist = tc.get(f"/api/chat/history/{repo_id}", headers=headers)
    assert hist.status_code == 200
    convs = hist.json()
    assert len(convs) == 1
    assert len(convs[0]["messages"]) == 2
    assert convs[0]["messages"][1]["model_used"] == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert "get_items" in convs[0]["messages"][1]["content"]

    # 2. Explain endpoint
    exp = tc.post(
        f"/api/explain/{repo_id}",
        json={"file_path": "src/server.py", "symbol_name": "get_items"},
        headers=headers,
    )
    assert exp.status_code == 200
    assert exp.json()["model_used"] == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert exp.json()["token_usage"]["total_tokens"] == 60
    assert exp.json()["citations"][0]["file_path"] == "src/server.py"

    # 3. Improvements endpoint
    imp = tc.post(
        f"/api/improvements/{repo_id}",
        json={"file_path": "src/server.py", "symbol_name": "get_items", "focus": "error_handling"},
        headers=headers,
    )
    assert imp.status_code == 200
    assert imp.json()["model_used"] == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert "limit: int" in imp.json()["suggested_code"]

    # 4. Documentation generator endpoint
    doc = tc.post(
        f"/api/documentation/{repo_id}",
        json={"doc_type": "readme"},
        headers=headers,
    )
    assert doc.status_code == 200
    assert doc.json()["model_used"] == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert "GET /items" in doc.json()["markdown"]

    # 5. Clear chat history
    cleared = tc.delete(f"/api/chat/history/{repo_id}", headers=headers)
    assert cleared.status_code == 200
    assert cleared.json()["deleted_conversations"] == 1

    # 6. Verify SSE status notification + orphan turn rollback when upstream 503 exhausts
    async def failing_stream_chat(*_args, on_status=None, **_kwargs):
        if on_status:
            await on_status("NVIDIA NIM queue busy upstream (HTTP 503) — retrying (2/5)...")
        raise LLMAPIError(
            "NVIDIA NIM queue overloaded for nvidia/nemotron-3.5-super-vl-120b-a12b (HTTP 503 max queue wait reached). Please retry shortly.",
            status_code=503,
        )
        yield ""  # pragma: no cover

    monkeypatch.setattr(llm_service, "stream_chat", failing_stream_chat)
    with tc.stream(
        "POST",
        f"/api/chat/{repo_id}",
        json={"message": "Trigger overload test", "stream": True},
        headers=headers,
    ) as err_resp:
        assert err_resp.status_code == 200
        err_body = "".join(err_resp.iter_text())
        assert '"type": "status"' in err_body
        assert '"type": "error"' in err_body
        assert "HTTP 503" in err_body

    hist_after_err = tc.get(f"/api/chat/history/{repo_id}", headers=headers)
    assert hist_after_err.status_code == 200
    assert hist_after_err.json() == []
    get_settings.cache_clear()
