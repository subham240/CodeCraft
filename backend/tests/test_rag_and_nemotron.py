from __future__ import annotations

import asyncio
from pathlib import Path

import httpx
import pytest

from app.core.config import get_settings
from app.models.repository import Repository, RepositoryFile
from app.services.llm_service import LLMAPIError, LLMService
from app.services.rag_service import build_verified_citations, format_evidence_context
from app.services.vector_service import VectorService


def test_vector_service_repo_filtering_and_cleanup(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    chroma_dir = tmp_path / "chroma_vec_test"
    chroma_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("CHROMA_PERSIST_DIR", chroma_dir.as_posix())
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "codecraft_nemotron_35_embed_8b_v1")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "4096")
    get_settings.cache_clear()

    vs = VectorService()
    chunks = [
        {
            "chunk_id": "repoA:app.py:1-5:0",
            "repository_id": "repoA",
            "file_path": "app.py",
            "source_type": "code",
            "modality": "text",
            "language": "python",
            "symbol_name": "login",
            "parent_symbol": "AuthService",
            "symbol_type": "method",
            "start_line": 1,
            "end_line": 5,
            "commit_sha": "abc1234",
            "content_hash": "hashA",
            "embedding_model": "nvidia/nemotron-3.5-embed-8b",
            "token_count": 24,
            "imports": ["jwt"],
            "document": "File: app.py | Language: python\ndef login(): pass",
        },
        {
            "chunk_id": "repoB:other.py:1-5:0",
            "repository_id": "repoB",
            "file_path": "other.py",
            "source_type": "code",
            "modality": "text",
            "language": "python",
            "symbol_name": "logout",
            "parent_symbol": "other",
            "symbol_type": "function",
            "start_line": 1,
            "end_line": 5,
            "commit_sha": "def5678",
            "content_hash": "hashB",
            "embedding_model": "nvidia/nemotron-3.5-embed-8b",
            "token_count": 20,
            "imports": [],
            "document": "File: other.py | Language: python\ndef logout(): pass",
        },
    ]
    vec_a = [1.0] + [0.0] * 4095
    vec_b = [0.99, 0.01] + [0.0] * 4094
    embeddings = [vec_a, vec_b]
    assert vs.upsert_chunks(chunks, embeddings) == 2

    res_a = vs.query_repository("repoA", vec_a, top_k=5)
    assert len(res_a) == 1
    assert res_a[0]["file_path"] == "app.py"
    assert res_a[0]["parent_symbol"] == "AuthService"
    assert res_a[0]["commit_sha"] == "abc1234"
    assert res_a[0]["content_hash"] == "hashA"
    assert res_a[0]["embedding_model"] == "nvidia/nemotron-3.5-embed-8b"

    vs.delete_repository_vectors("repoA")
    res_a_after = vs.query_repository("repoA", vec_a, top_k=5)
    assert res_a_after == []

    res_b = vs.query_repository("repoB", vec_a, top_k=5)
    assert len(res_b) == 1
    get_settings.cache_clear()


def test_llm_error_handling_and_sanitization(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "")
    get_settings.cache_clear()

    svc = LLMService()
    with pytest.raises(LLMAPIError) as exc_info:
        asyncio.run(svc.complete([{"role": "user", "content": "hi"}]))
    assert exc_info.value.status_code == 503

    assert svc.sanitize_output("<think>secret thought</think>Final answer.") == "Final answer."

    mapped_401 = svc._map_http_error(401, "Unauthorized")
    assert mapped_401.status_code == 502
    mapped_429 = svc._map_http_error(429, "Rate limit")
    assert mapped_429.status_code == 429

    get_settings.cache_clear()


def test_rag_prompt_isolation_and_citation_verification(client):
    _tc, TestSession, _repos_dir = client
    db = TestSession()
    try:
        # Register quick dummy repo + file directly
        from app.models.user import User

        user = User(full_name="Tester", email="cit@example.com", hashed_password="x")
        db.add(user)
        db.flush()
        repo = Repository(
            id="cit-repo",
            owner_id=user.id,
            name="cit",
            full_name="demo/cit",
            github_url="https://github.com/demo/cit",
            status="completed",
        )
        db.add(repo)
        db.add(
            RepositoryFile(
                repository_id="cit-repo",
                path="src/auth.py",
                language="python",
                category="backend",
                size_bytes=200,
                line_count=20,
            )
        )
        db.commit()

        chunks = [
            {
                "file_path": "src/auth.py",
                "start_line": 5,
                "end_line": 999,  # intentionally out of bounds -> should clamp to 20
                "language": "python",
                "symbol_name": "check_pw",
                "symbol_type": "function",
                "snippet": "def check_pw(): return True",
            },
            {
                "file_path": "nonexistent/fake.py",
                "start_line": 1,
                "end_line": 10,
                "language": "python",
                "symbol_name": "fake",
                "symbol_type": "function",
                "snippet": "fake",
            },
        ]
        citations = build_verified_citations(db, "cit-repo", chunks)
        assert len(citations) == 1
        assert citations[0].file_path == "src/auth.py"
        assert citations[0].end_line == 20

        ctx = format_evidence_context(chunks[:1])
        assert 'type="untrusted_data"' in ctx
        assert "[SOURCE #1 | src/auth.py:5-999" in ctx
    finally:
        db.close()


