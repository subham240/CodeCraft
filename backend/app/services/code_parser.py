from __future__ import annotations

import posixpath
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from app.core.config import get_settings
from app.core.logging import logger
from app.utils.secret_filter import redact_inline_secrets
from app.utils.tokenizer import compute_content_hash, count_tokens, split_text_to_token_budget

EXTENSION_LANGUAGE_MAP: Dict[str, str] = {
    ".py": "python",
    ".pyw": "python",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".jsx": "javascript",
    ".ts": "typescript",
    ".mts": "typescript",
    ".tsx": "tsx",
    ".java": "java",
    ".c": "c",
    ".h": "c",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".hpp": "cpp",
    ".hxx": "cpp",
    ".html": "html",
    ".htm": "html",
    ".css": "css",
    ".scss": "css",
    ".json": "json",
    ".yaml": "yaml",
    ".yml": "yaml",
    ".toml": "toml",
    ".md": "markdown",
    ".sql": "sql",
    ".sh": "bash",
    ".ps1": "powershell",
    ".xml": "xml",
    ".txt": "text",
    ".env.example": "env",
}


@dataclass
class ParsedSymbol:
    name: str
    qualified_name: str
    symbol_type: str  # function, method, class, component, route, module_chunk
    start_line: int
    end_line: int
    parent_symbol: Optional[str] = None
    parameters: List[str] = field(default_factory=list)
    return_type: Optional[str] = None
    calls: List[str] = field(default_factory=list)
    docstring: Optional[str] = None
    source_code: str = ""


@dataclass
class ParsedFileResult:
    file_path: str
    language: str
    line_count: int
    imports: List[str] = field(default_factory=list)
    symbols: List[ParsedSymbol] = field(default_factory=list)
    api_routes: List[Dict[str, Any]] = field(default_factory=list)
    chunks: List[Dict[str, Any]] = field(default_factory=list)


def detect_language(rel_path: str) -> str:
    p = Path(rel_path)
    name_lower = p.name.lower()
    if name_lower == "dockerfile":
        return "dockerfile"
    if name_lower.endswith(".env.example"):
        return "env"
    return EXTENSION_LANGUAGE_MAP.get(p.suffix.lower(), "text")


class TreeSitterRegistry:
    """Lazy-loading, version-resilient registry for Tree-sitter language grammars."""

    def __init__(self) -> None:
        self._parsers: Dict[str, Any] = {}
        self._loaded = False

    def _make_parser(self, language_ptr_fn: Callable[[], Any]) -> Optional[Any]:
        try:
            from tree_sitter import Language, Parser

            lang_raw = language_ptr_fn()
            lang = lang_raw if isinstance(lang_raw, Language) else Language(lang_raw)
            try:
                return Parser(lang)
            except TypeError:
                parser = Parser()
                if hasattr(parser, "language"):
                    parser.language = lang
                elif hasattr(parser, "set_language"):
                    parser.set_language(lang)
                return parser
        except Exception as exc:
            logger.debug(f"Could not initialize Tree-sitter grammar: {exc}")
            return None

    def _ensure_loaded(self) -> None:
        if self._loaded:
            return
        self._loaded = True
        loaders: Dict[str, Callable[[], Optional[Any]]] = {}

        try:
            import tree_sitter_python as tsp
            loaders["python"] = lambda: self._make_parser(tsp.language)
        except ImportError:
            pass
        try:
            import tree_sitter_javascript as tsjs
            loaders["javascript"] = lambda: self._make_parser(tsjs.language)
        except ImportError:
            pass
        try:
            import tree_sitter_typescript as tsts
            loaders["typescript"] = lambda: self._make_parser(tsts.language_typescript)
            loaders["tsx"] = lambda: self._make_parser(tsts.language_tsx)
        except ImportError:
            pass
        try:
            import tree_sitter_java as tsjava
            loaders["java"] = lambda: self._make_parser(tsjava.language)
        except ImportError:
            pass
        try:
            import tree_sitter_c as tsc
            loaders["c"] = lambda: self._make_parser(tsc.language)
        except ImportError:
            pass
        try:
            import tree_sitter_cpp as tscpp
            loaders["cpp"] = lambda: self._make_parser(tscpp.language)
        except ImportError:
            pass
        try:
            import tree_sitter_html as tshtml
            loaders["html"] = lambda: self._make_parser(tshtml.language)
        except ImportError:
            pass
        try:
            import tree_sitter_css as tscss
            loaders["css"] = lambda: self._make_parser(tscss.language)
        except ImportError:
            pass

        for lang_name, factory in loaders.items():
            parser = factory()
            if parser is not None:
                self._parsers[lang_name] = parser

    def get_parser(self, language: str) -> Optional[Any]:
        self._ensure_loaded()
        return self._parsers.get(language)


