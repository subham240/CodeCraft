from __future__ import annotations

import io
import json
import sqlite3
import time
from pathlib import Path

import httpx
import pytest
from PIL import Image

from app.core.config import get_settings
from app.models.repository import IndexedChunkCheckpoint, Repository
from app.models.user import User
from app.services.code_parser import extract_markdown_image_contexts, parse_source_file
from app.services.embedding_service import EmbeddingAPIError, EmbeddingInputItem, EmbeddingService
from app.services.image_processor import classify_image_asset, discover_and_prepare_images
from app.services.repository_analyzer import run_repository_indexing_pipeline
from app.services.vector_service import VectorService


def _make_vec(seed: float, dims: int = 4096) -> list[float]:
    return [seed if i == 0 else (0.001 * ((i % 7) + 1)) for i in range(dims)]


def _make_png_bytes(width: int = 240, height: int = 160, color: tuple[int, int, int] = (40, 110, 220)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color=color).save(buf, format="PNG")
    return buf.getvalue()


def _make_jpg_bytes(width: int = 240, height: int = 160, color: tuple[int, int, int] = (140, 80, 210)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (width, height), color=color).save(buf, format="JPEG")
    return buf.getvalue()


def test_8b_multimodal_embedding_client_modalities_ordering_and_errors(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-unit-emb-8b-test-token-12345")
    monkeypatch.setenv("EMBEDDING_PROVIDER", "nvidia")
    monkeypatch.setenv("EMBEDDING_MODEL", "nvidia/nemotron-3.5-embed-8b")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "4096")
    monkeypatch.setenv("IMAGE_LONGEST_EDGE", "1120")
    get_settings.cache_clear()

    import base64

    png_b64 = base64.b64encode(_make_png_bytes(160, 120)).decode("ascii")
    png_url = f"data:image/png;base64,{png_b64}"

    svc = EmbeddingService()
    recorded_payloads: list[dict] = []

    class FakeResp:
        def __init__(self, status_code: int, body: dict | str, headers: dict | None = None):
            self.status_code = status_code
            self._body = body
            self.headers = headers or {}

        @property
        def text(self) -> str:
            return self._body if isinstance(self._body, str) else json.dumps(self._body)

        def json(self):
            return self._body

    class FakeClient:
        def __init__(self, **_kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *_a):
            return False

        def post(self, _url, headers=None, json=None):
            recorded_payloads.append(json)
            inp = json["input"]
            n = len(inp)
            # Return reversed order on multi-item batches to test index-based alignment
            data = [
                {"index": idx, "embedding": _make_vec(0.1 * (idx + 1), 4096)}
                for idx in reversed(range(n))
            ]
            return FakeResp(
                200,
                {
                    "model": "nvidia/nemotron-3.5-embed-8b",
                    "data": data,
                    "usage": {"prompt_tokens": 12 * n, "total_tokens": 12 * n},
                },
            )

    monkeypatch.setattr(httpx, "Client", FakeClient)

    # 1. Single & Batch text passages (truncate=NONE)
    res_single = svc.embed_texts_detailed(["single code block"], input_type="passage")
    assert len(res_single.embeddings) == 1
    assert len(res_single.embeddings[0]) == 4096
    assert recorded_payloads[0]["modality"] == "text"
    assert recorded_payloads[0]["truncate"] == "NONE"

    res_batch = svc.embed_texts_detailed(["chunk one", "chunk two"], input_type="passage")
    assert len(res_batch.embeddings) == 2
    assert res_batch.embeddings[0][0] == pytest.approx(0.1)
    assert res_batch.embeddings[1][0] == pytest.approx(0.2)
    assert recorded_payloads[1]["dimensions"] == 4096

    # 2. Single & batch image embeddings + longest_edge
    vec_img = svc.embed_image(png_url)
    assert len(vec_img) == 4096
    assert recorded_payloads[2]["modality"] == "image"
    assert recorded_payloads[2]["longest_edge"] == 1120
    assert "truncate" not in recorded_payloads[2]

    res_img_batch = svc.embed_items_detailed(
        [
            EmbeddingInputItem(modality="image", image_data_url=png_url),
            EmbeddingInputItem(modality="image", image_data_url=png_url),
        ],
        input_type="passage",
    )
    assert len(res_img_batch.embeddings) == 2
    assert res_img_batch.embeddings[0][0] == pytest.approx(0.1)
    assert res_img_batch.embeddings[1][0] == pytest.approx(0.2)
    assert recorded_payloads[3]["modality"] == "image"

    # 3. Combined text_image + mixed batch
    vec_ti = svc.embed_text_image("Architecture diagram showing auth gateway", png_url)
    assert len(vec_ti) == 4096
    assert recorded_payloads[4]["modality"] == "text_image"
    assert f'<img src="{png_url}" />' in recorded_payloads[4]["input"][0]

    res_mixed = svc.embed_items_detailed(
        [
            EmbeddingInputItem(modality="text", text="def login(): pass"),
            EmbeddingInputItem(modality="image", image_data_url=png_url),
            EmbeddingInputItem(modality="text_image", text="System diagram", image_data_url=png_url),
        ],
        input_type="passage",
    )
    assert len(res_mixed.embeddings) == 3
    assert recorded_payloads[5]["modality"] == ["text", "image", "text_image"]

    # 4. Query embedding (text-only allowed; image query must raise 400!)
    qvec = svc.embed_query("Show the architecture diagram for auth")
    assert len(qvec) == 4096
    assert recorded_payloads[6]["input_type"] == "query"
    assert recorded_payloads[6]["modality"] == "text"

    with pytest.raises(EmbeddingAPIError) as exc_img_q:
        svc.embed_items_detailed([EmbeddingInputItem(modality="image", image_data_url=png_url)], input_type="query")
    assert exc_img_q.value.status_code == 400

    # 5. Auth 401 fails fast without retry
    auth_attempts = {"n": 0}

    class Fake401Client(FakeClient):
        def post(self, _url, headers=None, json=None):
            auth_attempts["n"] += 1
            return FakeResp(401, "Invalid API key")

    monkeypatch.setattr(httpx, "Client", Fake401Client)
    with pytest.raises(EmbeddingAPIError) as exc_401:
        svc.embed_texts(["auth check"], input_type="passage")
    assert exc_401.value.status_code == 401
    assert auth_attempts["n"] == 1

    # 6. Rate limit 429 with Retry-After recovers cleanly
    rl_attempts = {"n": 0}
    monkeypatch.setattr(time, "sleep", lambda _s: None)

    class Fake429RecoverClient(FakeClient):
        def post(self, _url, headers=None, json=None):
            rl_attempts["n"] += 1
            if rl_attempts["n"] < 3:
                return FakeResp(429, "Rate limit exceeded", headers={"Retry-After": "0.1"})
            return FakeResp(
                200,
                {
                    "model": "nvidia/nemotron-3.5-embed-8b",
                    "data": [{"index": 0, "embedding": _make_vec(0.55, 4096)}],
                    "usage": {"prompt_tokens": 5, "total_tokens": 5},
                },
            )

    monkeypatch.setattr(httpx, "Client", Fake429RecoverClient)
    recovered = svc.embed_texts(["retry test"], input_type="passage")
    assert rl_attempts["n"] == 3
    assert len(recovered[0]) == 4096

    # 7. Dimension validation rejects non-4096 vectors
    class FakeBadDimClient(FakeClient):
        def post(self, _url, headers=None, json=None):
            return FakeResp(200, {"data": [{"index": 0, "embedding": [0.1] * 2048}]})

    monkeypatch.setattr(httpx, "Client", FakeBadDimClient)
    with pytest.raises(EmbeddingAPIError, match="dimension mismatch"):
        svc.embed_texts(["bad dims"], input_type="passage")

    get_settings.cache_clear()


