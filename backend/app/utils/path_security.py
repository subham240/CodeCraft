from __future__ import annotations

import os
import shutil
import stat
from pathlib import Path


def safe_join_repo_path(repo_root: str | Path, relative_path: str) -> Path:
    """Resolve a relative repository path safely inside repo_root, blocking path traversal and symlinks."""
    if not relative_path or "\x00" in relative_path:
        raise ValueError("Invalid file path.")

    cleaned = relative_path.replace("\\", "/").lstrip("/")
    if cleaned.startswith("~") or ":" in cleaned.split("/")[0]:
        raise ValueError("Absolute or drive-qualified paths are not permitted.")

    root = Path(repo_root).resolve()
    target = (root / cleaned).resolve()

    try:
        target.relative_to(root)
    except ValueError:
        raise ValueError("Path traversal outside repository directory is forbidden.")

    # Also ensure no path component inside root is a symlink escaping root
    cur = root
    for part in Path(cleaned).parts:
        cur = cur / part
        if cur.is_symlink():
            resolved_link = cur.resolve()
            try:
                resolved_link.relative_to(root)
            except ValueError:
                raise ValueError("Symlink pointing outside repository is forbidden.")

    return target


def _handle_remove_readonly(func, path, _exc_info) -> None:
    try:
        os.chmod(path, stat.S_IWRITE)
        func(path)
    except Exception:
        pass


def safe_rmtree(target: str | Path) -> None:
    """Remove a directory tree reliably on Windows (handles read-only .git pack files)."""
    path = Path(target)
    if not path.exists():
        return
    shutil.rmtree(path, onerror=_handle_remove_readonly)