_ts_registry = TreeSitterRegistry()


def _node_text(source_bytes: bytes, node: Any) -> str:
    return source_bytes[node.start_byte : node.end_byte].decode("utf-8", errors="replace")


def _extract_calls_from_node(source_bytes: bytes, node: Any, language: str) -> List[str]:
    calls: List[str] = []
    seen = set()
    call_node_types = {
        "python": {"call"},
        "javascript": {"call_expression", "new_expression"},
        "typescript": {"call_expression", "new_expression"},
        "tsx": {"call_expression", "new_expression"},
        "java": {"method_invocation", "object_creation_expression"},
        "c": {"call_expression"},
        "cpp": {"call_expression"},
    }.get(language, {"call", "call_expression"})

    stack = [node]
    while stack:
        cur = stack.pop()
        if cur.type in call_node_types:
            callee = (
                cur.child_by_field_name("function")
                or cur.child_by_field_name("name")
                or cur.child_by_field_name("constructor")
            )
            if callee is None and cur.named_children:
                callee = cur.named_children[0]
            if callee is not None:
                raw = _node_text(source_bytes, callee).strip()
                # Normalize e.g. self.foo or obj.bar -> keep last segment + full if short
                short_name = raw.split(".")[-1].split("::")[-1].split("->")[-1]
                if short_name and re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", short_name):
                    if short_name not in seen and len(calls) < 40:
                        seen.add(short_name)
                        calls.append(short_name)
        for child in reversed(cur.children):
            stack.append(child)
    return calls


def _extract_params_from_node(source_bytes: bytes, params_node: Any) -> List[str]:
    if params_node is None:
        return []
    raw = _node_text(source_bytes, params_node).strip()
    if raw.startswith("(") and raw.endswith(")"):
        raw = raw[1:-1]
    params: List[str] = []
    for part in raw.split(","):
        cleaned = part.strip()
        if cleaned and cleaned not in {"self", "cls"}:
            params.append(cleaned[:80])
    return params[:15]


def _extract_python(source_bytes: bytes, root: Any) -> tuple[List[str], List[ParsedSymbol]]:
    imports: List[str] = []
    symbols: List[ParsedSymbol] = []

    def walk(node: Any, class_ctx: Optional[str] = None) -> None:
        if node.type == "import_statement":
            imports.append(_node_text(source_bytes, node).replace("import ", "").strip())
            return
        if node.type == "import_from_statement":
            mod_node = node.child_by_field_name("module_name")
            if mod_node:
                imports.append(_node_text(source_bytes, mod_node).strip())
            else:
                imports.append(_node_text(source_bytes, node).strip())
            return

        if node.type == "class_definition":
            name_node = node.child_by_field_name("name")
            cls_name = _node_text(source_bytes, name_node) if name_node else "AnonymousClass"
            symbols.append(
                ParsedSymbol(
                    name=cls_name,
                    qualified_name=cls_name,
                    symbol_type="class",
                    start_line=node.start_point[0] + 1,
                    end_line=node.end_point[0] + 1,
                    source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                )
            )
            body = node.child_by_field_name("body")
            if body:
                for child in body.children:
                    walk(child, class_ctx=cls_name)
            return

        if node.type in {"function_definition", "async_function_definition"}:
            name_node = node.child_by_field_name("name")
            fn_name = _node_text(source_bytes, name_node) if name_node else "anonymous"
            params_node = node.child_by_field_name("parameters")
            ret_node = node.child_by_field_name("return_type")
            body_node = node.child_by_field_name("body")
            docstring: Optional[str] = None
            if body_node and body_node.named_children:
                first_stmt = body_node.named_children[0]
                if first_stmt.type == "expression_statement" and first_stmt.named_children:
                    expr = first_stmt.named_children[0]
                    if expr.type == "string":
                        docstring = _node_text(source_bytes, expr).strip("\"' \n")

            qualified = f"{class_ctx}.{fn_name}" if class_ctx else fn_name
            symbols.append(
                ParsedSymbol(
                    name=fn_name,
                    qualified_name=qualified,
                    symbol_type="method" if class_ctx else "function",
                    start_line=node.start_point[0] + 1,
                    end_line=node.end_point[0] + 1,
                    parent_symbol=class_ctx,
                    parameters=_extract_params_from_node(source_bytes, params_node),
                    return_type=_node_text(source_bytes, ret_node).lstrip("-> ").strip() if ret_node else None,
                    calls=_extract_calls_from_node(source_bytes, node, "python"),
                    docstring=docstring,
                    source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                )
            )
            return

        for child in node.children:
            walk(child, class_ctx=class_ctx)

    walk(root)
    return list(dict.fromkeys(imports)), symbols


