from __future__ import annotations

import json
import os
import re
import threading
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from PIL import Image, UnidentifiedImageError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import logger
from app.database import session as db_session_mod
from app.models.analysis import ActivityLog
from app.models.repository import CodeSymbol, IndexedChunkCheckpoint, Repository, RepositoryFile
from app.services.code_parser import extract_markdown_image_contexts, parse_source_file
from app.services.embedding_service import (
    EmbeddingAPIError,
    EmbeddingBatchResult,
    EmbeddingInputItem,
    embedding_service,
)
from app.services.github_service import clone_repository_to_workspace
from app.services.image_processor import discover_and_prepare_images
from app.services.vector_service import vector_service
from app.utils.path_security import safe_join_repo_path
from app.utils.secret_filter import (
    is_excluded_dir,
    is_likely_binary_bytes,
    is_lock_or_bulk_data_file,
    is_sensitive_or_binary_file,
    is_supported_image_file,
    redact_inline_secrets,
)


ENTRY_POINT_NAMES = {
    "main.py",
    "app.py",
    "server.py",
    "wsgi.py",
    "asgi.py",
    "manage.py",
    "index.ts",
    "index.tsx",
    "index.js",
    "app.tsx",
    "app.jsx",
    "server.ts",
    "server.js",
    "main.ts",
    "main.tsx",
    "main.java",
    "application.java",
    "main.c",
    "main.cpp",
}

IMAGE_BATCH_SIZE = 4
_REPO_RECLONE_LOCKS_GUARD = threading.Lock()
_REPO_RECLONE_LOCKS: Dict[str, threading.Lock] = {}


def _get_reclone_lock(repo_id: str) -> threading.Lock:
    with _REPO_RECLONE_LOCKS_GUARD:
        lock = _REPO_RECLONE_LOCKS.get(repo_id)
        if lock is None:
            lock = threading.Lock()
            _REPO_RECLONE_LOCKS[repo_id] = lock
        return lock


def ensure_repository_local_files(repo: Repository, db: Optional[Session] = None) -> Path:
    """Return local clone path, automatically re-cloning public GitHub source if ephemeral storage was cleared."""
    if repo.local_path:
        existing = Path(repo.local_path)
        try:
            if existing.is_dir() and any(existing.iterdir()):
                return existing
        except OSError:
            pass

    if not repo.github_url:
        raise ValueError("Repository has not been cloned yet.")

    with _get_reclone_lock(repo.id):
        if repo.local_path:
            existing = Path(repo.local_path)
            try:
                if existing.is_dir() and any(existing.iterdir()):
                    return existing
            except OSError:
                pass
        local_dir, _branch, _sha = clone_repository_to_workspace(repo.id, repo.github_url)
        repo.local_path = str(local_dir)
        if db is not None:
            try:
                db.commit()
            except Exception:
                db.rollback()
        return local_dir


def _classify_file(rel_path: str, language: str) -> str:
    lower = rel_path.lower()
    parts = set(lower.split("/"))
    if language == "image":
        return "image"
    if parts & {"test", "tests", "__tests__", "spec"} or lower.endswith(("_test.py", ".test.ts", ".test.tsx", ".spec.ts", ".spec.js")):
        return "tests"
    if language in {"markdown", "text"} or lower.startswith("docs/"):
        return "docs"
    if (
        language in {"json", "yaml", "toml", "env", "dockerfile"}
        or Path(lower).name in {"package.json", "requirements.txt", "pyproject.toml", "vite.config.ts", "vite.config.js"}
    ):
        return "config"
    if parts & {"frontend", "client", "ui", "src", "components", "pages"} or language in {"tsx", "html", "css"}:
        if parts & {"backend", "server", "api", "app"} and language == "python":
            return "backend"
        return "frontend"
    if parts & {"backend", "server", "api", "routes", "controllers", "models", "services"} or language in {"python", "java", "c", "cpp", "sql"}:
        return "backend"
    return "other"


