from __future__ import annotations

import asyncio
from pathlib import Path

from app.models.repository import CodeSymbol, Repository, RepositoryFile
from app.services.code_parser import parse_source_file


def _seed_sample_repo(SessionLocal, repos_dir: Path, owner_id: str) -> str:
    repo_id = "sample-repo-1"
    repo_path = repos_dir / repo_id
    (repo_path / "app").mkdir(parents=True, exist_ok=True)

    main_py = '''from fastapi import FastAPI
from app.auth import verify_user

app = FastAPI()

@app.post("/login")
def login_endpoint(username: str):
    return verify_user(username)
'''
    auth_py = '''import subprocess

def verify_user(username: str) -> bool:
    if username == "admin":
        subprocess.run(f"echo {username}", shell=True)
    return True
'''
    (repo_path / "app" / "main.py").write_text(main_py, encoding="utf-8")
    (repo_path / "app" / "auth.py").write_text(auth_py, encoding="utf-8")

    db = SessionLocal()
    try:
        repo = Repository(
            id=repo_id,
            owner_id=owner_id,
            name="sample-repo",
            full_name="demo/sample-repo",
            github_url="https://github.com/demo/sample-repo",
            default_branch="main",
            local_path=str(repo_path),
            status="completed",
            progress_percent=100,
            primary_languages={"python": 2},
            frameworks=["FastAPI"],
            databases=["SQLite"],
            entry_points=["app/main.py"],
            api_endpoints=[{"method": "POST", "path": "/login", "handler": "login_endpoint", "file_path": "app/main.py", "line": 6}],
            total_files=2,
            indexed_files=2,
            total_functions=2,
            total_classes=0,
            total_lines=15,
        )
        db.add(repo)

        for rel, txt in [("app/main.py", main_py), ("app/auth.py", auth_py)]:
            parsed = parse_source_file(repo_id, rel, txt)
            db.add(
                RepositoryFile(
                    repository_id=repo_id,
                    path=rel,
                    language=parsed.language,
                    category="backend",
                    size_bytes=len(txt),
                    line_count=parsed.line_count,
                    imports=parsed.imports,
                    is_entry_point=(rel == "app/main.py"),
                )
            )
            for sym in parsed.symbols:
                db.add(
                    CodeSymbol(
                        repository_id=repo_id,
                        file_path=rel,
                        language=parsed.language,
                        name=sym.name,
                        qualified_name=sym.qualified_name,
                        symbol_type=sym.symbol_type,
                        start_line=sym.start_line,
                        end_line=sym.end_line,
                        parameters=sym.parameters,
                        return_type=sym.return_type,
                        calls=sym.calls,
                        imports=parsed.imports,
                        source_code=sym.source_code,
                    )
                )
        db.commit()
    finally:
        db.close()
    return repo_id