def _extract_js_ts(source_bytes: bytes, root: Any, language: str) -> tuple[List[str], List[ParsedSymbol]]:
    imports: List[str] = []
    symbols: List[ParsedSymbol] = []

    def walk(node: Any, class_ctx: Optional[str] = None) -> None:
        if node.type == "import_statement":
            src = node.child_by_field_name("source")
            if src:
                imports.append(_node_text(source_bytes, src).strip("\"'"))
            else:
                imports.append(_node_text(source_bytes, node).strip())
            return

        if node.type in {"class_declaration", "class"}:
            name_node = node.child_by_field_name("name")
            cls_name = _node_text(source_bytes, name_node) if name_node else "AnonymousClass"
            symbols.append(
                ParsedSymbol(
                    name=cls_name,
                    qualified_name=cls_name,
                    symbol_type="class",
                    start_line=node.start_point[0] + 1,
                    end_line=node.end_point[0] + 1,
                    source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                )
            )
            body = node.child_by_field_name("body")
            if body:
                for child in body.children:
                    walk(child, class_ctx=cls_name)
            return

        if node.type in {"function_declaration", "generator_function_declaration", "method_definition"}:
            name_node = node.child_by_field_name("name")
            fn_name = _node_text(source_bytes, name_node) if name_node else "anonymous"
            params_node = node.child_by_field_name("parameters")
            ret_node = node.child_by_field_name("return_type")
            qualified = f"{class_ctx}.{fn_name}" if class_ctx else fn_name
            sym_type = "method" if node.type == "method_definition" or class_ctx else "function"
            if sym_type == "function" and fn_name and fn_name[0].isupper() and language in {"javascript", "tsx"}:
                sym_type = "component"
            symbols.append(
                ParsedSymbol(
                    name=fn_name,
                    qualified_name=qualified,
                    symbol_type=sym_type,
                    start_line=node.start_point[0] + 1,
                    end_line=node.end_point[0] + 1,
                    parent_symbol=class_ctx,
                    parameters=_extract_params_from_node(source_bytes, params_node),
                    return_type=_node_text(source_bytes, ret_node).lstrip(": ").strip() if ret_node else None,
                    calls=_extract_calls_from_node(source_bytes, node, language),
                    source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                )
            )
            return

        if node.type == "variable_declarator":
            name_node = node.child_by_field_name("name")
            val_node = node.child_by_field_name("value")
            if name_node and val_node and val_node.type in {"arrow_function", "function_expression", "function"}:
                fn_name = _node_text(source_bytes, name_node)
                params_node = val_node.child_by_field_name("parameters") or val_node.child_by_field_name("parameter")
                ret_node = val_node.child_by_field_name("return_type")
                sym_type = "component" if fn_name and fn_name[0].isupper() and language in {"javascript", "tsx"} else "function"
                symbols.append(
                    ParsedSymbol(
                        name=fn_name,
                        qualified_name=fn_name,
                        symbol_type=sym_type,
                        start_line=node.start_point[0] + 1,
                        end_line=node.end_point[0] + 1,
                        parameters=_extract_params_from_node(source_bytes, params_node),
                        return_type=_node_text(source_bytes, ret_node).lstrip(": ").strip() if ret_node else None,
                        calls=_extract_calls_from_node(source_bytes, val_node, language),
                        source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                    )
                )
                return

        for child in node.children:
            walk(child, class_ctx=class_ctx)

    walk(root)
    return list(dict.fromkeys(imports)), symbols


