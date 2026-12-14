from __future__ import annotations

from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from app.models.repository import CodeSymbol
from app.schemas.analysis import FunctionItem


def list_repository_functions(
    db: Session,
    repository_id: str,
    search: Optional[str] = None,
    language: Optional[str] = None,
    file_path: Optional[str] = None,
    symbol_type: Optional[str] = None,
    limit: int = 200,
) -> List[FunctionItem]:
    all_symbols = db.query(CodeSymbol).filter(CodeSymbol.repository_id == repository_id).all()

    # Build static reverse-call index
    called_by_map: Dict[str, List[Dict[str, object]]] = {}
    for sym in all_symbols:
        for callee in sym.calls or []:
            called_by_map.setdefault(callee, []).append(
                {
                    "name": sym.qualified_name,
                    "file_path": sym.file_path,
                    "start_line": sym.start_line,
                }
            )

    filtered = all_symbols
    if language:
        filtered = [s for s in filtered if s.language.lower() == language.lower()]
    if file_path:
        filtered = [s for s in filtered if file_path.lower() in s.file_path.lower()]
    if symbol_type:
        filtered = [s for s in filtered if s.symbol_type.lower() == symbol_type.lower()]
    if search:
        q = search.lower().strip()
        filtered = [
            s
            for s in filtered
            if q in s.name.lower()
            or q in s.qualified_name.lower()
            or q in s.file_path.lower()
            or q in (s.docstring or "").lower()
        ]

    items: List[FunctionItem] = []
    for sym in filtered[:limit]:
        items.append(
            FunctionItem(
                id=sym.id,
                file_path=sym.file_path,
                language=sym.language,
                name=sym.name,
                qualified_name=sym.qualified_name,
                symbol_type=sym.symbol_type,
                start_line=sym.start_line,
                end_line=sym.end_line,
                parameters=sym.parameters or [],
                return_type=sym.return_type,
                calls=sym.calls or [],
                called_by=called_by_map.get(sym.name, [])[:15],
                imports=sym.imports or [],
                docstring=sym.docstring,
                source_code=sym.source_code,
            )
        )
    return items