def test_full_api_workflow_and_ownership(client):
    tc, TestSession, repos_dir = client

    # Health check & services health check
    h = tc.get("/api/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    hs = tc.get("/api/health/services")
    assert hs.status_code == 200
    svc_names = {s["name"] for s in hs.json()["services"]}
    assert {"Backend API", "SQLite", "ChromaDB", "Embedding Service", "NVIDIA API"} <= svc_names

    # Register User A & User B
    reg_a = tc.post(
        "/api/auth/register",
        json={"full_name": "User A", "email": "a@example.com", "password": "Password!123"},
    )
    tok_a = reg_a.json()["access_token"]
    uid_a = reg_a.json()["user"]["id"]

    reg_b = tc.post(
        "/api/auth/register",
        json={"full_name": "User B", "email": "b@example.com", "password": "Password!123"},
    )
    tok_b = reg_b.json()["access_token"]

    repo_id = _seed_sample_repo(TestSession, repos_dir, uid_a)

    # User B cannot access User A's repo
    forbid = tc.get(f"/api/repositories/{repo_id}", headers={"Authorization": f"Bearer {tok_b}"})
    assert forbid.status_code == 404

    # User A explores tree, file, traversal protection, functions, keyword search, architecture, execution flow, bugs
    headers_a = {"Authorization": f"Bearer {tok_a}"}
    cfg_res = tc.get("/api/settings", headers=headers_a)
    assert cfg_res.status_code == 200
    assert cfg_res.json()["nvidia_model"] == "nvidia/nemotron-3.5-super-vl-120b-a12b"
    assert cfg_res.json()["embedding_provider"] == "nvidia"
    assert cfg_res.json()["embedding_dimensions"] == 4096
    assert cfg_res.json()["embedding_model"] == "nvidia/nemotron-3.5-embed-8b"
    tree = tc.get(f"/api/repositories/{repo_id}/tree", headers=headers_a)
    assert tree.status_code == 200
    assert tree.json()[0]["name"] == "app"

    file_ok = tc.get(f"/api/repositories/{repo_id}/file", params={"path": "app/main.py"}, headers=headers_a)
    assert file_ok.status_code == 200
    assert "login_endpoint" in file_ok.json()["content"]

    traversal = tc.get(f"/api/repositories/{repo_id}/file", params={"path": "../../secret.txt"}, headers=headers_a)
    assert traversal.status_code == 400

    funcs = tc.get(f"/api/functions/{repo_id}", headers=headers_a)
    assert funcs.status_code == 200
    assert any(f["name"] == "verify_user" for f in funcs.json())

    search = tc.post(
        f"/api/search/{repo_id}",
        json={"query": "verify_user", "mode": "keyword"},
        headers=headers_a,
    )
    assert search.status_code == 200
    assert search.json()["total_results"] >= 1

    flow = tc.post(
        f"/api/execution-flow/{repo_id}",
        json={"include_ai_summary": False},
        headers=headers_a,
    )
    assert flow.status_code == 200
    assert flow.json()["analysis_type"] == "statically_inferred"
    assert "sequenceDiagram" in flow.json()["mermaid_diagram"]

    bugs = tc.post(
        f"/api/bugs/analyze/{repo_id}",
        json={"include_ai_review": False},
        headers=headers_a,
    )
    assert bugs.status_code == 200
    assert bugs.json()["total_findings"] >= 1
    assert any("shell=True" in f["title"] for f in bugs.json()["findings"])

    arch = tc.get(f"/api/architecture/{repo_id}", headers=headers_a)
    assert arch.status_code == 200
    assert len(arch.json()["nodes"]) >= 2
    assert len(arch.json()["edges"]) >= 1

    dash = tc.get("/api/repositories/dashboard/summary", headers=headers_a)
    assert dash.status_code == 200
    assert dash.json()["total_repositories"] == 1

    # User A deletes own repo cleanly; subsequent fetch returns 404
    deleted = tc.delete(f"/api/repositories/{repo_id}", headers=headers_a)
    assert deleted.status_code == 200
    assert tc.get(f"/api/repositories/{repo_id}", headers=headers_a).status_code == 404


def test_connect_pending_without_auto_index_and_duplicates(client, monkeypatch):
    tc, _Session, _repos_dir = client
    from app.services.github_service import GitHubRepoMetadata
    from app.utils.url_validator import ParsedGitHubRepo

    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "Connect Tester", "email": "conn@codecraft.dev", "password": "Password!123"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}

    async def fake_meta(raw_url: str, max_repo_size_mb: int = 100):
        return GitHubRepoMetadata(
            parsed=ParsedGitHubRepo(
                owner="octocat",
                repo="Hello-World",
                normalized_url="https://github.com/octocat/Hello-World",
                api_url="https://api.github.com/repos/octocat/Hello-World",
                full_name="octocat/Hello-World",
            ),
            description="Test repo",
            default_branch="master",
            size_kb=120,
            is_private=False,
            language="Python",
        )

    monkeypatch.setattr("app.api.repositories.fetch_github_metadata", fake_meta)

    res = tc.post(
        "/api/repositories/connect",
        json={"github_url": "https://github.com/octocat/Hello-World", "auto_index": False},
        headers=headers,
    )
    assert res.status_code == 201
    repo = res.json()
    assert repo["status"] == "pending"

    # Duplicate URL connect fails cleanly with 409
    dup = tc.post(
        "/api/repositories/connect",
        json={"github_url": "https://github.com/octocat/Hello-World", "auto_index": False},
        headers=headers,
    )
    assert dup.status_code == 409

    # Calling analysis/explain on non-completed repo returns 409
    assert (
        tc.post(
            f"/api/explain/{repo['id']}",
            json={"file_path": "README.md"},
            headers=headers,
        ).status_code
        == 409
    )
    assert (
        tc.post(
            f"/api/search/{repo['id']}",
            json={"query": "hello"},
            headers=headers,
        ).status_code
        == 409
    )