def _detect_stack_signals(
    files_meta: List[Dict[str, Any]],
    file_contents: Dict[str, str],
) -> tuple[List[str], List[str], List[str]]:
    frameworks = set()
    databases = set()
    dependencies: List[str] = []

    all_imports = " ".join(" ".join(f["imports"]) for f in files_meta).lower()
    combined_manifests = ""
    for rel_path, content in file_contents.items():
        name = Path(rel_path).name.lower()
        if name in {"package.json", "requirements.txt", "pyproject.toml", "pom.xml", "cargo.toml", "go.mod"}:
            combined_manifests += "\n" + content.lower()
            if name == "package.json":
                try:
                    pkg = json.loads(content)
                    for section in ("dependencies", "devDependencies"):
                        deps = pkg.get(section) or {}
                        if isinstance(deps, dict):
                            dependencies.extend(list(deps.keys()))
                except Exception:
                    pass
            elif name == "requirements.txt":
                for line in content.splitlines():
                    line = line.strip()
                    if line and not line.startswith("#"):
                        pkg_name = re.split(r"[=<>!~\[]", line)[0].strip()
                        if pkg_name:
                            dependencies.append(pkg_name)

    haystack = f"{all_imports}\n{combined_manifests}"
    framework_rules = {
        "FastAPI": ["fastapi"],
        "Flask": ["flask"],
        "Django": ["django"],
        "React": ["react", "react-dom"],
        "Next.js": ["next/", "\"next\""],
        "Vite": ["vite"],
        "Tailwind CSS": ["tailwindcss"],
        "Express": ["express"],
        "NestJS": ["@nestjs/core"],
        "Spring Boot": ["springframework.boot", "spring-boot"],
        "SQLAlchemy": ["sqlalchemy"],
        "Pydantic": ["pydantic"],
    }
    for label, markers in framework_rules.items():
        if any(m in haystack for m in markers):
            frameworks.add(label)

    db_rules = {
        "SQLite": ["sqlite", "sqlite3", ".db"],
        "PostgreSQL": ["postgresql", "psycopg", "asyncpg", "postgres"],
        "MySQL": ["mysql", "pymysql", "mysql2"],
        "MongoDB": ["mongodb", "pymongo", "mongoose"],
        "Redis": ["redis", "ioredis"],
        "ChromaDB": ["chromadb"],
        "Prisma": ["prisma"],
    }
    for label, markers in db_rules.items():
        if any(m in haystack for m in markers):
            databases.add(label)

    unique_deps = list(dict.fromkeys(d for d in dependencies if len(d) <= 80))[:40]
    return sorted(frameworks), sorted(databases), unique_deps


def _update_repo_stage(
    db: Session,
    repo: Repository,
    status: str,
    progress: int,
    message: str,
    error: Optional[str] = None,
    duration_seconds: Optional[float] = None,
) -> None:
    repo.status = status
    repo.progress_percent = progress
    repo.current_stage_message = message
    if error is not None:
        repo.error_message = error
    if duration_seconds is not None:
        repo.indexing_duration_seconds = round(duration_seconds, 2)
        if duration_seconds > 0 and repo.vectors_stored > 0:
            repo.processing_speed_items_per_sec = round(repo.vectors_stored / max(0.1, duration_seconds), 2)
    db.commit()


def _to_embedding_input_item(chunk: Dict[str, Any]) -> EmbeddingInputItem:
    mod = chunk.get("modality") or "text"
    if mod == "image":
        return EmbeddingInputItem(modality="image", image_data_url=chunk.get("image_data_url"))
    if mod == "text_image":
        return EmbeddingInputItem(
            modality="text_image",
            text=chunk.get("source_code") or chunk.get("document") or "",
            image_data_url=chunk.get("image_data_url"),
        )
    return EmbeddingInputItem(modality="text", text=chunk.get("document") or "")


def _embed_batch_with_isolation(
    batch: List[Dict[str, Any]],
) -> List[tuple[List[Dict[str, Any]], Optional[EmbeddingBatchResult], Optional[Exception]]]:
    """
    Embed a batch of multimodal chunks cleanly. When a multi-item batch hits HTTP 400/413/422,
    recursively bisect the batch so clean neighbors succeed and only problematic items fail.
    """
    try:
        items = [_to_embedding_input_item(c) for c in batch]
        res = embedding_service._embed_single_batch_sync(items, input_type="passage")
        return [(batch, res, None)]
    except EmbeddingAPIError as exc:
        if exc.status_code in (400, 413, 422) and len(batch) > 1:
            mid = len(batch) // 2
            left = _embed_batch_with_isolation(batch[:mid])
            right = _embed_batch_with_isolation(batch[mid:])
            return left + right
        return [(batch, None, exc)]
    except Exception as exc:
        return [(batch, None, exc)]


