from __future__ import annotations

import hashlib
import re
from typing import List

from tokenizers.pre_tokenizers import ByteLevel

# Split source code cleanly along subword, camelCase, snake_case, numeric, and symbol boundaries.
_BYTE_LEVEL = ByteLevel(add_prefix_space=False, use_regex=True)
_SUBWORD_RE = re.compile(r"[A-Z]?[a-z]+|[A-Z]+(?=[A-Z][a-z]|\d|\b)|[0-9]{1,3}|[^\w\s]|_+")


def tokenize_code(text: str) -> List[str]:
    """Deterministically tokenize source code into BPE-aligned subword tokens offline."""
    if not text:
        return []
    tokens: List[str] = []
    for piece, _span in _BYTE_LEVEL.pre_tokenize_str(text):
        stripped = piece.lstrip("Ġ")
        if not stripped:
            tokens.append(piece)
            continue
        subs = _SUBWORD_RE.findall(stripped)
        tokens.extend(subs if subs else [stripped])
    return tokens


def count_tokens(text: str) -> int:
    """Return estimated BPE token count for a code or query string."""
    if not text:
        return 0
    return max(1, len(tokenize_code(text)))


def split_text_to_token_budget(text: str, max_tokens: int) -> List[str]:
    """Split an oversized single line cleanly along character windows matching max_tokens without losing characters."""
    if count_tokens(text) <= max_tokens:
        return [text]
    if max_tokens <= 0:
        return [text]

    parts: List[str] = []
    idx = 0
    n = len(text)
    # Approximate conservative char stride then refine against actual count_tokens
    while idx < n:
        end = min(n, idx + max(40, max_tokens * 3))
        candidate = text[idx:end]
        while end > idx + 1 and count_tokens(candidate) > max_tokens:
            step_back = max(1, (end - idx) // 5)
            end = max(idx + 1, end - step_back)
            candidate = text[idx:end]
        parts.append(candidate)
        idx = end
    return parts


def compute_content_hash(text: str) -> str:
    """Stable SHA-256 content hash for chunk checkpointing and incremental re-indexing."""
    return hashlib.sha256(text.encode("utf-8", errors="replace")).hexdigest()


def truncate_text_to_token_budget(
    text: str,
    max_tokens: int,
    suffix: str = "\n... [trimmed to fit token budget]",
) -> str:
    """Trim text cleanly to fit inside max_tokens without losing leading context."""
    if not text or max_tokens <= 0:
        return ""
    if count_tokens(text) <= max_tokens:
        return text
    suffix_tokens = count_tokens(suffix) if suffix else 0
    keep_budget = max(16, max_tokens - suffix_tokens)
    parts = split_text_to_token_budget(text, keep_budget)
    head = parts[0] if parts else text[: max_tokens * 3]
    return f"{head.rstrip()}{suffix}" if suffix else head
