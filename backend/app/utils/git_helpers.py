from __future__ import annotations

import io
import os
import shutil
import stat
import subprocess
import zipfile
from pathlib import Path

import httpx

from app.utils.path_security import safe_rmtree


def _download_github_zip_archive(repo_url: str, destination: Path, timeout_seconds: int = 120) -> tuple[str, str]:
    """
    Serverless fallback when the `git` binary is unavailable: fetch the public repository's HEAD
    ZIP archive directly from codeload.github.com and extract safely with traversal & symlink checks.
    """
    parts = repo_url.rstrip("/").split("/")
    owner, repo = parts[-2], parts[-1]
    zip_url = f"https://codeload.github.com/{owner}/{repo}/zip/HEAD"

    with httpx.Client(timeout=float(timeout_seconds), follow_redirects=True) as client:
        resp = client.get(zip_url, headers={"User-Agent": "CodeCraft-Repository-Intelligence/1.0"})
    if resp.status_code >= 400:
        raise RuntimeError(f"Failed to download repository archive (HTTP {resp.status_code}).")

    destination.mkdir(parents=True, exist_ok=True)
    dest_root = destination.resolve()
    extracted_root = ""

    with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            # Reject symlinks inside zip archives (Unix external_attr upper 4 bits == 0o120000)
            if stat.S_ISLNK(info.external_attr >> 16):
                continue
            rel_parts = [p for p in Path(info.filename).parts if p not in ("", ".")]
            if len(rel_parts) <= 1:
                continue
            if not extracted_root:
                extracted_root = rel_parts[0]
            rel_sub = Path(*rel_parts[1:])
            if ".." in rel_sub.parts or rel_sub.is_absolute():
                continue
            target_path = (dest_root / rel_sub).resolve()
            if not target_path.is_relative_to(dest_root):
                continue
            target_path.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(info, "r") as src, open(target_path, "wb") as out:
                shutil.copyfileobj(src, out)

    branch = "main"
    prefix = f"{repo}-"
    if extracted_root.startswith(prefix) and len(extracted_root) > len(prefix):
        branch = extracted_root[len(prefix) :]
    return branch, ""


def safe_git_clone(repo_url: str, destination: Path, timeout_seconds: int = 120) -> tuple[str, str]:
    """
    Safely shallow-clone a public HTTPS GitHub repository with hooks/symlinks/submodules disabled.
    Falls back cleanly to verified GitHub ZIP download when running without a local `git` binary.
    Returns `(default_branch, commit_sha)`.
    """
    if destination.exists():
        safe_rmtree(destination)
    destination.parent.mkdir(parents=True, exist_ok=True)

    if shutil.which("git") is None:
        return _download_github_zip_archive(repo_url, destination, timeout_seconds=timeout_seconds)

    env = os.environ.copy()
    env["GIT_TERMINAL_PROMPT"] = "0"
    env["GIT_ALLOW_PROTOCOL"] = "https"

    cmd = [
        "git",
        "clone",
        "--depth",
        "1",
        "--single-branch",
        "-c",
        "core.symlinks=false",
        "-c",
        "core.longpaths=true",
        "-c",
        f"core.hooksPath={os.devnull}",
        "-c",
        "protocol.file.allow=never",
        "-c",
        "submodule.recurse=false",
        repo_url,
        str(destination),
    ]

    result = subprocess.run(
        cmd,
        capture_output=True,
        text=True,
        timeout=timeout_seconds,
        env=env,
        check=False,
    )
    if result.returncode != 0:
        err = (result.stderr or result.stdout or "Git clone failed.").strip()
        raise RuntimeError(f"Failed to clone repository: {err[:300]}")

    branch_res = subprocess.run(
        ["git", "-C", str(destination), "rev-parse", "--abbrev-ref", "HEAD"],
        capture_output=True,
        text=True,
        timeout=15,
        env=env,
        check=False,
    )
    branch = branch_res.stdout.strip() if branch_res.returncode == 0 and branch_res.stdout.strip() else "main"

    sha_res = subprocess.run(
        ["git", "-C", str(destination), "rev-parse", "HEAD"],
        capture_output=True,
        text=True,
        timeout=15,
        env=env,
        check=False,
    )
    commit_sha = sha_res.stdout.strip() if sha_res.returncode == 0 and sha_res.stdout.strip() else ""

    # Strip .git folder immediately after cloning so no git hooks or pack blobs remain
    git_dir = destination / ".git"
    if git_dir.exists():
        safe_rmtree(git_dir)

    return branch, commit_sha