def _is_cancel_requested(db: Session, repo_id: str) -> bool:
    flag = db.query(Repository.cancel_requested).filter(Repository.id == repo_id).scalar()
    return bool(flag)


def _finalize_cancelled(db: Session, repo: Repository, started_at: float) -> None:
    duration = round(time.perf_counter() - started_at, 2)
    repo.status = "cancelled"
    repo.cancel_requested = False
    repo.indexing_duration_seconds = duration
    if duration > 0 and repo.vectors_stored > 0:
        repo.processing_speed_items_per_sec = round(repo.vectors_stored / max(0.1, duration), 2)
    repo.current_stage_message = (
        f"Indexing cancelled ({repo.vectors_stored}/{repo.chunks_generated + repo.images_selected} vectors checkpointed)."
    )
    repo.error_message = None
    db.add(
        ActivityLog(
            user_id=repo.owner_id,
            repository_id=repo.id,
            event_type="repository_cancelled",
            title=f"{repo.name} indexing cancelled",
            detail=f"Preserved {repo.vectors_stored} checkpointed vectors; click Re-index to resume.",
            status="warning",
        )
    )
    db.commit()


def run_repository_indexing_pipeline(repo_id: str, max_repo_size_mb: int = 100, max_repo_files: int = 2500) -> None:
    """
    Resumable multimodal indexing pipeline (`nvidia/nemotron-3.5-embed-8b`, 4096d):
    clone -> text/image discovery -> Tree-sitter AST & Markdown heading chunking + image preprocessing ->
    checkpoint reconciliation -> bounded multimodal batch waves -> ChromaDB -> verification -> SQLite.
    """
    db = db_session_mod.SessionLocal()
    settings = get_settings()
    started_at = time.perf_counter()
    try:
        repo = db.query(Repository).filter(Repository.id == repo_id).first()
        if not repo:
            return

        repo.cancel_requested = False
        repo.error_message = None
        repo.embedding_model = settings.EMBEDDING_MODEL
        repo.embedding_dimensions = settings.EMBEDDING_DIMENSIONS
        repo.files_discovered = 0
        repo.files_parsed = 0
        repo.chunks_generated = 0
        repo.chunks_embedded = 0
        repo.text_chunks_embedded = 0
        repo.images_discovered = 0
        repo.images_selected = 0
        repo.image_embeddings_completed = 0
        repo.vectors_stored = 0
        repo.failed_chunks = 0
        repo.tokens_processed = 0
        repo.api_requests_count = 0
        repo.processing_speed_items_per_sec = 0.0
        repo.indexing_duration_seconds = 0.0
        db.commit()

        if _is_cancel_requested(db, repo.id):
            _finalize_cancelled(db, repo, started_at)
            return

        _update_repo_stage(
            db,
            repo,
            "cloning",
            8,
            f"Cloning {repo.full_name} safely...",
            duration_seconds=time.perf_counter() - started_at,
        )
        local_dir, detected_branch, commit_sha = clone_repository_to_workspace(repo.id, repo.github_url)
        repo.local_path = str(local_dir)
        if detected_branch and detected_branch != "HEAD":
            repo.default_branch = detected_branch
        if commit_sha:
            repo.commit_sha = commit_sha
        db.commit()

        if _is_cancel_requested(db, repo.id):
            _finalize_cancelled(db, repo, started_at)
            return

        _update_repo_stage(
            db,
            repo,
            "parsing",
            20,
            "Scanning repository tree for source files and visual diagrams...",
            duration_seconds=time.perf_counter() - started_at,
        )

        accepted_files: List[tuple[str, Path, int]] = []
        image_candidates: List[tuple[str, Path]] = []
        total_bytes = 0
        max_bytes = max_repo_size_mb * 1024 * 1024
        max_single_bytes = settings.MAX_FILE_SIZE_KB * 1024

        for root_str, dirnames, filenames in os.walk(local_dir):
            dirnames[:] = sorted(d for d in dirnames if not is_excluded_dir(d))
            root_path = Path(root_str)
            for fname in sorted(filenames):
                full_path = root_path / fname
                if full_path.is_symlink():
                    continue
                rel_path = full_path.relative_to(local_dir).as_posix()

                # Discover supported visual assets cleanly before binary text filter
                if is_supported_image_file(full_path):
                    image_candidates.append((rel_path, full_path))
                    continue

                if is_sensitive_or_binary_file(full_path):
                    continue
                try:
                    fsize = full_path.stat().st_size
                except OSError:
                    continue
                if fsize == 0 or fsize > max_single_bytes:
                    continue
                if is_lock_or_bulk_data_file(full_path, fsize):
                    continue
                if total_bytes + fsize > max_bytes:
                    break

                try:
                    with open(full_path, "rb") as fh:
                        sample = fh.read(2048)
                    if is_likely_binary_bytes(sample):
                        continue
                except OSError:
                    continue

                accepted_files.append((rel_path, full_path, fsize))
                total_bytes += fsize
                if len(accepted_files) >= max_repo_files:
                    break
            if len(accepted_files) >= max_repo_files or total_bytes >= max_bytes:
                break

        # Rebuild SQLite file/symbol metadata from fresh AST parse while keeping vector checkpoints for diffing
        db.query(RepositoryFile).filter(RepositoryFile.repository_id == repo.id).delete()
        db.query(CodeSymbol).filter(CodeSymbol.repository_id == repo.id).delete()
        repo.total_files = len(accepted_files)
        repo.files_discovered = len(accepted_files)
        repo.images_discovered = len(image_candidates)
        repo.size_bytes = total_bytes
        db.commit()

        _update_repo_stage(
            db,
            repo,
            "parsing",
            34,
            f"Parsing {len(accepted_files)} files with Tree-sitter and Markdown chunking...",
            duration_seconds=time.perf_counter() - started_at,
        )

        lang_counts: Counter[str] = Counter()
        total_lines = 0
        total_functions = 0
        total_classes = 0
        entry_points: List[str] = []
        api_endpoints: List[Dict[str, Any]] = []
        text_chunks: List[Dict[str, Any]] = []
        file_contents_map: Dict[str, str] = {}
        files_meta_for_stack: List[Dict[str, Any]] = []
        markdown_image_contexts: Dict[str, str] = {}

        for idx, (rel_path, full_path, fsize) in enumerate(accepted_files):
            if idx % 20 == 0 and _is_cancel_requested(db, repo.id):
                _finalize_cancelled(db, repo, started_at)
                return

            try:
                raw_text = full_path.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue

            parsed = parse_source_file(repo.id, rel_path, raw_text)
            if parsed.language == "markdown":
                markdown_image_contexts.update(extract_markdown_image_contexts(rel_path, raw_text))

            category = _classify_file(rel_path, parsed.language)
            is_entry = Path(rel_path).name.lower() in ENTRY_POINT_NAMES
            if is_entry:
                entry_points.append(rel_path)

            if parsed.language not in {"text", "markdown"}:
                lang_counts[parsed.language] += 1
            total_lines += parsed.line_count

            file_contents_map[rel_path] = raw_text
            files_meta_for_stack.append({"path": rel_path, "imports": parsed.imports})
            api_endpoints.extend(parsed.api_routes)

            for ch in parsed.chunks:
                ch["commit_sha"] = commit_sha
                ch["embedding_model"] = settings.EMBEDDING_MODEL
                ch["embedding_dimensions"] = settings.EMBEDDING_DIMENSIONS
            text_chunks.extend(parsed.chunks)

            db.add(
                RepositoryFile(
                    repository_id=repo.id,
                    path=rel_path,
                    language=parsed.language,
                    category=category,
                    size_bytes=fsize,
                    line_count=parsed.line_count,
                    imports=parsed.imports,
                    is_entry_point=is_entry,
                )
            )

            for sym in parsed.symbols:
                if sym.symbol_type == "class":
                    total_classes += 1
                elif sym.symbol_type in {"function", "method", "component"}:
                    total_functions += 1

                db.add(
                    CodeSymbol(
                        repository_id=repo.id,
                        file_path=rel_path,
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
                        docstring=sym.docstring,
                        source_code=sym.source_code,
                        chunk_id=f"{repo.id}:{rel_path}:{sym.start_line}-{sym.end_line}",
                    )
                )

            if (idx + 1) % 20 == 0:
                repo.files_parsed = idx + 1
                repo.indexed_files = idx + 1
                repo.chunks_generated = len(text_chunks)
                repo.progress_percent = 34 + int(((idx + 1) / max(1, len(accepted_files))) * 20)
                repo.indexing_duration_seconds = round(time.perf_counter() - started_at, 2)
                db.commit()

        # Process relevant architectural diagrams & UI screenshots
        discovered_imgs, image_chunks = discover_and_prepare_images(image_candidates, markdown_image_contexts)
        for img_ch in image_chunks:
            img_ch["chunk_id"] = f"{repo.id}:image:{img_ch['file_path']}:0"
            img_ch["repository_id"] = repo.id
            img_ch["commit_sha"] = commit_sha
            img_ch["embedding_model"] = settings.EMBEDDING_MODEL
            img_ch["embedding_dimensions"] = settings.EMBEDDING_DIMENSIONS
            db.add(
                RepositoryFile(
                    repository_id=repo.id,
                    path=img_ch["file_path"],
                    language="image",
                    category="image",
                    size_bytes=int(img_ch.get("size_bytes") or 0),
                    line_count=1,
                    imports=[],
                    is_entry_point=False,
                )
            )

        all_chunks: List[Dict[str, Any]] = text_chunks + image_chunks

        repo.files_parsed = len(accepted_files)
        repo.indexed_files = len(accepted_files)
        repo.chunks_generated = len(text_chunks)
        repo.images_discovered = discovered_imgs
        repo.images_selected = len(image_chunks)
        repo.total_lines = total_lines
        repo.total_functions = total_functions
        repo.total_classes = total_classes

        frameworks, databases, deps = _detect_stack_signals(files_meta_for_stack, file_contents_map)
        repo.primary_languages = dict(lang_counts.most_common(12))
        repo.frameworks = frameworks
        repo.databases = databases
        repo.entry_points = entry_points[:15]
        repo.api_endpoints = api_endpoints[:100]
        repo.important_dependencies = deps
        db.commit()

        if _is_cancel_requested(db, repo.id):
            _finalize_cancelled(db, repo, started_at)
            return

        # Reconcile checkpoints & ChromaDB 4096d vectors for incremental re-indexing & interrupted recovery
        existing_cps = (
            db.query(IndexedChunkCheckpoint)
            .filter(IndexedChunkCheckpoint.repository_id == repo.id)
            .all()
        )
        cp_by_chunk_id: Dict[str, IndexedChunkCheckpoint] = {cp.chunk_id: cp for cp in existing_cps}
        chroma_hashes = vector_service.get_existing_chunk_hashes(repo.id)
        current_chunk_ids = {ch["chunk_id"] for ch in all_chunks}

        stale_chroma_ids = [cid for cid in chroma_hashes if cid not in current_chunk_ids]
        if stale_chroma_ids:
            vector_service.delete_chunk_ids(stale_chroma_ids)

        for cp in existing_cps:
            if cp.chunk_id not in current_chunk_ids:
                db.delete(cp)
                cp_by_chunk_id.pop(cp.chunk_id, None)
        db.commit()

        reused_text = 0
        reused_img = 0
        pending_text_chunks: List[Dict[str, Any]] = []
        pending_image_chunks: List[Dict[str, Any]] = []

        for ch in all_chunks:
            cid = ch["chunk_id"]
            cp = cp_by_chunk_id.get(cid)
            is_img = (ch.get("source_type") == "image") or (ch.get("modality") in ("image", "text_image"))
            if (
                cp is not None
                and cp.status == "embedded"
                and cp.content_hash == ch["content_hash"]
                and cp.embedding_model == settings.EMBEDDING_MODEL
                and cp.embedding_dimensions == settings.EMBEDDING_DIMENSIONS
                and cp.modality == ch.get("modality", "text")
                and chroma_hashes.get(cid) == ch["content_hash"]
            ):
                if is_img:
                    reused_img += 1
                else:
                    reused_text += 1
                continue

            if cp is None:
                cp = IndexedChunkCheckpoint(
                    repository_id=repo.id,
                    chunk_id=cid,
                    file_path=ch["file_path"],
                    source_type=ch.get("source_type", "code"),
                    modality=ch.get("modality", "text"),
                    file_hash=ch.get("file_hash", ""),
                    content_hash=ch["content_hash"],
                    token_count=int(ch.get("token_count") or 0),
                    embedding_model=settings.EMBEDDING_MODEL,
                    embedding_dimensions=settings.EMBEDDING_DIMENSIONS,
                    commit_sha=commit_sha,
                    status="pending",
                    error_message=None,
                )
                db.add(cp)
                cp_by_chunk_id[cid] = cp
            else:
                cp.file_path = ch["file_path"]
                cp.source_type = ch.get("source_type", "code")
                cp.modality = ch.get("modality", "text")
                cp.file_hash = ch.get("file_hash", "")
                cp.content_hash = ch["content_hash"]
                cp.token_count = int(ch.get("token_count") or 0)
                cp.embedding_model = settings.EMBEDDING_MODEL
                cp.embedding_dimensions = settings.EMBEDDING_DIMENSIONS
                cp.commit_sha = commit_sha
                cp.status = "pending"
                cp.error_message = None

            if is_img:
                pending_image_chunks.append(ch)
            else:
                pending_text_chunks.append(ch)

        reused_total = reused_text + reused_img
        repo.text_chunks_embedded = reused_text
        repo.image_embeddings_completed = reused_img
        repo.chunks_embedded = reused_total
        repo.vectors_stored = reused_total
        repo.failed_chunks = 0
        db.commit()

        total_items = len(all_chunks)
        text_bs = max(1, settings.EMBEDDING_BATCH_SIZE)
        batches: List[List[Dict[str, Any]]] = [
            pending_text_chunks[i : i + text_bs] for i in range(0, len(pending_text_chunks), text_bs)
        ] + [
            pending_image_chunks[i : i + IMAGE_BATCH_SIZE]
            for i in range(0, len(pending_image_chunks), IMAGE_BATCH_SIZE)
        ]

        if batches:
            pending_total = len(pending_text_chunks) + len(pending_image_chunks)
            stage_msg = (
                f"Embedding {pending_total} items ({len(pending_text_chunks)} text, {len(pending_image_chunks)} images; "
                f"{reused_total} unchanged skipped) via {settings.EMBEDDING_MODEL}..."
                if reused_total > 0
                else f"Generating 4096d embeddings for {len(pending_text_chunks)} text chunks & {len(pending_image_chunks)} images..."
            )
            _update_repo_stage(
                db,
                repo,
                "embedding",
                58,
                stage_msg,
                duration_seconds=time.perf_counter() - started_at,
            )

            max_concurrency = max(1, settings.EMBEDDING_MAX_CONCURRENCY)
            first_batch_error: Optional[str] = None
            abort_early = False

            for wave_start in range(0, len(batches), max_concurrency):
                if _is_cancel_requested(db, repo.id):
                    _finalize_cancelled(db, repo, started_at)
                    return

                wave_batches = batches[wave_start : wave_start + max_concurrency]
                wave_outcomes: Dict[
                    int, List[tuple[List[Dict[str, Any]], Optional[EmbeddingBatchResult], Optional[Exception]]]
                ] = {}

                if len(wave_batches) == 1 or max_concurrency == 1:
                    for b_idx, batch in enumerate(wave_batches):
                        wave_outcomes[b_idx] = _embed_batch_with_isolation(batch)
                else:
                    with ThreadPoolExecutor(max_workers=len(wave_batches)) as pool:
                        future_map = {
                            pool.submit(_embed_batch_with_isolation, batch): b_idx
                            for b_idx, batch in enumerate(wave_batches)
                        }
                        for fut, b_idx in future_map.items():
                            wave_outcomes[b_idx] = fut.result()

                for b_idx in range(len(wave_batches)):
                    for sub_batch, res, err in wave_outcomes[b_idx]:
                        if err is None and res is not None:
                            vector_service.upsert_chunks(sub_batch, res.embeddings)
                            for ch in sub_batch:
                                cp = cp_by_chunk_id.get(ch["chunk_id"])
                                if cp is not None:
                                    cp.status = "embedded"
                                    cp.error_message = None
                                if ch.get("source_type") == "image" or ch.get("modality") in ("image", "text_image"):
                                    repo.image_embeddings_completed += 1
                                else:
                                    repo.text_chunks_embedded += 1
                            repo.chunks_embedded += len(sub_batch)
                            repo.vectors_stored += len(sub_batch)
                            repo.tokens_processed += res.total_tokens or sum(
                                int(c.get("token_count") or 0) for c in sub_batch
                            )
                            repo.api_requests_count += max(1, res.api_requests)
                        else:
                            err_msg = str(err) if err else "Unknown embedding error"
                            first_batch_error = first_batch_error or err_msg
                            for ch in sub_batch:
                                cp = cp_by_chunk_id.get(ch["chunk_id"])
                                if cp is not None:
                                    cp.status = "failed"
                                    cp.error_message = err_msg[:500]
                            repo.failed_chunks += len(sub_batch)
                            repo.api_requests_count += 1
                            if isinstance(err, EmbeddingAPIError) and err.status_code in (401, 403, 404):
                                abort_early = True

                completed_or_attempted = repo.chunks_embedded + repo.failed_chunks
                pct = 58 + int((completed_or_attempted / max(1, total_items)) * 36)
                _update_repo_stage(
                    db,
                    repo,
                    "embedding",
                    min(94, pct),
                    (
                        f"Embedded {repo.chunks_embedded}/{total_items} items "
                        f"({repo.text_chunks_embedded} text, {repo.image_embeddings_completed} images stored"
                        + (f", {repo.failed_chunks} failed" if repo.failed_chunks else "")
                        + ")..."
                    ),
                    duration_seconds=time.perf_counter() - started_at,
                )

                if abort_early:
                    for later_batch in batches[wave_start + max_concurrency :]:
                        for ch in later_batch:
                            cp = cp_by_chunk_id.get(ch["chunk_id"])
                            if cp is not None and cp.status == "pending":
                                cp.status = "failed"
                                cp.error_message = first_batch_error[:500] if first_batch_error else None
                            repo.failed_chunks += 1
                    db.commit()
                    break

            if repo.failed_chunks > 0:
                duration = round(time.perf_counter() - started_at, 2)
                _update_repo_stage(
                    db,
                    repo,
                    "failed",
                    min(94, repo.progress_percent),
                    (
                        f"Indexing incomplete: {repo.vectors_stored}/{total_items} vectors stored, "
                        f"{repo.failed_chunks} item(s) failed."
                    ),
                    error=first_batch_error or "One or more embedding batches failed.",
                    duration_seconds=duration,
                )
                db.add(
                    ActivityLog(
                        user_id=repo.owner_id,
                        repository_id=repo.id,
                        event_type="repository_failed",
                        title=f"{repo.name} indexing incomplete",
                        detail=f"{repo.failed_chunks} failed out of {total_items} items ({repo.vectors_stored} stored). Resume with Re-index.",
                        status="error",
                    )
                )
                db.commit()
                logger.warning(
                    f"Repository {repo.full_name} ({repo.id}) incomplete: {repo.failed_chunks} failed items."
                )
                return

        _update_repo_stage(
            db,
            repo,
            "indexing",
            97,
            f"Verifying {repo.vectors_stored} x {settings.EMBEDDING_DIMENSIONS}d vectors in ChromaDB...",
            duration_seconds=time.perf_counter() - started_at,
        )
        ver = vector_service.verify_repository_vectors(repo.id, expected_min_count=total_items)
        if not ver["dimensions_valid"]:
            raise RuntimeError(
                f"Vector verification failed in {settings.CHROMA_COLLECTION_NAME}: "
                f"stored={ver['vector_count']} expected>={total_items}"
            )

        duration = round(time.perf_counter() - started_at, 2)
        speed = round(repo.vectors_stored / max(0.1, duration), 2)
        repo.status = "completed"
        repo.progress_percent = 100
        repo.failed_chunks = 0
        repo.cancel_requested = False
        repo.error_message = None
        repo.indexing_duration_seconds = duration
        repo.processing_speed_items_per_sec = speed
        repo.last_indexed_at = datetime.now(timezone.utc)
        repo.current_stage_message = (
            f"Indexed {repo.files_parsed} files, {repo.text_chunks_embedded} text chunks & "
            f"{repo.image_embeddings_completed} images ({repo.vectors_stored} x {settings.EMBEDDING_DIMENSIONS}d vectors) in {duration:.1f}s."
        )

        db.add(
            ActivityLog(
                user_id=repo.owner_id,
                repository_id=repo.id,
                event_type="repository_indexed",
                title=f"{repo.name} indexed",
                detail=(
                    f"{repo.files_parsed} files, {repo.text_chunks_embedded} text + {repo.image_embeddings_completed} image vectors "
                    f"({reused_total} reused), {repo.tokens_processed} API tokens in {duration:.1f}s"
                ),
                status="success",
            )
        )
        db.commit()
        logger.info(f"Completed multimodal indexing for {repo.full_name} ({repo.id}) in {duration:.2f}s")

    except Exception as exc:
        logger.exception(f"Indexing failed for repository {repo_id}: {exc}")
        repo = db.query(Repository).filter(Repository.id == repo_id).first()
        if repo:
            _update_repo_stage(
                db,
                repo,
                "failed",
                0,
                "Indexing failed.",
                error=str(exc)[:1000],
                duration_seconds=time.perf_counter() - started_at,
            )
            db.add(
                ActivityLog(
                    user_id=repo.owner_id,
                    repository_id=repo.id,
                    event_type="repository_failed",
                    title=f"{repo.name} indexing failed",
                    detail=str(exc)[:300],
                    status="error",
                )
            )
            db.commit()
    finally:
        db.close()