def _extract_java(source_bytes: bytes, root: Any) -> tuple[List[str], List[ParsedSymbol]]:
    imports: List[str] = []
    symbols: List[ParsedSymbol] = []

    def walk(node: Any, class_ctx: Optional[str] = None) -> None:
        if node.type == "import_declaration":
            raw = _node_text(source_bytes, node).replace("import", "").replace(";", "").strip()
            imports.append(raw)
            return
        if node.type in {"class_declaration", "interface_declaration"}:
            name_node = node.child_by_field_name("name")
            cls_name = _node_text(source_bytes, name_node) if name_node else "AnonymousClass"
            symbols.append(
                ParsedSymbol(
                    name=cls_name,
                    qualified_name=cls_name,
                    symbol_type="class",
                    start_line=node.start_point[0] + 1,
                    end_line=node.end_point[0] + 1,
                    source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                )
            )
            body = node.child_by_field_name("body")
            if body:
                for child in body.children:
                    walk(child, class_ctx=cls_name)
            return
        if node.type in {"method_declaration", "constructor_declaration"}:
            name_node = node.child_by_field_name("name")
            fn_name = _node_text(source_bytes, name_node) if name_node else "method"
            params_node = node.child_by_field_name("parameters")
            ret_node = node.child_by_field_name("type")
            qualified = f"{class_ctx}.{fn_name}" if class_ctx else fn_name
            symbols.append(
                ParsedSymbol(
                    name=fn_name,
                    qualified_name=qualified,
                    symbol_type="method" if class_ctx else "function",
                    start_line=node.start_point[0] + 1,
                    end_line=node.end_point[0] + 1,
                    parent_symbol=class_ctx,
                    parameters=_extract_params_from_node(source_bytes, params_node),
                    return_type=_node_text(source_bytes, ret_node) if ret_node else None,
                    calls=_extract_calls_from_node(source_bytes, node, "java"),
                    source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                )
            )
            return
        for child in node.children:
            walk(child, class_ctx=class_ctx)

    walk(root)
    return list(dict.fromkeys(imports)), symbols


def _extract_c_cpp(source_bytes: bytes, root: Any, language: str) -> tuple[List[str], List[ParsedSymbol]]:
    imports: List[str] = []
    symbols: List[ParsedSymbol] = []

    def _find_func_name(decl_node: Any) -> str:
        if decl_node is None:
            return "anonymous"
        if decl_node.type in {"identifier", "field_identifier", "qualified_identifier"}:
            return _node_text(source_bytes, decl_node)
        inner = decl_node.child_by_field_name("declarator")
        if inner is not None:
            return _find_func_name(inner)
        for child in decl_node.named_children:
            if child.type in {"identifier", "field_identifier", "qualified_identifier"}:
                return _node_text(source_bytes, child)
        return "anonymous"

    def walk(node: Any, class_ctx: Optional[str] = None) -> None:
        if node.type == "preproc_include":
            path_node = node.child_by_field_name("path")
            if path_node:
                imports.append(_node_text(source_bytes, path_node).strip("<>\"").strip())
            return
        if node.type in {"class_specifier", "struct_specifier"}:
            name_node = node.child_by_field_name("name")
            if name_node:
                cls_name = _node_text(source_bytes, name_node)
                symbols.append(
                    ParsedSymbol(
                        name=cls_name,
                        qualified_name=cls_name,
                        symbol_type="class",
                        start_line=node.start_point[0] + 1,
                        end_line=node.end_point[0] + 1,
                        source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                    )
                )
                body = node.child_by_field_name("body")
                if body:
                    for child in body.children:
                        walk(child, class_ctx=cls_name)
                return
        if node.type == "function_definition":
            decl_node = node.child_by_field_name("declarator")
            ret_node = node.child_by_field_name("type")
            fn_name = _find_func_name(decl_node)
            params_node = decl_node.child_by_field_name("parameters") if decl_node else None
            qualified = f"{class_ctx}.{fn_name}" if class_ctx else fn_name
            symbols.append(
                ParsedSymbol(
                    name=fn_name,
                    qualified_name=qualified,
                    symbol_type="method" if class_ctx else "function",
                    start_line=node.start_point[0] + 1,
                    end_line=node.end_point[0] + 1,
                    parent_symbol=class_ctx,
                    parameters=_extract_params_from_node(source_bytes, params_node),
                    return_type=_node_text(source_bytes, ret_node) if ret_node else None,
                    calls=_extract_calls_from_node(source_bytes, node, language),
                    source_code=redact_inline_secrets(_node_text(source_bytes, node)),
                )
            )
            return
        for child in node.children:
            walk(child, class_ctx=class_ctx)

    walk(root)
    return list(dict.fromkeys(imports)), symbols


def _extract_html_css_imports(content: str, language: str) -> List[str]:
    if language == "html":
        return list(
            dict.fromkeys(
                re.findall(r"""(?:src|href)=["']([^"']+)["']""", content, flags=re.IGNORECASE)
            )
        )[:30]
    if language == "css":
        return list(
            dict.fromkeys(
                re.findall(r"""@import\s+(?:url\()?["']([^"']+)["']\)?""", content, flags=re.IGNORECASE)
            )
        )[:20]
    return []