def test_markdown_heading_chunker_and_oversized_ast_split(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("CHUNK_TARGET_TOKENS", "400")
    monkeypatch.setenv("CHUNK_MAX_TOKENS", "600")
    monkeypatch.setenv("CHUNK_OVERLAP_TOKENS", "60")
    monkeypatch.setenv("CHUNK_MIN_TOKENS", "80")
    get_settings.cache_clear()

    # Markdown heading chunker must preserve fenced code blocks containing '#' comments
    md_src = (
        "# System Overview\n"
        "CodeCraft pairs Tree-sitter with NVIDIA Embed 8B.\n\n"
        "## Architecture Diagram\n"
        "```python\n"
        "# Not a Markdown heading!\n"
        "def run_pipeline():\n"
        "    return True\n"
        "```\n"
        "![Architecture Flow](docs/architecture_diagram.png \"System Dataflow\")\n\n"
        "## Deployment\n"
        "Run uvicorn and vite locally.\n"
    )
    md_parsed = parse_source_file("repo-md", "README.md", md_src)
    assert all(ch["source_type"] == "documentation" and ch["modality"] == "text" for ch in md_parsed.chunks)
    assert any("Not a Markdown heading!" in ch["source_code"] for ch in md_parsed.chunks)
    contexts = extract_markdown_image_contexts("README.md", md_src)
    assert "docs/architecture_diagram.png" in contexts
    assert "Architecture Flow" in contexts["docs/architecture_diagram.png"]

    # Oversized AST function splits cleanly without truncating final statements
    body_lines = [f"        total_{i} = compute_step(item_{i}, factor={i})" for i in range(155)]
    py_src = "class HugeProcessor:\n    def run_pipeline(self, data):\n" + "\n".join(body_lines) + "\n        return total_154\n"
    py_parsed = parse_source_file("repo-chunk-test", "worker/processor.py", py_src)
    method_chunks = [c for c in py_parsed.chunks if c["symbol_name"].startswith("HugeProcessor.run_pipeline")]
    assert len(method_chunks) >= 2
    for ch in method_chunks:
        assert ch["parent_symbol"] == "HugeProcessor"
        assert ch["source_type"] == "code"
        assert ch["token_count"] <= 600
    assert any("return total_154" in ch["source_code"] for ch in method_chunks)
    get_settings.cache_clear()


def test_image_discovery_filtering_dedup_resize_and_text_image_pairing(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("IMAGE_LONGEST_EDGE", "1120")
    monkeypatch.setenv("IMAGE_MIN_DIMENSION", "48")
    get_settings.cache_clear()

    cat_arch, score_arch, noisy_arch = classify_image_asset("docs/system_architecture.png")
    assert cat_arch == "architecture_diagram" and score_arch > 50 and noisy_arch is False
    _, _, noisy_icon = classify_image_asset("assets/favicon.png")
    assert noisy_icon is True

    (tmp_path / "docs").mkdir()
    (tmp_path / "assets").mkdir()
    (tmp_path / "screens").mkdir()

    # Large architecture PNG (2400x1200) -> resized to 1120x560 & paired with caption
    arch_bytes = _make_png_bytes(2400, 1200, (15, 90, 200))
    (tmp_path / "docs" / "system_architecture.png").write_bytes(arch_bytes)
    # Duplicate PNG bytes -> deduplicated cleanly
    (tmp_path / "docs" / "architecture_dup.png").write_bytes(arch_bytes)
    # Standalone JPEG screenshot -> modality="image"
    (tmp_path / "screens" / "ui_dashboard.jpg").write_bytes(_make_jpg_bytes(800, 500, (90, 40, 180)))
    # Tiny icon + corrupt PNG + noisy asset -> all safely excluded
    (tmp_path / "assets" / "tiny_badge.png").write_bytes(_make_png_bytes(24, 24))
    (tmp_path / "assets" / "favicon.png").write_bytes(_make_png_bytes(128, 128))
    (tmp_path / "docs" / "corrupt_diagram.png").write_bytes(b"NOT_A_VALID_PNG_FILE")

    candidates = [
        ("docs/system_architecture.png", tmp_path / "docs" / "system_architecture.png"),
        ("docs/architecture_dup.png", tmp_path / "docs" / "architecture_dup.png"),
        ("screens/ui_dashboard.jpg", tmp_path / "screens" / "ui_dashboard.jpg"),
        ("assets/tiny_badge.png", tmp_path / "assets" / "tiny_badge.png"),
        ("assets/favicon.png", tmp_path / "assets" / "favicon.png"),
        ("docs/corrupt_diagram.png", tmp_path / "docs" / "corrupt_diagram.png"),
    ]
    md_contexts = {"docs/system_architecture.png": "Architecture Diagram: CodeCraft Ingestion Flow"}

    discovered, selected = discover_and_prepare_images(candidates, md_contexts)
    assert discovered == 6
    selected_paths = {item["file_path"] for item in selected}
    assert selected_paths == {"docs/system_architecture.png", "screens/ui_dashboard.jpg"}

    arch_item = next(item for item in selected if item["file_path"] == "docs/system_architecture.png")
    assert arch_item["modality"] == "text_image"
    assert arch_item["source_type"] == "image"
    assert arch_item["image_width"] == 2400
    assert "Architecture Diagram: CodeCraft Ingestion Flow" in arch_item["document"]
    assert arch_item["image_data_url"].startswith("data:image/png;base64,")

    ui_item = next(item for item in selected if item["file_path"] == "screens/ui_dashboard.jpg")
    assert ui_item["modality"] == "image"
    assert ui_item["image_data_url"].startswith("data:image/jpeg;base64,")
    get_settings.cache_clear()


def test_chroma_8b_collection_isolation_rollback_filters_and_sqlite_migration(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    chroma_dir = tmp_path / "chroma_mig"
    chroma_dir.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("CHROMA_PERSIST_DIR", chroma_dir.as_posix())
    monkeypatch.setenv("CHROMA_COLLECTION_NAME", "codecraft_nemotron_35_embed_8b_v1")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "4096")
    get_settings.cache_clear()

    # Preserve pre-existing 1B (2048d) collection in same Chroma store for rollback
    import chromadb

    raw_client = chromadb.PersistentClient(path=chroma_dir.as_posix())
    old_1b = raw_client.get_or_create_collection(name="codecraft_nemotron_embed_1b_v1", metadata={"hnsw:space": "cosine"})
    old_1b.upsert(
        ids=["old-1b-chunk"],
        embeddings=[[0.2] * 2048],
        documents=["legacy 1b code"],
        metadatas=[{"repository_id": "repoX", "file_path": "legacy.py", "language": "python", "symbol_name": "old", "symbol_type": "function", "start_line": 1, "end_line": 2}],
    )

    vs = VectorService()
    with pytest.raises(ValueError, match="Vector dimension mismatch"):
        vs.upsert_chunks(
            [{"chunk_id": "bad", "repository_id": "repoX", "file_path": "a.py", "language": "python", "symbol_name": "a", "symbol_type": "function", "start_line": 1, "end_line": 2, "document": "x"}],
            [[0.1] * 2048],
        )

    # Previous collection must remain intact for rollback
    assert old_1b.count() == 1
    inv = vs.get_collection_inventory()
    assert inv["active_collection"] == "codecraft_nemotron_35_embed_8b_v1"
    assert inv["collections"]["codecraft_nemotron_embed_1b_v1"]["count"] == 1

    # Mixed-modality upserts & source_filter retrieval
    qvec = _make_vec(1.0, 4096)
    vs.upsert_chunks(
        [
            {
                "chunk_id": "repoM:src/auth.py:1-8:0",
                "repository_id": "repoM",
                "file_path": "src/auth.py",
                "source_type": "code",
                "modality": "text",
                "language": "python",
                "symbol_name": "verify_jwt",
                "symbol_type": "function",
                "start_line": 1,
                "end_line": 8,
                "document": "def verify_jwt(): pass",
            },
            {
                "chunk_id": "repoM:README.md:1-12:0",
                "repository_id": "repoM",
                "file_path": "README.md",
                "source_type": "documentation",
                "modality": "text",
                "language": "markdown",
                "symbol_name": "Overview",
                "symbol_type": "section",
                "start_line": 1,
                "end_line": 12,
                "document": "Overview docs",
            },
            {
                "chunk_id": "repoM:docs/arch.png:1-1:0",
                "repository_id": "repoM",
                "file_path": "docs/arch.png",
                "source_type": "image",
                "modality": "text_image",
                "language": "image",
                "symbol_name": "arch.png (architecture_diagram)",
                "symbol_type": "architecture_diagram",
                "start_line": 1,
                "end_line": 1,
                "image_width": 1120,
                "image_height": 640,
                "document": "Architecture Diagram",
            },
        ],
        [qvec, _make_vec(0.95, 4096), _make_vec(0.98, 4096)],
    )
    assert len(vs.query_repository("repoM", qvec, source_filter="code")) == 1
    assert vs.query_repository("repoM", qvec, source_filter="code")[0]["file_path"] == "src/auth.py"
    assert vs.query_repository("repoM", qvec, source_filter="documentation")[0]["file_path"] == "README.md"
    img_hits = vs.query_repository("repoM", qvec, source_filter="images")
    assert len(img_hits) == 1
    assert img_hits[0]["file_path"] == "docs/arch.png"
    assert img_hits[0]["modality"] == "text_image"
    ver = vs.verify_repository_vectors("repoM", expected_min_count=3)
    assert ver["vector_count"] == 3
    assert ver["dimensions_valid"] is True
    assert ver["modalities"].get("text", 0) == 2
    assert ver["modalities"].get("text_image", 0) == 1

    # Verify SQLite migration adds 8B telemetry columns without losing rows
    old_db = tmp_path / "legacy_schema.db"
    conn = sqlite3.connect(old_db)
    conn.execute(
        "CREATE TABLE repositories (id TEXT PRIMARY KEY, owner_id TEXT, name TEXT, full_name TEXT, github_url TEXT, default_branch TEXT, status TEXT, progress_percent INTEGER)"
    )
    conn.execute(
        "INSERT INTO repositories VALUES ('r-old', 'u1', 'demo', 'u/demo', 'https://github.com/u/demo', 'main', 'failed', 0)"
    )
    conn.commit()
    conn.close()

    from sqlalchemy import create_engine, inspect
    import app.database.init_db as db_init_mod

    mig_engine = create_engine(f"sqlite:///{old_db.as_posix()}")
    monkeypatch.setattr(db_init_mod, "engine", mig_engine)
    db_init_mod.init_db()
    cols = {c["name"] for c in inspect(mig_engine).get_columns("repositories")}
    assert {
        "commit_sha",
        "chunks_generated",
        "text_chunks_embedded",
        "images_discovered",
        "images_selected",
        "image_embeddings_completed",
        "vectors_stored",
        "failed_chunks",
        "processing_speed_items_per_sec",
        "embedding_model",
        "embedding_dimensions",
        "cancel_requested",
    } <= cols
    mig_engine.dispose()
    get_settings.cache_clear()


def test_checkpoint_resume_partial_failure_and_incremental_reindex(client, monkeypatch: pytest.MonkeyPatch):
    _tc, TestSession, repos_dir = client
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-checkpoint-8b-key-12345")
    monkeypatch.setenv("EMBEDDING_BATCH_SIZE", "2")
    monkeypatch.setenv("EMBEDDING_MAX_CONCURRENCY", "1")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "4096")
    get_settings.cache_clear()

    repo_id = "repo-resume-8b"
    repo_dir = repos_dir / repo_id
    (repo_dir / "src").mkdir(parents=True, exist_ok=True)
    for idx in range(4):
        (repo_dir / "src" / f"mod_{idx}.py").write_text(
            f"def fn_{idx}(x: int) -> int:\n    return x + {idx}\n",
            encoding="utf-8",
        )

    with TestSession() as db:
        u = User(full_name="Resume", email="resume@codecraft.dev", hashed_password="x")
        db.add(u)
        db.flush()
        db.add(
            Repository(
                id=repo_id,
                owner_id=u.id,
                name="resume-repo",
                full_name="demo/resume-repo",
                github_url="https://github.com/demo/resume-repo",
                default_branch="main",
                status="queued",
            )
        )
        db.commit()

    monkeypatch.setattr(
        "app.services.repository_analyzer.clone_repository_to_workspace",
        lambda _rid, _url: (repo_dir, "main", "deadbeef1234"),
    )

    api_calls = {"count": 0}

    def fail_second_batch(items, input_type: str = "passage"):
        api_calls["count"] += 1
        if api_calls["count"] == 2:
            raise EmbeddingAPIError("Simulated batch-2 NIM outage", status_code=503, retryable=True)
        from app.services.embedding_service import EmbeddingBatchResult
        return EmbeddingBatchResult(
            embeddings=[_make_vec(0.25 + 0.01 * i, 4096) for i in range(len(items))],
            prompt_tokens=len(items) * 10,
            total_tokens=len(items) * 10,
            api_requests=1,
        )

    monkeypatch.setattr(
        "app.services.repository_analyzer.embedding_service._embed_single_batch_sync",
        fail_second_batch,
    )

    run_repository_indexing_pipeline(repo_id)

    with TestSession() as db:
        repo = db.query(Repository).filter(Repository.id == repo_id).first()
        assert repo.status == "failed"
        assert repo.commit_sha == "deadbeef1234"
        assert repo.chunks_generated == 4
        assert repo.text_chunks_embedded == 2
        assert repo.vectors_stored == 2
        assert repo.failed_chunks == 2
        assert repo.embedding_model == "nvidia/nemotron-3.5-embed-8b"
        assert repo.embedding_dimensions == 4096
        cps = db.query(IndexedChunkCheckpoint).filter(IndexedChunkCheckpoint.repository_id == repo_id).all()
        assert sum(1 for c in cps if c.status == "embedded") == 2
        assert sum(1 for c in cps if c.status == "failed") == 2

    def succeed_remaining(items, input_type: str = "passage"):
        api_calls["count"] += 1
        from app.services.embedding_service import EmbeddingBatchResult
        return EmbeddingBatchResult(
            embeddings=[_make_vec(0.75 + 0.01 * i, 4096) for i in range(len(items))],
            prompt_tokens=len(items) * 10,
            total_tokens=len(items) * 10,
            api_requests=1,
        )

    monkeypatch.setattr(
        "app.services.repository_analyzer.embedding_service._embed_single_batch_sync",
        succeed_remaining,
    )
    calls_before_resume = api_calls["count"]
    run_repository_indexing_pipeline(repo_id)

    with TestSession() as db:
        repo = db.query(Repository).filter(Repository.id == repo_id).first()
        assert repo.status == "completed"
        assert repo.progress_percent == 100
        assert repo.vectors_stored == 4
        assert repo.text_chunks_embedded == 4
        assert repo.failed_chunks == 0
    assert api_calls["count"] - calls_before_resume == 1

    # Incremental no-op run must make zero embedding requests
    calls_before_noop = api_calls["count"]
    run_repository_indexing_pipeline(repo_id)
    assert api_calls["count"] == calls_before_noop

    with TestSession() as db:
        repo = db.query(Repository).filter(Repository.id == repo_id).first()
        assert repo.status == "completed"
        assert repo.vectors_stored == 4
        assert repo.api_requests_count == 0

    get_settings.cache_clear()


def test_multimodal_422_bisect_safe_cancel_and_image_endpoint(client, monkeypatch: pytest.MonkeyPatch):
    tc, TestSession, repos_dir = client
    monkeypatch.setenv("NVIDIA_API_KEY", "nvapi-bisect-8b-key-12345")
    monkeypatch.setenv("EMBEDDING_BATCH_SIZE", "4")
    monkeypatch.setenv("EMBEDDING_MAX_CONCURRENCY", "1")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "4096")
    get_settings.cache_clear()

    repo_id = "repo-bisect-8b"
    repo_dir = repos_dir / repo_id
    (repo_dir / "src").mkdir(parents=True, exist_ok=True)
    (repo_dir / "docs").mkdir(parents=True, exist_ok=True)
    for idx in range(3):
        (repo_dir / "src" / f"clean_{idx}.py").write_text(f"def clean_{idx}():\n    return {idx}\n", encoding="utf-8")
    (repo_dir / "src" / "flagged.py").write_text("def danger_payload():\n    return 'BAD_PAYLOAD_TOKEN'\n", encoding="utf-8")
    (repo_dir / "docs" / "system_architecture.png").write_bytes(_make_png_bytes(320, 200))

    reg = tc.post(
        "/api/auth/register",
        json={"full_name": "BisectOwner", "email": "bisect@codecraft.dev", "password": "Password!123"},
    )
    headers = {"Authorization": f"Bearer {reg.json()['access_token']}"}
    uid = reg.json()["user"]["id"]

    reg_other = tc.post(
        "/api/auth/register",
        json={"full_name": "Intruder", "email": "intruder@codecraft.dev", "password": "Password!123"},
    )
    headers_other = {"Authorization": f"Bearer {reg_other.json()['access_token']}"}

    with TestSession() as db:
        db.add(
            Repository(
                id=repo_id,
                owner_id=uid,
                name="bisect-repo",
                full_name="demo/bisect-repo",
                github_url="https://github.com/demo/bisect-repo",
                default_branch="main",
                status="queued",
            )
        )
        db.commit()

    monkeypatch.setattr(
        "app.services.repository_analyzer.clone_repository_to_workspace",
        lambda _rid, _url: (repo_dir, "main", "cafebabe"),
    )

    def fake_single_batch(items, input_type: str = "passage"):
        if any(item.modality == "text" and "BAD_PAYLOAD_TOKEN" in (item.text or "") for item in items):
            raise EmbeddingAPIError("input rejected by content safety screening", status_code=422, retryable=False)
        from app.services.embedding_service import EmbeddingBatchResult
        return EmbeddingBatchResult(
            embeddings=[_make_vec(0.31, 4096) for _ in items],
            prompt_tokens=len(items) * 8,
            total_tokens=len(items) * 8,
            api_requests=1,
        )

    monkeypatch.setattr(
        "app.services.repository_analyzer.embedding_service._embed_single_batch_sync",
        fake_single_batch,
    )

    run_repository_indexing_pipeline(repo_id)

    with TestSession() as db:
        repo = db.query(Repository).filter(Repository.id == repo_id).first()
        # 3 clean code chunks + 1 architecture image succeed; only 1 flagged chunk fails
        assert repo.status == "failed"
        assert repo.chunks_generated == 4
        assert repo.images_selected == 1
        assert repo.text_chunks_embedded == 3
        assert repo.image_embeddings_completed == 1
        assert repo.vectors_stored == 4
        assert repo.failed_chunks == 1

    # Image preview endpoint: authorized owner gets PNG, traversal gets 400, other user gets 404
    img_ok = tc.get(
        f"/api/repositories/{repo_id}/image",
        params={"path": "docs/system_architecture.png"},
        headers=headers,
    )
    assert img_ok.status_code == 200
    assert img_ok.headers["content-type"].startswith("image/png")

    img_trav = tc.get(
        f"/api/repositories/{repo_id}/image",
        params={"path": "../secret.png"},
        headers=headers,
    )
    assert img_trav.status_code == 400

    img_forbid = tc.get(
        f"/api/repositories/{repo_id}/image",
        params={"path": "docs/system_architecture.png"},
        headers=headers_other,
    )
    assert img_forbid.status_code == 404

    # Partial-index repo with stored vectors must be usable via ensure_repo_usable while empty embedding repo returns 409
    partial_search = tc.post(
        f"/api/search/{repo_id}",
        json={"query": "architecture", "mode": "semantic", "source_filter": "images"},
        headers=headers,
    )
    assert partial_search.status_code == 200
    assert any(r["file_path"] == "docs/system_architecture.png" for r in partial_search.json()["results"])

    # Cancel endpoint + 409 guard check on non-usable indexing repo
    with TestSession() as db:
        db.add(
            Repository(
                id="repo-cancel-8b",
                owner_id=uid,
                name="cancel-repo",
                full_name="demo/cancel-repo",
                github_url="https://github.com/demo/cancel-repo",
                default_branch="main",
                status="embedding",
            )
        )
        db.commit()
    not_ready = tc.post("/api/search/repo-cancel-8b", json={"query": "anything"}, headers=headers)
    assert not_ready.status_code == 409
    cancel_resp = tc.post("/api/repositories/repo-cancel-8b/cancel", headers=headers)
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["cancel_requested"] is True
    get_settings.cache_clear()
