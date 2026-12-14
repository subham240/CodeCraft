from __future__ import annotations

from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List

from sqlalchemy.orm import Session

from app.models.repository import CodeSymbol, Repository, RepositoryFile
from app.schemas.analysis import ArchitectureResponse


def _resolve_import_to_file(imp: str, source_file: str, all_paths: set[str], stem_map: Dict[str, List[str]]) -> List[str]:
    matches: List[str] = []
    cleaned = imp.strip().strip("\"'")
    if not cleaned:
        return matches

    # Relative JS/TS import: ./foo, ../bar/baz
    if cleaned.startswith("."):
        base_dir = Path(source_file).parent
        resolved = (base_dir / cleaned).as_posix()
        # Normalize .. segments manually via Path parts
        norm_parts: List[str] = []
        for part in resolved.split("/"):
            if part in ("", "."):
                continue
            if part == "..":
                if norm_parts:
                    norm_parts.pop()
            else:
                norm_parts.append(part)
        prefix = "/".join(norm_parts)
        for ext in ("", ".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.tsx", "/index.js"):
            candidate = prefix + ext
            if candidate in all_paths:
                matches.append(candidate)
                return matches

    # Dotted Python/Java import: app.services.auth_service -> app/services/auth_service.py
    dotted_as_path = cleaned.replace(".", "/")
    for candidate in (f"{dotted_as_path}.py", f"{dotted_as_path}/__init__.py", f"src/{dotted_as_path}.java"):
        if candidate in all_paths:
            matches.append(candidate)
            return matches

    # Fallback tail segment match
    tail = cleaned.split("/")[-1].split(".")[-1]
    if tail in stem_map:
        for cand in stem_map[tail]:
            if cand != source_file:
                matches.append(cand)
                break
    return matches


def build_architecture_graph(db: Session, repo: Repository) -> ArchitectureResponse:
    files = db.query(RepositoryFile).filter(RepositoryFile.repository_id == repo.id).all()
    symbols = db.query(CodeSymbol).filter(CodeSymbol.repository_id == repo.id).all()

    sym_count_by_file: Dict[str, int] = defaultdict(int)
    for s in symbols:
        sym_count_by_file[s.file_path] += 1

    # Prioritize meaningful code files for readable interactive React Flow graph (cap at 75 nodes)
    prioritized = sorted(
        files,
        key=lambda f: (
            0 if f.is_entry_point else 1,
            0 if f.category in {"backend", "frontend"} else 1,
            -(sym_count_by_file.get(f.path, 0)),
            f.path,
        ),
    )[:75]

    all_paths = {f.path for f in prioritized}
    stem_map: Dict[str, List[str]] = defaultdict(list)
    for f in prioritized:
        stem_map[Path(f.path).stem].append(f.path)

    # Build directed dependency edges
    edges: List[Dict[str, Any]] = []
    seen_edges = set()
    in_degree: Dict[str, int] = defaultdict(int)
    out_degree: Dict[str, int] = defaultdict(int)

    for f in prioritized:
        for imp in f.imports or []:
            targets = _resolve_import_to_file(imp, f.path, all_paths, stem_map)
            for tgt in targets:
                if tgt == f.path:
                    continue
                key = (f.path, tgt)
                if key in seen_edges:
                    continue
                seen_edges.add(key)
                in_degree[tgt] += 1
                out_degree[f.path] += 1
                edges.append(
                    {
                        "id": f"e-{f.path}->{tgt}",
                        "source": f.path,
                        "target": tgt,
                        "type": "imports",
                        "label": "imports",
                    }
                )

    # Group files by top-level module/folder and assign balanced 2D grid coordinates
    layer_order = ["frontend", "backend", "database", "config", "tests", "docs", "other"]
    grouped: Dict[str, List[RepositoryFile]] = defaultdict(list)
    modules_summary: Dict[str, List[str]] = defaultdict(list)

    for f in prioritized:
        grouped[f.category].append(f)
        top_dir = f.path.split("/")[0] if "/" in f.path else "root"
        modules_summary[top_dir].append(f.path)

    # Order nodes by layer priority & connectivity, placing them on a balanced 2D grid (max 4 columns)
    ordered_nodes_meta: List[tuple[str, RepositoryFile]] = []
    for layer in layer_order:
        layer_files = grouped.get(layer, [])
        for f in layer_files:
            ordered_nodes_meta.append((layer, f))

    total_count = len(ordered_nodes_meta) + len(repo.databases or [])
    grid_cols = min(4, max(2, round((max(total_count, 1) * 1.2) ** 0.5)))

    nodes: List[Dict[str, Any]] = []
    for idx, (layer, f) in enumerate(ordered_nodes_meta):
        col = idx % grid_cols
        row = idx // grid_cols
        nodes.append(
            {
                "id": f.path,
                "label": Path(f.path).name,
                "file_path": f.path,
                "layer": layer,
                "language": f.language,
                "line_count": f.line_count,
                "symbol_count": sym_count_by_file.get(f.path, 0),
                "is_entry_point": f.is_entry_point,
                "in_degree": in_degree.get(f.path, 0),
                "out_degree": out_degree.get(f.path, 0),
                "imports": f.imports or [],
                "position": {"x": col * 290, "y": row * 125},
            }
        )

    # Add detected database technology nodes connected to backend files referencing DB imports
    db_markers = {
        "SQLite": ["sqlite", "sqlite3"],
        "PostgreSQL": ["psycopg", "asyncpg", "postgres"],
        "MongoDB": ["pymongo", "mongoose", "mongodb"],
        "Redis": ["redis", "ioredis"],
        "ChromaDB": ["chromadb"],
    }
    base_idx = len(ordered_nodes_meta)
    for db_idx, db_name in enumerate(repo.databases or []):
        db_node_id = f"db::{db_name}"
        slot = base_idx + db_idx
        nodes.append(
            {
                "id": db_node_id,
                "label": db_name,
                "file_path": "",
                "layer": "database",
                "language": "database",
                "line_count": 0,
                "symbol_count": 0,
                "is_entry_point": False,
                "in_degree": 0,
                "out_degree": 0,
                "imports": [],
                "position": {"x": (slot % grid_cols) * 290, "y": (slot // grid_cols) * 125},
            }
        )
        markers = db_markers.get(db_name, [db_name.lower()])
        for f in prioritized:
            imp_str = " ".join(f.imports or []).lower()
            if any(m in imp_str for m in markers) or ("sqlalchemy" in imp_str and db_name in {"SQLite", "PostgreSQL"}):
                edges.append(
                    {
                        "id": f"e-{f.path}->{db_node_id}",
                        "source": f.path,
                        "target": db_node_id,
                        "type": "database",
                        "label": "connects",
                    }
                )

    return ArchitectureResponse(
        repository_id=repo.id,
        repository_name=repo.full_name,
        nodes=nodes,
        edges=edges,
        modules=dict(modules_summary),
        api_endpoints=repo.api_endpoints or [],
        databases=repo.databases or [],
        frameworks=repo.frameworks or [],
        entry_points=repo.entry_points or [],
        important_dependencies=repo.important_dependencies or [],
        metrics={
            "total_files": repo.total_files,
            "indexed_files": repo.indexed_files,
            "total_functions": repo.total_functions,
            "total_classes": repo.total_classes,
            "total_lines": repo.total_lines,
            "graph_nodes": len(nodes),
            "graph_edges": len(edges),
        },
    )