def _detect_api_routes(file_path: str, content: str, language: str) -> List[Dict[str, Any]]:
    routes: List[Dict[str, Any]] = []
    lines = content.splitlines()
    if language == "python":
        py_route_re = re.compile(
            r"""@(?:router|app|bp|blueprint)\.(get|post|put|delete|patch|route)\(\s*["']([^"']+)["']""",
            re.IGNORECASE,
        )
        for idx, line in enumerate(lines, start=1):
            m = py_route_re.search(line)
            if m:
                method = m.group(1).upper()
                path = m.group(2)
                handler = None
                for look_ahead in range(idx, min(idx + 5, len(lines))):
                    fn_m = re.match(r"^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)", lines[look_ahead])
                    if fn_m:
                        handler = fn_m.group(1)
                        break
                routes.append(
                    {
                        "method": "ANY" if method == "ROUTE" else method,
                        "path": path,
                        "handler": handler or "handler",
                        "file_path": file_path,
                        "line": idx,
                    }
                )
    elif language in {"javascript", "typescript", "tsx"}:
        js_route_re = re.compile(
            r"""(?:app|router)\.(get|post|put|delete|patch)\(\s*["'`]([^"'`]+)["'`]""",
            re.IGNORECASE,
        )
        for idx, line in enumerate(lines, start=1):
            m = js_route_re.search(line)
            if m:
                routes.append(
                    {
                        "method": m.group(1).upper(),
                        "path": m.group(2),
                        "handler": "express_handler",
                        "file_path": file_path,
                        "line": idx,
                    }
                )
    elif language == "java":
        java_route_re = re.compile(
            r"""@(GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping|RequestMapping)\(\s*(?:value\s*=\s*)?["']([^"']+)["']"""
        )
        for idx, line in enumerate(lines, start=1):
            m = java_route_re.search(line)
            if m:
                mapping = m.group(1).replace("Mapping", "").upper()
                method = "ANY" if mapping == "REQUEST" else mapping
                routes.append(
                    {
                        "method": method,
                        "path": m.group(2),
                        "handler": "controller_method",
                        "file_path": file_path,
                        "line": idx,
                    }
                )
    return routes


def _default_module_parent(file_path: str) -> str:
    stem_path = Path(file_path).with_suffix("").as_posix()
    dotted = stem_path.replace("/", ".").strip(".")
    return dotted or Path(file_path).name


def _is_logical_boundary(line: str) -> bool:
    s = line.strip()
    if not s:
        return True
    return s in {"}", "};", "),", ");", "]", "end"} or s.startswith(("return ", "elif ", "else:", "except ", "finally:"))