def test_kimi_payload_reasoning_effort_tools_json_and_streaming_usage(monkeypatch: pytest.MonkeyPatch):
    import json

    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-unit-test-token-123456")
    monkeypatch.delenv("NVIDIA_CHAT_MODEL", raising=False)
    monkeypatch.delenv("NVIDIA_MODEL", raising=False)
    monkeypatch.setenv("NVIDIA_REASONING_EFFORT", "high")
    get_settings.cache_clear()

    cfg = get_settings()
    assert cfg.NVIDIA_CHAT_MODEL == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert cfg.NVIDIA_MODEL == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert cfg.EMBEDDING_MODEL == "nvidia/nemotron-3.5-embed-8b"

    svc = LLMService()

    payload_no_think = svc._build_payload([{"role": "user", "content": "hello"}], stream=True, enable_thinking=False)
    assert payload_no_think["model"] == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert "chat_template_kwargs" not in payload_no_think
    assert "enable_thinking" not in payload_no_think
    assert payload_no_think["reasoning_effort"] == "none"
    assert payload_no_think["stream_options"] == {"include_usage": True}

    payload_think = svc._build_payload([{"role": "user", "content": "hello"}], stream=False, enable_thinking=True)
    assert payload_think["reasoning_effort"] == "high"
    assert "chat_template_kwargs" not in payload_think

    class FakeStreamResponse:
        def __init__(self, status_code: int, lines: list[str] | None = None):
            self.status_code = status_code
            self._lines = lines or []
            self.headers: dict[str, str] = {}

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def aread(self) -> bytes:
            return b"rate limited"

        async def aiter_lines(self):
            for ln in self._lines:
                yield ln

    attempts = {"count": 0}
    sse_lines = [
        f"data: {json.dumps({'choices': [{'delta': {'reasoning_content': 'hidden chain'}}]})}",
        f"data: {json.dumps({'choices': [{'delta': {'content': '<thi'}}]})}",
        f"data: {json.dumps({'choices': [{'delta': {'content': 'nk>internal reasoning</thi'}}]})}",
        f"data: {json.dumps({'choices': [{'delta': {'content': 'nk>Visible '}}]})}",
        f"data: {json.dumps({'choices': [{'delta': {'content': 'Answer!'}}]})}",
        f"data: {json.dumps({'choices': [], 'usage': {'prompt_tokens': 30, 'completion_tokens': 12, 'total_tokens': 42, 'completion_tokens_details': {'reasoning_tokens': 5}}})}",
        "data: [DONE]",
    ]

    class FakeAsyncClient:
        def __init__(self, **_kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        def stream(self, *_args, **_kw):
            attempts["count"] += 1
            if attempts["count"] == 1:
                return FakeStreamResponse(429)
            return FakeStreamResponse(200, sse_lines)

        async def post(self, _url, **_kw):
            req_payload = _kw.get("json") or {}

            class _Resp:
                status_code = 200
                headers = {}

                def json(self):
                    if req_payload.get("tools"):
                        return {
                            "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
                            "choices": [
                                {
                                    "finish_reason": "tool_calls",
                                    "message": {
                                        "content": "",
                                        "tool_calls": [
                                            {
                                                "id": "call-1",
                                                "type": "function",
                                                "function": {"name": "read_file", "arguments": '{"path":"app.py"}'},
                                            }
                                        ],
                                    },
                                }
                            ],
                            "usage": {"prompt_tokens": 50, "completion_tokens": 20, "total_tokens": 70},
                        }
                    return {
                        "model": "nvidia/nemotron-3.5-super-vl-120b-a12b",
                        "choices": [
                            {
                                "finish_reason": "stop",
                                "message": {"content": '{"status":"ok","items":[1,2]}'},
                            }
                        ],
                        "usage": {"prompt_tokens": 40, "completion_tokens": 10, "total_tokens": 50},
                    }

            return _Resp()

    async def fast_sleep(_sec):
        return None

    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)
    monkeypatch.setattr(asyncio, "sleep", fast_sleep)

    async def collect():
        out = []
        statuses = []

        async def on_status(msg: str):
            statuses.append(msg)

        async for tok in svc.stream_chat(
            [{"role": "user", "content": "hi"}],
            enable_thinking=True,
            on_status=on_status,
        ):
            out.append(tok)
        return "".join(out), statuses

    text, statuses = asyncio.run(collect())
    assert attempts["count"] == 2
    assert len(statuses) == 1 and "HTTP 429" in statuses[0]
    assert "<think>" not in text
    assert "hidden chain" not in text
    assert "internal reasoning" not in text
    assert text == "Visible Answer!"
    assert svc.last_stream_usage is not None
    assert svc.last_stream_usage.total_tokens == 42
    assert svc.last_stream_usage.reasoning_tokens == 5
    assert svc.recent_error_active is False

    # Verify degraded health reporting after upstream 503 failure
    svc._record_failure("NVIDIA NIM queue overloaded for nvidia/nemotron-3.5-super-vl-120b-a12b (HTTP 503 max queue wait reached).")
    assert svc.recent_error_active is True

    class FakeModelsClient:
        def __init__(self, **_kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def get(self, *_args, **_kw):
            class _R:
                status_code = 200

                def json(self):
                    return {"data": [{"id": "nvidia/nemotron-3.5-super-vl-120b-a12b"}]}

            return _R()

    monkeypatch.setattr(httpx, "AsyncClient", FakeModelsClient)
    st, detail = asyncio.run(svc.check_status())
    assert st == "degraded" and "503" in detail
    svc._record_success()
    st_ok, detail_ok = asyncio.run(svc.check_status())
    assert st_ok == "online" and "nvidia/nemotron-3.5-super-vl-120b-a12b" in detail_ok
    monkeypatch.setattr(httpx, "AsyncClient", FakeAsyncClient)

    # Verify tool calling & structured JSON helpers
    tool_res = asyncio.run(
        svc.complete_with_tools(
            [{"role": "user", "content": "Read app.py"}],
            tools=[{"type": "function", "function": {"name": "read_file", "parameters": {"type": "object"}}}],
        )
    )
    assert tool_res.finish_reason == "tool_calls"
    assert tool_res.tool_calls[0]["function"]["name"] == "read_file"
    assert tool_res.usage.total_tokens == 70

    json_res = asyncio.run(svc.complete_json([{"role": "user", "content": "Return JSON"}]))
    assert json_res == {"status": "ok", "items": [1, 2]}
    get_settings.cache_clear()


def test_user_settings_propagation_and_search_validation(client):
    tc, TestSession, _repos_dir = client
    from app.services.rag_service import load_user_llm_params

    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "Cfg User", "email": "cfg@codecraft.dev", "password": "Password!123"},
    )
    token = reg.json()["access_token"]
    uid = reg.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {token}"}

    upd = tc.put(
        "/api/settings",
        json={
            "retrieval_top_k": 14,
            "nvidia_temperature": 0.65,
            "nvidia_max_tokens": 2048,
            "nvidia_enable_thinking": True,
        },
        headers=headers,
    )
    assert upd.status_code == 200
    assert upd.json()["retrieval_top_k"] == 14

    db = TestSession()
    try:
        top_k, temp, max_tok, thinking = load_user_llm_params(db, uid)
        assert top_k == 14
        assert abs(temp - 0.65) < 1e-6
        assert max_tok == 2048
        assert thinking is True
    finally:
        db.close()


