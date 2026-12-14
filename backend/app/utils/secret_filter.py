from __future__ import annotations

import re
from pathlib import Path

EXCLUDED_DIRS = {
    ".git",
    ".hg",
    ".svn",
    "node_modules",
    "venv",
    ".venv",
    "env",
    ".env",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    "dist",
    "build",
    "out",
    ".next",
    ".nuxt",
    ".vite",
    ".cache",
    "coverage",
    "htmlcov",
    "target",
    "bin",
    "obj",
    "vendor",
    ".idea",
    ".vscode",
}

SENSITIVE_FILENAMES = {
    ".env",
    ".env.local",
    ".env.production",
    ".env.development",
    ".env.staging",
    ".env.test",
    ".npmrc",
    ".pypirc",
    ".netrc",
    "id_rsa",
    "id_dsa",
    "id_ecdsa",
    "id_ed25519",
    "credentials.json",
    "secrets.json",
    "service-account.json",
    "serviceAccountKey.json",
}

SENSITIVE_EXTENSIONS = {
    ".pem",
    ".key",
    ".p12",
    ".pfx",
    ".jks",
    ".keystore",
    ".kdbx",
    ".crt",
    ".cer",
    ".der",
}

BINARY_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".bmp",
    ".webp",
    ".ico",
    ".svgz",
    ".pdf",
    ".zip",
    ".tar",
    ".gz",
    ".bz2",
    ".7z",
    ".rar",
    ".exe",
    ".dll",
    ".so",
    ".dylib",
    ".class",
    ".jar",
    ".war",
    ".pyc",
    ".pyo",
    ".pyd",
    ".wasm",
    ".ttf",
    ".otf",
    ".woff",
    ".woff2",
    ".eot",
    ".mp3",
    ".mp4",
    ".wav",
    ".avi",
    ".mov",
    ".sqlite",
    ".db",
    ".lock",
    ".lockb",
    ".pt",
    ".pth",
    ".joblib",
    ".pkl",
    ".pickle",
    ".onnx",
    ".safetensors",
    ".h5",
    ".hdf5",
    ".npy",
    ".npz",
    ".parquet",
    ".feather",
    ".bin",
    ".map",
    ".tsbuildinfo",
}

SUPPORTED_IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg"}

LOCKFILE_NAMES = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "uv.lock",
    "pipfile.lock",
    "cargo.lock",
    "gemfile.lock",
    "composer.lock",
}

DATA_DUMP_EXTENSIONS = {".csv", ".tsv", ".jsonl", ".ndjson", ".log"}
SEMI_STRUCTURED_DATA_EXTENSIONS = {".json", ".xml", ".sql"}

ALLOWED_SAFE_ENV_FILES = {".env.example", ".env.sample", ".env.template"}

SECRET_INLINE_PATTERNS = [
    (re.compile(r"nvapi-[A-Za-z0-9\-_]{16,}"), "[REDACTED_NVIDIA_KEY]"),
    (re.compile(r"gh[pousr]_[A-Za-z0-9]{20,}"), "[REDACTED_GITHUB_TOKEN]"),
    (re.compile(r"sk-[A-Za-z0-9\-_]{20,}"), "[REDACTED_API_KEY]"),
    (re.compile(r"AKIA[0-9A-Z]{16}"), "[REDACTED_AWS_KEY]"),
    (re.compile(r"-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+-----"), "[REDACTED_PRIVATE_KEY]"),
]


def is_excluded_dir(name: str) -> bool:
    return name.lower() in EXCLUDED_DIRS or name.startswith(".venv")


def is_sensitive_or_binary_file(path: Path) -> bool:
    name_lower = path.name.lower()
    if name_lower in ALLOWED_SAFE_ENV_FILES:
        return False

    if name_lower in SENSITIVE_FILENAMES or name_lower.startswith(".env."):
        return True

    suffix = path.suffix.lower()
    if suffix in SENSITIVE_EXTENSIONS or suffix in BINARY_EXTENSIONS:
        return True

    if name_lower.endswith(".min.js") or name_lower.endswith(".min.css") or name_lower.endswith(".bundle.js"):
        return True

    return False


def is_lock_or_bulk_data_file(path: Path, size_bytes: int) -> bool:
    """Skip lockfiles and large raw datasets/telemetry dumps so vector indexing stays fast and clean."""
    name_lower = path.name.lower()
    if name_lower in LOCKFILE_NAMES:
        return True
    suffix = path.suffix.lower()
    if suffix in DATA_DUMP_EXTENSIONS and size_bytes > 16 * 1024:
        return True
    if suffix in SEMI_STRUCTURED_DATA_EXTENSIONS and size_bytes > 32 * 1024:
        return True
    return False


def is_supported_image_file(path: Path) -> bool:
    """Return True if path has a supported multimodal image extension (.png, .jpg, .jpeg)."""
    return path.suffix.lower() in SUPPORTED_IMAGE_EXTENSIONS


def is_likely_binary_bytes(sample: bytes) -> bool:
    if not sample:
        return False
    if b"\x00" in sample:
        return True
    text_chars = bytearray({7, 8, 9, 10, 12, 13, 27} | set(range(0x20, 0x100)) - {0x7F})
    non_text = sample.translate(None, text_chars)
    return len(non_text) / len(sample) > 0.30


def redact_inline_secrets(text: str) -> str:
    cleaned = text
    for pattern, repl in SECRET_INLINE_PATTERNS:
        cleaned = pattern.sub(repl, cleaned)
    return cleaned
