from __future__ import annotations

from array import array
import threading
from typing import Any, Dict, List, Optional
import zlib

from app.core.config import get_settings
from app.core.logging import logger
from app.database import session as db_session_mod
from app.models.repository import Repository, RepositoryVector


def _encode_embedding(vec: List[float]) -> bytes:
    arr = array("f", vec)
    return zlib.compress(arr.tobytes(), level=1)


def _decode_embedding(raw: bytes) -> List[float]:
    arr = array("f")
    arr.frombytes(zlib.decompress(raw))
    return arr.tolist()


class VectorService:
    """
    Persistent ChromaDB manager for 4096-dimensional NVIDIA Nemotron 3.5 Embed 8B vectors.

    Stores text, image, and text_image document vectors inside versioned collection
    `codecraft_nemotron_35_embed_8b_v1`, keeping the previous collection isolated and
    available for rollback until migration succeeds cleanly.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client = None
        self._collection = None
        self._persist_dir: Optional[str] = None
        self._collection_name: Optional[str] = None

    def _get_collection(self, collection_name_override: Optional[str] = None):
        settings = get_settings()
        target_dir = settings.CHROMA_PERSIST_DIR
        target_name = collection_name_override or settings.CHROMA_COLLECTION_NAME
        if (
            self._collection is not None
            and self._persist_dir == target_dir
            and self._collection_name == target_name
        ):
            return self._collection

        with self._lock:
            if (
                self._collection is not None
                and self._persist_dir == target_dir
                and self._collection_name == target_name
            ):
                return self._collection
            import chromadb

            self._client = chromadb.PersistentClient(path=target_dir)
            self._collection = self._client.get_or_create_collection(
                name=target_name,
                metadata={
                    "hnsw:space": "cosine",
                    "embedding_model": settings.EMBEDDING_MODEL,
                    "embedding_provider": settings.EMBEDDING_PROVIDER,
                    "embedding_dimensions": int(settings.EMBEDDING_DIMENSIONS),
                },
            )
            self._persist_dir = target_dir
            self._collection_name = target_name
            return self._collection

    def upsert_chunks(self, chunks: List[Dict[str, Any]], embeddings: List[List[float]]) -> int:
        if not chunks:
            return 0
        if len(chunks) != len(embeddings):
            raise ValueError(f"Chunk/embedding count mismatch: {len(chunks)} vs {len(embeddings)}")

        settings = get_settings()
        expected_dim = settings.EMBEDDING_DIMENSIONS
        for idx, vec in enumerate(embeddings):
            if len(vec) != expected_dim:
                raise ValueError(
                    f"Vector dimension mismatch at chunk {idx}: expected {expected_dim}, got {len(vec)}"
                )

        collection = self._get_collection()

        ids = [c["chunk_id"] for c in chunks]
        documents = [c["document"] for c in chunks]
        metadatas = [
            {
                "repository_id": str(c["repository_id"]),
                "chunk_id": str(c["chunk_id"]),
                "file_path": str(c["file_path"]),
                "source_type": str(c.get("source_type") or "code"),
                "modality": str(c.get("modality") or "text"),
                "language": str(c["language"]),
                "symbol_name": str(c["symbol_name"]),
                "parent_symbol": str(c.get("parent_symbol") or ""),
                "symbol_type": str(c["symbol_type"]),
                "start_line": int(c.get("start_line") or 1),
                "end_line": int(c.get("end_line") or 1),
                "commit_sha": str(c.get("commit_sha") or ""),
                "content_hash": str(c.get("content_hash") or ""),
                "embedding_model": str(c.get("embedding_model") or settings.EMBEDDING_MODEL),
                "embedding_dimensions": int(expected_dim),
                "image_width": int(c.get("image_width") or 0),
                "image_height": int(c.get("image_height") or 0),
                "token_count": int(c.get("token_count") or 0),
                "imports": ", ".join(c.get("imports") or [])[:500],
            }
            for c in chunks
        ]

        batch_size = 200
        for start in range(0, len(ids), batch_size):
            end = start + batch_size
            collection.upsert(
                ids=ids[start:end],
                embeddings=embeddings[start:end],
                documents=documents[start:end],
                metadatas=metadatas[start:end],
            )
        self._persist_vectors_to_db(ids, documents, metadatas, embeddings)
        return len(ids)

    def _persist_vectors_to_db(
        self,
        ids: List[str],
        documents: List[str],
        metadatas: List[Dict[str, Any]],
        embeddings: List[List[float]],
    ) -> None:
        """Best-effort compressed embedding mirror in SQL/Postgres so ephemeral ChromaDB restarts recover without re-embedding."""
        if not ids:
            return
        db = db_session_mod.SessionLocal()
        try:
            repo_ids = {str(m.get("repository_id") or "") for m in metadatas if m.get("repository_id")}
            if not repo_ids:
                return
            existing_repos = {
                r[0]
                for r in db.query(Repository.id).filter(Repository.id.in_(list(repo_ids))).all()
            }
            if not existing_repos:
                return

            existing_rows = {
                (row.repository_id, row.chunk_id): row
                for row in db.query(RepositoryVector)
                .filter(
                    RepositoryVector.repository_id.in_(list(existing_repos)),
                    RepositoryVector.chunk_id.in_(ids),
                )
                .all()
            }

            for idx, cid in enumerate(ids):
                meta = metadatas[idx]
                repo_id = str(meta.get("repository_id") or "")
                if repo_id not in existing_repos:
                    continue
                encoded = _encode_embedding(embeddings[idx])
                row = existing_rows.get((repo_id, cid))
                if row is None:
                    db.add(
                        RepositoryVector(
                            repository_id=repo_id,
                            chunk_id=cid,
                            document=documents[idx],
                            metadata_json=meta,
                            embedding_zlib=encoded,
                        )
                    )
                else:
                    row.document = documents[idx]
                    row.metadata_json = meta
                    row.embedding_zlib = encoded
            db.commit()
        except Exception as exc:
            db.rollback()
            logger.debug(f"Skipped DB vector mirror write: {exc}")
        finally:
            db.close()

    def _ensure_repository_hydrated(self, repository_id: str) -> int:
        """Restore repository vectors from persistent SQL/Postgres backup into ChromaDB if ephemeral disk cleared."""
        collection = self._get_collection()
        try:
            existing = collection.get(where={"repository_id": repository_id}, limit=1, include=[])
            if existing.get("ids"):
                return 0
        except Exception:
            return 0

        settings = get_settings()
        expected_dim = settings.EMBEDDING_DIMENSIONS
        db = db_session_mod.SessionLocal()
        try:
            rows = (
                db.query(RepositoryVector)
                .filter(RepositoryVector.repository_id == repository_id)
                .all()
            )
            if not rows:
                return 0

            restored_ids: List[str] = []
            restored_docs: List[str] = []
            restored_metas: List[Dict[str, Any]] = []
            restored_vecs: List[List[float]] = []

            for row in rows:
                try:
                    vec = _decode_embedding(row.embedding_zlib)
                except Exception:
                    continue
                if len(vec) != expected_dim:
                    continue
                meta = dict(row.metadata_json or {})
                meta.setdefault("repository_id", repository_id)
                meta.setdefault("chunk_id", row.chunk_id)
                restored_ids.append(row.chunk_id)
                restored_docs.append(row.document)
                restored_metas.append(meta)
                restored_vecs.append(vec)

            if not restored_ids:
                return 0

            batch_size = 200
            for start in range(0, len(restored_ids), batch_size):
                end = start + batch_size
                collection.upsert(
                    ids=restored_ids[start:end],
                    embeddings=restored_vecs[start:end],
                    documents=restored_docs[start:end],
                    metadatas=restored_metas[start:end],
                )
            logger.info(
                f"Hydrated {len(restored_ids)} vectors for repository {repository_id} from database backup."
            )
            return len(restored_ids)
        except Exception as exc:
            logger.debug(f"Could not hydrate vectors for {repository_id} from DB: {exc}")
            return 0
        finally:
            db.close()

    def get_existing_chunk_hashes(self, repository_id: str) -> Dict[str, str]:
        """Return mapping `{chunk_id: content_hash}` currently stored in the active collection."""
        collection = self._get_collection()
        self._ensure_repository_hydrated(repository_id)
        try:
            res = collection.get(
                where={"repository_id": repository_id},
                include=["metadatas"],
            )
        except Exception as exc:
            logger.debug(f"Could not read existing chunk hashes for {repository_id}: {exc}")
            return {}
        ids = res.get("ids") or []
        metas = res.get("metadatas") or []
        out: Dict[str, str] = {}
        for idx, cid in enumerate(ids):
            meta = metas[idx] if idx < len(metas) and isinstance(metas[idx], dict) else {}
            out[str(cid)] = str(meta.get("content_hash") or "")
        return out

    def delete_chunk_ids(self, chunk_ids: List[str]) -> None:
        if not chunk_ids:
            return
        collection = self._get_collection()
        for start in range(0, len(chunk_ids), 200):
            collection.delete(ids=chunk_ids[start : start + 200])
        db = db_session_mod.SessionLocal()
        try:
            for start in range(0, len(chunk_ids), 200):
                db.query(RepositoryVector).filter(
                    RepositoryVector.chunk_id.in_(chunk_ids[start : start + 200])
                ).delete(synchronize_session=False)
            db.commit()
        except Exception as exc:
            db.rollback()
            logger.debug(f"Skipped DB chunk vector deletion: {exc}")
        finally:
            db.close()

    def query_repository(
        self,
        repository_id: str,
        query_embedding: List[float],
        top_k: int = 12,
        language: Optional[str] = None,
        symbol_type: Optional[str] = None,
        source_filter: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        settings = get_settings()
        if len(query_embedding) != settings.EMBEDDING_DIMENSIONS:
            raise ValueError(
                f"Query vector dimension mismatch: expected {settings.EMBEDDING_DIMENSIONS}, got {len(query_embedding)}"
            )

        collection = self._get_collection()
        self._ensure_repository_hydrated(repository_id)

        clauses: List[Dict[str, Any]] = [{"repository_id": repository_id}]
        if language:
            clauses.append({"language": language})
        if symbol_type:
            clauses.append({"symbol_type": symbol_type})
        if source_filter == "code":
            clauses.append({"source_type": {"$in": ["code", "config"]}})
        elif source_filter == "documentation":
            clauses.append({"source_type": "documentation"})
        elif source_filter == "images":
            clauses.append({"source_type": "image"})

        where_filter: Dict[str, Any] = clauses[0] if len(clauses) == 1 else {"$and": clauses}

        try:
            res = collection.query(
                query_embeddings=[query_embedding],
                n_results=max(1, top_k),
                where=where_filter,
                include=["documents", "metadatas", "distances"],
            )
        except Exception as exc:
            logger.warning(f"ChromaDB query error for repo {repository_id}: {exc}")
            return []

        ids = (res.get("ids") or [[]])[0]
        docs = (res.get("documents") or [[]])[0]
        metas = (res.get("metadatas") or [[]])[0]
        dists = (res.get("distances") or [[]])[0]

        results: List[Dict[str, Any]] = []
        for idx, meta in enumerate(metas):
            distance = float(dists[idx]) if idx < len(dists) else 1.0
            similarity = max(0.0, 1.0 - distance)
            doc = docs[idx] if idx < len(docs) else ""
            lines = doc.splitlines()
            snippet = "\n".join(lines[1:]) if len(lines) > 1 and lines[0].startswith("File: ") else doc
            results.append(
                {
                    "chunk_id": ids[idx] if idx < len(ids) else "",
                    "file_path": meta.get("file_path", ""),
                    "source_type": meta.get("source_type", "code"),
                    "modality": meta.get("modality", "text"),
                    "language": meta.get("language", "text"),
                    "symbol_name": meta.get("symbol_name", ""),
                    "parent_symbol": meta.get("parent_symbol", ""),
                    "symbol_type": meta.get("symbol_type", "module_chunk"),
                    "start_line": int(meta.get("start_line", 1)),
                    "end_line": int(meta.get("end_line", 1)),
                    "commit_sha": meta.get("commit_sha", ""),
                    "content_hash": meta.get("content_hash", ""),
                    "embedding_model": meta.get("embedding_model", ""),
                    "image_width": int(meta.get("image_width", 0)),
                    "image_height": int(meta.get("image_height", 0)),
                    "imports": [s.strip() for s in str(meta.get("imports", "")).split(",") if s.strip()],
                    "snippet": snippet,
                    "score": round(similarity, 4),
                }
            )
        return results

    def verify_repository_vectors(self, repository_id: str, expected_min_count: int = 1) -> Dict[str, Any]:
        """Verify stored vector count and dimension alignment for migration confirmation."""
        settings = get_settings()
        collection = self._get_collection()
        self._ensure_repository_hydrated(repository_id)
        res = collection.get(
            where={"repository_id": repository_id},
            include=["metadatas"],
        )
        ids = res.get("ids") or []
        metas = res.get("metadatas") or []
        dims_ok = all(
            int(m.get("embedding_dimensions") or 0) == settings.EMBEDDING_DIMENSIONS
            for m in metas
            if isinstance(m, dict)
        )
        modalities = {}
        for m in metas:
            if isinstance(m, dict):
                mod = str(m.get("modality") or "text")
                modalities[mod] = modalities.get(mod, 0) + 1
        return {
            "collection": settings.CHROMA_COLLECTION_NAME,
            "repository_id": repository_id,
            "vector_count": len(ids),
            "dimensions_valid": dims_ok and len(ids) >= expected_min_count,
            "modalities": modalities,
        }

    def get_collection_inventory(self) -> Dict[str, Any]:
        """Inspect active 8B collection alongside preserved prior collections for safe rollback verification."""
        settings = get_settings()
        self._get_collection()
        out: Dict[str, Any] = {"active_collection": settings.CHROMA_COLLECTION_NAME, "collections": {}}
        if self._client is None:
            return out
        for col in self._client.list_collections():
            out["collections"][col.name] = {
                "count": col.count(),
                "metadata": col.metadata or {},
            }
        return out

    def delete_repository_vectors(self, repository_id: str, include_previous: bool = False) -> None:
        try:
            collection = self._get_collection()
            collection.delete(where={"repository_id": repository_id})
        except Exception as exc:
            logger.warning(f"Failed deleting ChromaDB vectors for repo {repository_id}: {exc}")

        db = db_session_mod.SessionLocal()
        try:
            db.query(RepositoryVector).filter(RepositoryVector.repository_id == repository_id).delete()
            db.commit()
        except Exception as exc:
            db.rollback()
            logger.debug(f"Skipped DB vector backup deletion for {repository_id}: {exc}")
        finally:
            db.close()

        if include_previous:
            settings = get_settings()
            if self._client is not None:
                for prev_name in (settings.CHROMA_PREVIOUS_COLLECTION_NAME, "codecraft_code_chunks"):
                    try:
                        prev_col = self._client.get_collection(name=prev_name)
                        prev_col.delete(where={"repository_id": repository_id})
                    except Exception:
                        pass

    def check_status(self) -> tuple[str, str]:
        try:
            settings = get_settings()
            collection = self._get_collection()
            count = collection.count()
            return (
                "online",
                f"ChromaDB '{settings.CHROMA_COLLECTION_NAME}' ready ({count} x {settings.EMBEDDING_DIMENSIONS}d vectors)",
            )
        except Exception as exc:
            return "offline", f"ChromaDB unavailable: {exc}"


vector_service = VectorService()