def test_token_budget_caps_prompt_trim_and_quota_429_no_retry(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-unit-test-token-123456")
    monkeypatch.setenv("NVIDIA_MAX_TOKENS_CAP", "1536")
    monkeypatch.setenv("NVIDIA_MAX_PROMPT_TOKENS", "500")
    monkeypatch.setenv("NVIDIA_SESSION_TOKEN_BUDGET", "5000")
    get_settings.cache_clear()

    svc = LLMService()
    long_history = [
        {"role": "system", "content": "You are CodeCraft AI Mentor."},
        {"role": "user", "content": "old question " * 120},
        {"role": "assistant", "content": "old answer " * 120},
        {"role": "user", "content": "Latest question about auth " + ("def login(): pass\n" * 180)},
    ]
    payload = svc._build_payload(long_history, stream=False, max_tokens=4096)
    assert payload["max_tokens"] == 1536
    # Old middle history dropped, final user context trimmed within prompt token budget
    assert len(payload["messages"]) == 2
    from app.utils.tokenizer import count_tokens

    total_prompt_toks = sum(count_tokens(m["content"]) + 6 for m in payload["messages"])
    assert total_prompt_toks <= 500

    # Quota/credit exhaustion 429 must fail immediately in 1 attempt (zero retry burn)
    calls = {"n": 0}

    class Quota429Client:
        def __init__(self, **_kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return False

        async def post(self, *_args, **_kw):
            calls["n"] += 1

            class _Resp:
                status_code = 429
                text = '{"error":"Monthly credit quota exhausted"}'
                headers = {"Retry-After": "10"}

            return _Resp()

    monkeypatch.setattr(httpx, "AsyncClient", Quota429Client)
    with pytest.raises(LLMAPIError) as quota_exc:
        asyncio.run(svc.complete([{"role": "user", "content": "hi"}]))
    assert quota_exc.value.status_code == 429
    assert "quota" in str(quota_exc.value).lower() or "credit" in str(quota_exc.value).lower()
    assert calls["n"] == 1

    # Session budget limit blocks call before touching network
    svc.usage_totals["total_tokens"] = 5000
    with pytest.raises(LLMAPIError) as budget_exc:
        asyncio.run(svc.complete([{"role": "user", "content": "hi"}]))
    assert budget_exc.value.status_code == 429
    assert "session token budget" in str(budget_exc.value).lower()
    get_settings.cache_clear()