def build_file_tree(files: List[RepositoryFile]) -> List[Dict[str, Any]]:
    root: Dict[str, Any] = {}

    for f in sorted(files, key=lambda item: item.path):
        parts = f.path.split("/")
        cursor = root
        for idx, part in enumerate(parts):
            is_last = idx == len(parts) - 1
            if is_last:
                cursor[part] = {
                    "name": part,
                    "path": f.path,
                    "type": "file",
                    "language": f.language,
                    "size_bytes": f.size_bytes,
                    "line_count": f.line_count,
                    "children": [],
                }
            else:
                if part not in cursor or cursor[part]["type"] != "directory":
                    prefix = "/".join(parts[: idx + 1])
                    cursor[part] = {
                        "name": part,
                        "path": prefix,
                        "type": "directory",
                        "children_map": {},
                    }
                cursor = cursor[part]["children_map"]

    def _serialize(node_map: Dict[str, Any]) -> List[Dict[str, Any]]:
        dirs: List[Dict[str, Any]] = []
        leaf_files: List[Dict[str, Any]] = []
        for _name, val in sorted(node_map.items(), key=lambda kv: kv[0].lower()):
            if val["type"] == "directory":
                dirs.append(
                    {
                        "name": val["name"],
                        "path": val["path"],
                        "type": "directory",
                        "children": _serialize(val["children_map"]),
                    }
                )
            else:
                leaf_files.append(val)
        return dirs + leaf_files

    return _serialize(root)


def read_repository_file(repo: Repository, rel_path: str, db: Optional[Session] = None) -> str:
    local_root = ensure_repository_local_files(repo, db=db)
    target = safe_join_repo_path(local_root, rel_path)
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"File '{rel_path}' not found in repository.")
    if is_sensitive_or_binary_file(target):
        raise ValueError("Access to sensitive or binary files is restricted.")
    raw = target.read_text(encoding="utf-8", errors="replace")
    return redact_inline_secrets(raw)


def read_repository_image(repo: Repository, rel_path: str, db: Optional[Session] = None) -> tuple[bytes, str]:
    local_root = ensure_repository_local_files(repo, db=db)
    target = safe_join_repo_path(local_root, rel_path)
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"Image '{rel_path}' not found in repository.")
    if not is_supported_image_file(target):
        raise ValueError("Unsupported or restricted file type for image preview.")

    raw = target.read_bytes()
    try:
        with Image.open(target) as img:
            img.verify()
            fmt = (img.format or "").upper()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError) as exc:
        raise ValueError(f"Invalid or corrupted image file: {exc}") from exc

    media_type = "image/png" if fmt == "PNG" else "image/jpeg"
    return raw, media_type