def test_usage_summary_and_direct_api_key_integration(client, tmp_path, monkeypatch):
    import os
    from app.core import config as config_mod
    from app.services.llm_service import LLMUsage, llm_service

    tc, _Session, _repos_dir = client
    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "Usage Tester", "email": "usage@codecraft.dev", "password": "Password!123"},
    )
    assert reg.status_code == 201
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    temp_env = tmp_path / ".env"
    monkeypatch.setattr(config_mod, "ENV_FILE", temp_env)
    monkeypatch.setitem(os.environ, "NVIDIA_API_KEY", "")
    monkeypatch.setitem(os.environ, "NVIDIA_EMBEDDING_API_KEY", "")
    llm_service.clear_runtime_state(reset_session=True)

    # Record a real usage event and check /api/usage/summary aggregates session + SQLite usage cleanly
    llm_service._record_usage(
        LLMUsage(prompt_tokens=320, completion_tokens=180, total_tokens=500, reasoning_tokens=20),
        model="nvidia/nemotron-3.5-super-vl-120b-a12b",
        stream=True,
    )

    summary_resp = tc.get("/api/usage/summary", headers=headers)
    assert summary_resp.status_code == 200
    summary = summary_resp.json()
    assert summary["session_llm"]["requests"] >= 1
    assert summary["session_llm"]["total_tokens"] >= 500
    assert summary["persistent_llm"]["requests"] >= 1
    assert summary["persistent_llm"]["total_tokens"] >= 500
    assert summary["limits"]["max_prompt_tokens"] >= 500
    assert summary["limits"]["max_output_tokens_cap"] == 2048
    assert summary["limits"]["session_token_budget"] >= 1000000

    # Reject invalid format (spaces / short placeholder)
    bad_fmt = tc.put(
        "/api/settings/api-key",
        json={"nvidia_api_key": "invalid key with spaces", "verify_key": False},
        headers=headers,
    )
    assert bad_fmt.status_code == 400
    assert not temp_env.exists()

    # Reject key failing remote verification cleanly without saving
    async def _reject_probe(_key: str):
        return "offline", "NVIDIA API key rejected (401/403)"

    monkeypatch.setattr(llm_service, "verify_api_key", _reject_probe)
    rejected = tc.put(
        "/api/settings/api-key",
        json={"nvidia_api_key": "nvapi-fake-rejected-1234567890", "verify_key": True},
        headers=headers,
    )
    assert rejected.status_code == 400
    assert "rejected" in rejected.json()["detail"].lower()
    assert not temp_env.exists()

    # Accept verified key, persist into temp .env, mask secret in response, and clear error state
    async def _accept_probe(_key: str):
        return "online", "Connected (nvidia/nemotron-3.5-super-vl-120b-a12b)"

    monkeypatch.setattr(llm_service, "verify_api_key", _accept_probe)
    raw_secret = "nvapi-valid-test-key-0123456789abcd"
    ok_resp = tc.put(
        "/api/settings/api-key",
        json={
            "nvidia_api_key": raw_secret,
            "use_same_key_for_embeddings": True,
            "verify_key": True,
            "reset_session_usage": False,
        },
        headers=headers,
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["updated"] is True
    assert body["verified"] is True
    assert body["nvidia_configured"] is True
    assert body["embedding_configured"] is True
    assert body["nvidia_api_key_masked"].endswith("abcd")
    assert raw_secret not in str(body)
    assert raw_secret in temp_env.read_text(encoding="utf-8")

    # Reset session counter cleanly
    reset_resp = tc.post("/api/usage/reset-session", headers=headers)
    assert reset_resp.status_code == 200
    assert reset_resp.json()["session_llm"]["total_tokens"] == 0
    assert reset_resp.json()["persistent_llm"]["total_tokens"] >= 500
    llm_service.clear_runtime_state(reset_session=True)


def test_postgres_url_normalization_and_ephemeral_recovery(client, monkeypatch):
    import shutil
    from app.core.config import Settings, get_settings
    from app.services import repository_analyzer
    from app.services.vector_service import vector_service

    # 1. postgres:// and postgresql:// normalize cleanly to postgresql+psycopg://
    s1 = Settings(DATABASE_URL="postgres://user:pass@ep-demo.neon.tech/neondb?sslmode=require")
    assert s1.effective_database_url == "postgresql+psycopg://user:pass@ep-demo.neon.tech/neondb?sslmode=require"
    assert s1.is_postgres is True

    s2 = Settings(DATABASE_URL="postgresql://user:pass@ep-demo.neon.tech/neondb")
    assert s2.effective_database_url == "postgresql+psycopg://user:pass@ep-demo.neon.tech/neondb"
    assert s2.is_postgres is True

    tc, TestSession, repos_dir = client
    # 2. Passwords >72 bytes reject cleanly with 422 instead of 500
    long_pw = tc.post(
        "/api/auth/register",
        json={"full_name": "Long Pass", "email": "longpw@codecraft.dev", "password": "A" * 80},
    )
    assert long_pw.status_code == 422

    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "Recovery User", "email": "recover@codecraft.dev", "password": "Password!123"},
    )
    assert reg.status_code == 201
    uid = reg.json()["user"]["id"]
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    repo_id = _seed_sample_repo(TestSession, repos_dir, uid)

    # 3. Upsert vectors, wipe ChromaDB collection, and confirm zero-API-cost hydration from DB backup
    dim = get_settings().EMBEDDING_DIMENSIONS
    vec = [0.0] * dim
    vec[0] = 1.0
    chunks = [
        {
            "repository_id": repo_id,
            "chunk_id": f"{repo_id}::app/main.py::login_endpoint",
            "file_path": "app/main.py",
            "source_type": "code",
            "modality": "text",
            "language": "python",
            "symbol_name": "login_endpoint",
            "symbol_type": "function",
            "start_line": 6,
            "end_line": 9,
            "content_hash": "hash1",
            "document": "File: app/main.py\ndef login_endpoint(username: str): ...",
        }
    ]
    vector_service.upsert_chunks(chunks, [vec])
    col_name = get_settings().CHROMA_COLLECTION_NAME
    vector_service._client.delete_collection(name=col_name)
    vector_service._collection = None

    ver = vector_service.verify_repository_vectors(repo_id, expected_min_count=1)
    assert ver["vector_count"] == 1
    assert ver["dimensions_valid"] is True
    hits = vector_service.query_repository(repo_id, vec, top_k=3)
    assert len(hits) == 1
    assert hits[0]["file_path"] == "app/main.py"

    # 4. Wipe local cloned folder and verify Explorer file read auto-recovers on demand
    shutil.rmtree(repos_dir / repo_id)
    assert not (repos_dir / repo_id).exists()

    def _mock_reclone(rid: str, _url: str):
        restored = repos_dir / rid
        (restored / "app").mkdir(parents=True, exist_ok=True)
        (restored / "app" / "main.py").write_text("def login_endpoint(username: str):\n    return True\n", encoding="utf-8")
        return restored, "main", "abc123"

    monkeypatch.setattr(repository_analyzer, "clone_repository_to_workspace", _mock_reclone)
    file_resp = tc.get(f"/api/repositories/{repo_id}/file", params={"path": "app/main.py"}, headers=headers)
    assert file_resp.status_code == 200
    assert "login_endpoint" in file_resp.json()["content"]
