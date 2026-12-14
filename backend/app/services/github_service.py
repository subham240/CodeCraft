from __future__ import annotations

import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import httpx

from app.core.config import get_settings
from app.core.logging import logger
from app.utils.git_helpers import safe_git_clone
from app.utils.path_security import safe_rmtree
from app.utils.url_validator import ParsedGitHubRepo, validate_github_url


@dataclass
class GitHubRepoMetadata:
    parsed: ParsedGitHubRepo
    description: Optional[str]
    default_branch: str
    size_kb: int
    is_private: bool
    language: Optional[str]


async def fetch_github_metadata(raw_url: str, max_repo_size_mb: int = 100) -> GitHubRepoMetadata:
    parsed = validate_github_url(raw_url)
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "CodeCraft-Repository-Intelligence/1.0",
    }

    async with httpx.AsyncClient(timeout=15.0, follow_redirects=False) as client:
        try:
            resp = await client.get(parsed.api_url, headers=headers)
        except httpx.TimeoutException as exc:
            raise ValueError("Timed out contacting GitHub to verify repository accessibility.") from exc
        except httpx.RequestError as exc:
            raise ValueError(f"Network error contacting GitHub: {exc}") from exc

    if resp.status_code == 404:
        raise ValueError(f"Repository '{parsed.full_name}' was not found or is private.")
    if resp.status_code == 403:
        if shutil.which("git") is None:
            raise ValueError("GitHub REST API rate limit reached; unable to verify repository right now.")
        # GitHub REST API unauthenticated rate limit fallback via git ls-remote
        logger.warning("GitHub REST API rate-limited; falling back to git ls-remote accessibility check.")
        git_env = os.environ.copy()
        git_env["GIT_TERMINAL_PROMPT"] = "0"
        git_env["GIT_ALLOW_PROTOCOL"] = "https"
        ls_res = subprocess.run(
            ["git", "ls-remote", "--exit-code", parsed.normalized_url],
            capture_output=True,
            text=True,
            timeout=20,
            env=git_env,
            check=False,
        )
        if ls_res.returncode != 0:
            raise ValueError(f"Repository '{parsed.full_name}' is not accessible publicly.")
        return GitHubRepoMetadata(
            parsed=parsed,
            description=None,
            default_branch="main",
            size_kb=0,
            is_private=False,
            language=None,
        )
    if resp.status_code >= 400:
        raise ValueError(f"Unable to verify GitHub repository (HTTP {resp.status_code}).")

    data = resp.json()
    if data.get("private"):
        raise ValueError("Private repositories are not supported in this version.")

    size_kb = int(data.get("size") or 0)
    if size_kb > max_repo_size_mb * 1024:
        raise ValueError(
            f"Repository size ({size_kb / 1024:.1f} MB) exceeds the configured limit of {max_repo_size_mb} MB."
        )

    return GitHubRepoMetadata(
        parsed=parsed,
        description=data.get("description"),
        default_branch=data.get("default_branch") or "main",
        size_kb=size_kb,
        is_private=bool(data.get("private")),
        language=data.get("language"),
    )


def clone_repository_to_workspace(repo_id: str, github_url: str) -> tuple[Path, str, str]:
    settings = get_settings()
    parsed = validate_github_url(github_url)
    dest = Path(settings.REPOS_STORAGE_DIR) / repo_id
    branch, commit_sha = safe_git_clone(
        parsed.normalized_url,
        dest,
        timeout_seconds=settings.GIT_CLONE_TIMEOUT_SECONDS,
    )
    return dest, branch, commit_sha


def delete_repository_files(local_path: Optional[str], repo_id: str) -> None:
    settings = get_settings()
    if local_path:
        safe_rmtree(Path(local_path))
    fallback = Path(settings.REPOS_STORAGE_DIR) / repo_id
    if fallback.exists():
        safe_rmtree(fallback)
