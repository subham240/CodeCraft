from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.repository import CodeSymbol, RepositoryFile
from app.services.embedding_service import embedding_service
from app.services.vector_service import vector_service

TOKEN_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]{1,}")


def _tokenize_query(query: str) -> List[str]:
    stop = {"the", "and", "for", "with", "how", "does", "what", "where", "this", "that", "from", "into", "is", "are", "in", "to", "of", "a", "an", "show"}
    return [t.lower() for t in TOKEN_RE.findall(query) if t.lower() not in stop]


def retrieve_repository_context(
    db: Session,
    repository_id: str,
    query: str,
    top_k: Optional[int] = None,
    language: Optional[str] = None,
    symbol_type: Optional[str] = None,
    mode: str = "hybrid",
    source_filter: str = "all",
) -> List[Dict[str, Any]]:
    settings = get_settings()
    k = top_k or settings.RETRIEVAL_TOP_K
    keywords = _tokenize_query(query)

    merged: Dict[tuple[str, int, int], Dict[str, Any]] = {}

    # 1. Text-only semantic search against 4096d multimodal ChromaDB collection
    if mode in ("hybrid", "semantic"):
        query_vec = embedding_service.embed_query(query)
        sem_results = vector_service.query_repository(
            repository_id=repository_id,
            query_embedding=query_vec,
            top_k=max(k * 2, 16),
            language=language,
            symbol_type=symbol_type,
            source_filter=source_filter,
        )
        for item in sem_results:
            key = (item["file_path"], item["start_line"], item["end_line"])
            item["match_type"] = "semantic"
            merged[key] = item

    # 2. Lexical / symbol matching across SQLite CodeSymbol records (skipped when filtering exclusively for images)
    if mode in ("hybrid", "keyword") and keywords and source_filter in ("all", "code"):
        sym_query = db.query(CodeSymbol).filter(CodeSymbol.repository_id == repository_id)
        if language:
            sym_query = sym_query.filter(CodeSymbol.language == language)
        if symbol_type:
            sym_query = sym_query.filter(CodeSymbol.symbol_type == symbol_type)

        symbols = sym_query.all()
        for sym in symbols:
            hay = f"{sym.file_path} {sym.qualified_name} {sym.docstring or ''} {sym.source_code[:800]}".lower()
            hits = sum(1 for kw in keywords if kw in hay)
            if hits == 0:
                continue
            name_bonus = sum(0.25 for kw in keywords if kw in sym.name.lower() or kw in sym.file_path.lower())
            lex_score = min(0.99, (hits / max(1, len(keywords))) * 0.65 + name_bonus)

            key = (sym.file_path, sym.start_line, sym.end_line)
            if key in merged:
                merged[key]["score"] = round(min(1.0, merged[key]["score"] * 0.7 + lex_score * 0.45), 4)
                merged[key]["match_type"] = "hybrid"
            else:
                merged[key] = {
                    "chunk_id": sym.chunk_id or sym.id,
                    "file_path": sym.file_path,
                    "source_type": "code",
                    "modality": "text",
                    "language": sym.language,
                    "symbol_name": sym.qualified_name,
                    "parent_symbol": sym.qualified_name.rsplit(".", 1)[0] if "." in sym.qualified_name else sym.file_path,
                    "symbol_type": sym.symbol_type,
                    "start_line": sym.start_line,
                    "end_line": sym.end_line,
                    "image_width": 0,
                    "image_height": 0,
                    "imports": sym.imports or [],
                    "snippet": sym.source_code,
                    "score": round(lex_score, 4),
                    "match_type": "keyword",
                }

    # 3. Lexical file path & visual documentation matching when matching source_filter
    if mode in ("hybrid", "keyword") and keywords and len(merged) < k:
        repo_files = db.query(RepositoryFile).filter(RepositoryFile.repository_id == repository_id).all()
        for rf in repo_files:
            if language and rf.language != language:
                continue
            is_img = rf.language == "image" or rf.category == "image"
            is_doc = rf.category == "docs" or rf.language == "markdown"
            if source_filter == "images" and not is_img:
                continue
            if source_filter == "documentation" and not is_doc:
                continue
            if source_filter == "code" and (is_img or is_doc):
                continue
            if any(kw in rf.path.lower() for kw in keywords):
                already = any(item["file_path"] == rf.path for item in merged.values())
                if not already:
                    s_type = "image" if is_img else ("documentation" if is_doc else "code")
                    mod = "image" if is_img else "text"
                    merged[(rf.path, 1, min(rf.line_count or 1, 80))] = {
                        "chunk_id": rf.id,
                        "file_path": rf.path,
                        "source_type": s_type,
                        "modality": mod,
                        "language": rf.language,
                        "symbol_name": rf.path.split("/")[-1],
                        "parent_symbol": rf.path,
                        "symbol_type": "image_asset" if is_img else "file",
                        "start_line": 1,
                        "end_line": min(rf.line_count or 1, 80),
                        "image_width": 0,
                        "image_height": 0,
                        "imports": rf.imports or [],
                        "snippet": f"# {'Image asset' if is_img else 'File path match'}: {rf.path} ({rf.language})",
                        "score": 0.45,
                        "match_type": "keyword",
                    }

    ranked = sorted(merged.values(), key=lambda x: x["score"], reverse=True)

    final_items: List[Dict[str, Any]] = []
    seen_ranges: Dict[str, List[tuple[int, int]]] = {}
    char_budget = settings.MAX_CONTEXT_CHARS
    used_chars = 0

    for item in ranked:
        fp = item["file_path"]
        s, e = item["start_line"], item["end_line"]
        if any(not (e < rs or s > re_) for rs, re_ in seen_ranges.get(fp, [])):
            continue
        snippet_len = len(item.get("snippet") or "")
        if used_chars + snippet_len > char_budget and final_items:
            continue
        seen_ranges.setdefault(fp, []).append((s, e))
        used_chars += snippet_len
        final_items.append(item)
        if len(final_items) >= k:
            break

    return final_items