def _split_lines_token_aware(
    lines: List[str],
    base_start_line: int,
    header_tokens: int,
    target_tokens: int,
    max_tokens: int,
    overlap_tokens: int,
    min_tokens: int,
) -> List[tuple[int, int, str]]:
    """
    Split a sequence of source lines into logical token-bounded sections without silently truncating code.
    Returns list of (start_line, end_line, snippet_text).
    """
    if not lines:
        return []

    eff_max = max(60, max_tokens - header_tokens)
    eff_target = max(min(min_tokens, eff_max), min(eff_max, target_tokens - header_tokens))
    eff_overlap = min(overlap_tokens, max(0, eff_target // 3))

    line_tokens = [count_tokens(ln) + 1 for ln in lines]
    total_body_tokens = sum(line_tokens)
    if total_body_tokens <= eff_max:
        text = "\n".join(lines).strip()
        return [(base_start_line, base_start_line + len(lines) - 1, text)] if text else []

    sections: List[tuple[int, int, str]] = []
    idx = 0
    n = len(lines)

    while idx < n:
        # Handle single extra-long line exceeding eff_max without dropping any text
        if line_tokens[idx] > eff_max:
            for part in split_text_to_token_budget(lines[idx], eff_max):
                cleaned = part.strip()
                if cleaned:
                    sections.append((base_start_line + idx, base_start_line + idx, cleaned))
            idx += 1
            continue

        acc = 0
        end = idx
        best_boundary: Optional[int] = None

        while end < n:
            next_cost = line_tokens[end]
            if end > idx and acc + next_cost > eff_max:
                break
            if end == idx and next_cost > eff_max:
                break
            acc += next_cost
            end += 1
            if acc >= max(min_tokens, eff_target - 50) and end < n and _is_logical_boundary(lines[end - 1]):
                best_boundary = end
            if acc >= eff_target and best_boundary is not None:
                end = best_boundary
                break
            if acc >= eff_target and end < n and _is_logical_boundary(lines[end]):
                break

        if end <= idx:
            end = idx + 1

        chunk_text = "\n".join(lines[idx:end]).strip()
        if chunk_text:
            sections.append((base_start_line + idx, base_start_line + end - 1, chunk_text))

        if end >= n:
            break

        # Rewind backwards by overlap_tokens, ensuring strictly positive forward progress
        overlap_acc = 0
        next_idx = end
        while next_idx > idx + 1 and overlap_acc < eff_overlap:
            candidate_cost = line_tokens[next_idx - 1]
            if overlap_acc + candidate_cost > eff_overlap and overlap_acc > 0:
                break
            overlap_acc += candidate_cost
            next_idx -= 1
        idx = next_idx if next_idx > idx else end

    return sections


def _classify_source_type(file_path: str, language: str) -> str:
    lower = file_path.lower()
    if language == "markdown" or lower.endswith((".md", ".mdx", ".rst")) or lower.startswith("docs/"):
        return "documentation"
    if (
        language in {"json", "yaml", "toml", "env", "dockerfile"}
        or Path(lower).name in {"package.json", "requirements.txt", "pyproject.toml", "tsconfig.json", "vite.config.ts", "vite.config.js"}
    ):
        return "config"
    if language in {"text"} and Path(lower).name in {"readme", "license", "changelog"}:
        return "documentation"
    return "code"


_MD_HEADING_RE = re.compile(r"^(#{1,4})\s+(.+?)\s*$")
_MD_IMG_RE = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)(?:\s+[\"'][^\"']*[\"'])?\)")
_HTML_IMG_RE = re.compile(r"""<img\b[^>]*src=["']([^"']+)["'][^>]*>""", re.IGNORECASE)
_HTML_ALT_RE = re.compile(r"""alt=["']([^"']*)["']""", re.IGNORECASE)


def extract_markdown_image_contexts(markdown_rel_path: str, content: str) -> Dict[str, str]:
    """
    Extract normalized `{resolved_image_rel_path: description_text}` pairs from a Markdown document
    so repository diagrams referenced in documentation can be indexed as `text_image`.
    """
    contexts: Dict[str, str] = {}
    lines = content.splitlines()
    parent_dir = posixpath.dirname(markdown_rel_path.replace("\\", "/"))
    active_heading = Path(markdown_rel_path).name

    for idx, line in enumerate(lines):
        hm = _MD_HEADING_RE.match(line)
        if hm:
            active_heading = hm.group(2).strip()
            continue

        matches: List[tuple[str, str]] = []
        for m in _MD_IMG_RE.finditer(line):
            matches.append((m.group(1).strip(), m.group(2).strip()))
        for hm_img in _HTML_IMG_RE.finditer(line):
            alt_m = _HTML_ALT_RE.search(hm_img.group(0))
            matches.append((alt_m.group(1).strip() if alt_m else "", hm_img.group(1).strip()))

        for alt_text, target in matches:
            clean_target = target.split("#", 1)[0].split("?", 1)[0].strip()
            if not clean_target or clean_target.startswith(("http://", "https://", "data:")):
                continue
            joined = posixpath.normpath(
                posixpath.join(parent_dir, clean_target) if not clean_target.startswith("/") else clean_target.lstrip("/")
            )
            if joined.startswith(".."):
                continue
            lo = max(0, idx - 2)
            hi = min(len(lines), idx + 3)
            neighbor_text = " ".join(ln.strip() for ln in lines[lo:hi] if ln.strip() and not ln.strip().startswith("#"))
            desc_parts = [p for p in [f"Document: {markdown_rel_path}", f"Section: {active_heading}", alt_text, neighbor_text] if p]
            combined = redact_inline_secrets(" | ".join(desc_parts))[:900]
            if joined not in contexts or len(combined) > len(contexts[joined]):
                contexts[joined] = combined
    return contexts


def _extract_markdown_sections(file_path: str, lines: List[str]) -> List[tuple[str, str, int, int, List[str]]]:
    """
    Split a Markdown document along heading boundaries outside fenced code blocks.
    Returns `(heading_title, parent_heading, start_line, end_line, section_lines)`.
    """
    sections: List[tuple[str, str, int, int, List[str]]] = []
    heading_stack: List[tuple[int, str]] = []
    current_title = Path(file_path).name
    current_parent = _default_module_parent(file_path)
    buf: List[str] = []
    buf_start = 1
    in_fence = False

    for line_num, ln in enumerate(lines, start=1):
        stripped = ln.strip()
        if stripped.startswith(("```", "~~~")):
            in_fence = not in_fence

        hm = _MD_HEADING_RE.match(ln) if not in_fence else None
        if hm:
            if any(x.strip() for x in buf):
                sections.append((current_title, current_parent, buf_start, line_num - 1, list(buf)))
            level = len(hm.group(1))
            title = hm.group(2).strip()
            while heading_stack and heading_stack[-1][0] >= level:
                heading_stack.pop()
            parent = heading_stack[-1][1] if heading_stack else Path(file_path).name
            heading_stack.append((level, title))
            current_title = title
            current_parent = parent
            buf = [ln]
            buf_start = line_num
        else:
            if not buf:
                buf_start = line_num
            buf.append(ln)

    if any(x.strip() for x in buf):
        sections.append((current_title, current_parent, buf_start, len(lines), list(buf)))
    return sections


def _build_chunks_for_file(
    repo_id: str,
    file_path: str,
    language: str,
    content: str,
    imports: List[str],
    symbols: List[ParsedSymbol],
    file_hash: str,
) -> List[Dict[str, Any]]:
    settings = get_settings()
    target_tok = settings.CHUNK_TARGET_TOKENS
    max_tok = settings.CHUNK_MAX_TOKENS
    overlap_tok = settings.CHUNK_OVERLAP_TOKENS
    min_tok = settings.CHUNK_MIN_TOKENS

    chunks: List[Dict[str, Any]] = []
    lines = content.splitlines()
    imports_header = ", ".join(imports[:10])
    module_parent = _default_module_parent(file_path)
    source_type = _classify_source_type(file_path, language)

    def _add_chunk(
        symbol_name: str,
        parent_symbol: str,
        symbol_type: str,
        start_line: int,
        end_line: int,
        snippet_text: str,
        idx_suffix: str,
    ) -> None:
        cleaned = redact_inline_secrets(snippet_text).strip()
        if not cleaned:
            return
        header = (
            f"File: {file_path} | Language: {language} | "
            f"Parent: {parent_symbol} | Symbol: {symbol_name} ({symbol_type}) | "
            f"Lines: {start_line}-{end_line}"
        )
        if imports_header:
            header += f" | Imports: {imports_header}"
        doc_text = f"{header}\n{cleaned}"
        tok_count = count_tokens(doc_text)
        chunk_id = f"{repo_id}:{file_path}:{start_line}-{end_line}:{idx_suffix}"
        chunks.append(
            {
                "chunk_id": chunk_id,
                "repository_id": repo_id,
                "file_path": file_path,
                "file_hash": file_hash,
                "source_type": source_type,
                "modality": "text",
                "language": language,
                "symbol_name": symbol_name,
                "parent_symbol": parent_symbol,
                "symbol_type": symbol_type,
                "start_line": start_line,
                "end_line": end_line,
                "imports": imports[:20],
                "source_code": cleaned,
                "document": doc_text,
                "token_count": tok_count,
                "content_hash": compute_content_hash(doc_text)[:32],
            }
        )

    if symbols:
        # Include module-level header / imports / constants prior to first symbol
        head_end = min(len(lines), max(0, symbols[0].start_line - 1))
        if head_end > 0:
            header_prefix = (
                f"File: {file_path} | Language: {language} | Parent: {module_parent} | "
                f"Symbol: {Path(file_path).name} (header) (module_header) | Lines: 1-{head_end}"
            )
            header_toks = count_tokens(header_prefix)
            for p_idx, (s_l, e_l, txt) in enumerate(
                _split_lines_token_aware(
                    lines[:head_end],
                    base_start_line=1,
                    header_tokens=header_toks,
                    target_tokens=target_tok,
                    max_tokens=max_tok,
                    overlap_tokens=overlap_tok,
                    min_tokens=min_tok,
                )
            ):
                _add_chunk(
                    f"{Path(file_path).name} (header)",
                    module_parent,
                    "module_header",
                    s_l,
                    e_l,
                    txt,
                    f"header_{p_idx}",
                )

        for i, sym in enumerate(symbols):
            parent_name = sym.parent_symbol or module_parent
            header_prefix = (
                f"File: {file_path} | Language: {language} | Parent: {parent_name} | "
                f"Symbol: {sym.qualified_name} ({sym.symbol_type}) | Lines: {sym.start_line}-{sym.end_line}"
            )
            header_toks = count_tokens(header_prefix) + (count_tokens(imports_header) if imports_header else 0)
            sym_lines = sym.source_code.splitlines()
            if not sym_lines:
                continue
            sections = _split_lines_token_aware(
                sym_lines,
                base_start_line=sym.start_line,
                header_tokens=header_toks,
                target_tokens=target_tok,
                max_tokens=max_tok,
                overlap_tokens=overlap_tok,
                min_tokens=min_tok,
            )
            if len(sections) == 1:
                s_l, e_l, txt = sections[0]
                _add_chunk(sym.qualified_name, parent_name, sym.symbol_type, s_l, e_l, txt, str(i))
            else:
                total_sec = len(sections)
                for p_idx, (s_l, e_l, txt) in enumerate(sections):
                    _add_chunk(
                        f"{sym.qualified_name} [part {p_idx + 1}/{total_sec}]",
                        parent_name,
                        sym.symbol_type,
                        s_l,
                        e_l,
                        txt,
                        f"{i}_p{p_idx}",
                    )
    elif language == "markdown" and lines:
        md_sections = _extract_markdown_sections(file_path, lines)
        for sec_idx, (title, parent_hdr, sec_start, _sec_end, sec_lines) in enumerate(md_sections):
            header_prefix = (
                f"File: {file_path} | Language: markdown | Parent: {parent_hdr} | "
                f"Symbol: {title} (documentation) | Lines: {sec_start}-{sec_start + len(sec_lines) - 1}"
            )
            header_toks = count_tokens(header_prefix)
            sub_secs = _split_lines_token_aware(
                sec_lines,
                base_start_line=sec_start,
                header_tokens=header_toks,
                target_tokens=target_tok,
                max_tokens=max_tok,
                overlap_tokens=overlap_tok,
                min_tokens=min_tok,
            )
            for p_idx, (s_l, e_l, txt) in enumerate(sub_secs):
                lbl = title if len(sub_secs) == 1 else f"{title} [part {p_idx + 1}/{len(sub_secs)}]"
                _add_chunk(lbl, parent_hdr, "documentation", s_l, e_l, txt, f"md{sec_idx}_p{p_idx}")
    else:
        if not lines:
            return chunks
        header_prefix = (
            f"File: {file_path} | Language: {language} | Parent: {module_parent} | "
            f"Symbol: {Path(file_path).name} (module_chunk) | Lines: 1-{len(lines)}"
        )
        header_toks = count_tokens(header_prefix)
        for p_idx, (s_l, e_l, txt) in enumerate(
            _split_lines_token_aware(
                lines,
                base_start_line=1,
                header_tokens=header_toks,
                target_tokens=target_tok,
                max_tokens=max_tok,
                overlap_tokens=overlap_tok,
                min_tokens=min_tok,
            )
        ):
            _add_chunk(
                Path(file_path).name,
                module_parent,
                "module_chunk",
                s_l,
                e_l,
                txt,
                f"m{p_idx}",
            )

    return chunks


def parse_source_file(repo_id: str, rel_path: str, content: str) -> ParsedFileResult:
    language = detect_language(rel_path)
    lines = content.splitlines()
    line_count = len(lines)
    file_hash = compute_content_hash(content)[:32]
    imports: List[str] = []
    symbols: List[ParsedSymbol] = []

    parser = _ts_registry.get_parser(language)
    if parser is not None and content.strip():
        source_bytes = content.encode("utf-8", errors="replace")
        try:
            tree = parser.parse(source_bytes)
            root = tree.root_node
            if language == "python":
                imports, symbols = _extract_python(source_bytes, root)
            elif language in {"javascript", "typescript", "tsx"}:
                imports, symbols = _extract_js_ts(source_bytes, root, language)
            elif language == "java":
                imports, symbols = _extract_java(source_bytes, root)
            elif language in {"c", "cpp"}:
                imports, symbols = _extract_c_cpp(source_bytes, root, language)
            elif language in {"html", "css"}:
                imports = _extract_html_css_imports(content, language)
        except Exception as exc:
            logger.debug(f"Tree-sitter parse fallback for {rel_path}: {exc}")

    api_routes = _detect_api_routes(rel_path, content, language)
    chunks = _build_chunks_for_file(repo_id, rel_path, language, content, imports, symbols, file_hash)

    return ParsedFileResult(
        file_path=rel_path,
        language=language,
        line_count=line_count,
        imports=imports,
        symbols=symbols,
        api_routes=api_routes,
        chunks=chunks,
    )
