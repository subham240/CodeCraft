from __future__ import annotations

import ipaddress
import re
import socket
from dataclasses import dataclass
from urllib.parse import urlparse


GITHUB_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_.-]{1,100}$")


@dataclass(frozen=True)
class ParsedGitHubRepo:
    owner: str
    repo: str
    normalized_url: str
    api_url: str
    full_name: str


_NAT64_NET = ipaddress.IPv6Network("64:ff9b::/96")


def _unwrap_ip(ip_obj: ipaddress.IPv4Address | ipaddress.IPv6Address) -> ipaddress.IPv4Address | ipaddress.IPv6Address:
    if isinstance(ip_obj, ipaddress.IPv6Address):
        if ip_obj.ipv4_mapped is not None:
            return ip_obj.ipv4_mapped
        if ip_obj in _NAT64_NET:
            return ipaddress.IPv4Address(int(ip_obj) & 0xFFFFFFFF)
    return ip_obj


def _assert_public_host(hostname: str) -> None:
    """Prevent SSRF by resolving host DNS and rejecting non-public IP addresses."""
    try:
        addr_info = socket.getaddrinfo(hostname, 443, proto=socket.IPPROTO_TCP)
    except socket.gaierror:
        # If offline or DNS temporarily unreachable, still reject raw IPs/internal names;
        # downstream GitHub check will fail cleanly with an accessibility error.
        return

    for info in addr_info:
        ip_str = info[4][0]
        ip_obj = _unwrap_ip(ipaddress.ip_address(ip_str))
        if (
            ip_obj.is_private
            or ip_obj.is_loopback
            or ip_obj.is_link_local
            or ip_obj.is_multicast
            or ip_obj.is_reserved
            or ip_obj.is_unspecified
        ):
            raise ValueError("Target host resolves to a restricted network address.")


def validate_github_url(raw_url: str) -> ParsedGitHubRepo:
    if not raw_url or not isinstance(raw_url, str):
        raise ValueError("GitHub repository URL is required.")

    candidate = raw_url.strip()
    if any(ch in candidate for ch in ["\n", "\r", "\x00", " ", "`", ";", "&", "|", "$"]):
        raise ValueError("Repository URL contains disallowed characters.")

    parsed = urlparse(candidate)
    if parsed.scheme != "https":
        raise ValueError("Only HTTPS GitHub repository URLs are allowed (e.g. https://github.com/owner/repo).")

    if parsed.username or parsed.password or parsed.port is not None:
        raise ValueError("Credentials and custom ports are not allowed in repository URLs.")

    hostname = (parsed.hostname or "").lower()
    if hostname not in {"github.com", "www.github.com"}:
        raise ValueError("Only public github.com repository URLs are supported.")

    if parsed.query or parsed.fragment:
        raise ValueError("Query parameters and URL fragments are not allowed in repository URLs.")

    path_parts = [p for p in parsed.path.strip("/").split("/") if p]
    if len(path_parts) < 2:
        raise ValueError("Invalid GitHub repository URL. Expected format: https://github.com/owner/repo")

    owner = path_parts[0]
    repo = path_parts[1]
    if repo.endswith(".git"):
        repo = repo[:-4]

    if owner in {".", ".."} or repo in {".", ".."}:
        raise ValueError("Invalid owner or repository name.")

    if not GITHUB_SEGMENT_RE.match(owner) or not GITHUB_SEGMENT_RE.match(repo):
        raise ValueError("Invalid GitHub owner or repository name format.")

    if len(path_parts) > 2:
        # Allow links pasted like https://github.com/owner/repo/tree/main ONLY if strictly /tree/ or /blob/?
        # Safer to require clean repo root URL so users don't paste arbitrary subpaths.
        raise ValueError("Please enter the root repository URL (https://github.com/owner/repo).")

    _assert_public_host("github.com")

    normalized_url = f"https://github.com/{owner}/{repo}"
    api_url = f"https://api.github.com/repos/{owner}/{repo}"
    return ParsedGitHubRepo(
        owner=owner,
        repo=repo,
        normalized_url=normalized_url,
        api_url=api_url,
        full_name=f"{owner}/{repo}",
    )
