from __future__ import annotations

import os
import re
import secrets
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import Dict, List, Optional

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[3]
BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / ".env"
IS_VERCEL = bool(os.environ.get("VERCEL") or os.environ.get("VERCEL_ENV"))
RUNTIME_DATA_ROOT = (Path(tempfile.gettempdir()) / "codecraft_data") if IS_VERCEL else (PROJECT_ROOT / "data")


def _resolve_or_create_jwt_secret() -> str:
    secret_file = RUNTIME_DATA_ROOT / "sqlite" / ".jwt_secret"
    try:
        secret_file.parent.mkdir(parents=True, exist_ok=True)
        if secret_file.exists():
            val = secret_file.read_text(encoding="utf-8").strip()
            if len(val) >= 32:
                return val
        generated = secrets.token_hex(32)
        secret_file.write_text(generated, encoding="utf-8")
        return generated
    except OSError:
        return os.environ.setdefault("CODECRAFT_EPHEMERAL_JWT_SECRET", secrets.token_hex(32))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(ENV_FILE) if ENV_FILE.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "CodeCraft"
    APP_VERSION: str = "1.0.0"
    APP_ENV: str = "development"
    DEBUG: bool = True
    HOST: str = "127.0.0.1"
    PORT: int = 8000

    # Security & JWT
    JWT_SECRET_KEY: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Storage & Database
    DATABASE_URL: str = ""
    SQLITE_DB_PATH: str = str((RUNTIME_DATA_ROOT / "sqlite" / "codecraft.db").as_posix())
    CHROMA_PERSIST_DIR: str = str((RUNTIME_DATA_ROOT / "chroma").as_posix())
    REPOS_STORAGE_DIR: str = str((RUNTIME_DATA_ROOT / "repositories").as_posix())

    # NVIDIA Hosted Chat LLM (Nemotron 3.5 Super VL 120B) & Nemotron 3.5 Embed 8B (Multimodal Embeddings)
    NVIDIA_API_KEY: str = ""
    NVIDIA_EMBEDDING_API_KEY: str = ""
    NVIDIA_CHAT_MODEL: str = Field(
        default="nvidia/nemotron-3.5-super-vl-120b-a12b",
        validation_alias=AliasChoices("NVIDIA_CHAT_MODEL", "NVIDIA_MODEL"),
    )
    NVIDIA_BASE_URL: str = "https://integrate.api.nvidia.com/v1"
    NVIDIA_TIMEOUT_SECONDS: int = 120
    NVIDIA_MAX_TOKENS: int = 1024
    NVIDIA_MAX_TOKENS_CAP: int = 2048
    NVIDIA_MAX_PROMPT_TOKENS: int = 3500
    NVIDIA_SESSION_TOKEN_BUDGET: int = 1000000
    NVIDIA_TEMPERATURE: float = 0.2
    NVIDIA_ENABLE_THINKING: bool = False
    NVIDIA_REASONING_EFFORT: str = "low"

    # NVIDIA Hosted Multimodal Embeddings, Image Resizing, Token-Aware Chunking & ChromaDB RAG
    EMBEDDING_PROVIDER: str = "nvidia"
    EMBEDDING_MODEL: str = "nvidia/nemotron-3.5-embed-8b"
    EMBEDDING_DIMENSIONS: int = 4096
    EMBEDDING_BATCH_SIZE: int = 16
    EMBEDDING_MAX_CONCURRENCY: int = 2
    EMBEDDING_TIMEOUT_SECONDS: int = 60
    EMBEDDING_MAX_INPUT_TOKENS: int = 8192
    IMAGE_LONGEST_EDGE: int = 1120
    IMAGE_MAX_LONGEST_EDGE: int = 1540
    IMAGE_MAX_FILE_SIZE_MB: int = 5
    IMAGE_MIN_DIMENSION: int = 96
    MAX_IMAGES_PER_REPO: int = 25
    CHUNK_TARGET_TOKENS: int = 400
    CHUNK_MAX_TOKENS: int = 600
    CHUNK_OVERLAP_TOKENS: int = 60
    CHUNK_MIN_TOKENS: int = 80
    CHROMA_COLLECTION_NAME: str = "codecraft_nemotron_35_embed_8b_v1"
    CHROMA_PREVIOUS_COLLECTION_NAME: str = "codecraft_nemotron_embed_1b_v1"
    RETRIEVAL_TOP_K: int = 5
    MAX_CONTEXT_CHARS: int = 7500

    # Repository Ingestion Security Limits
    MAX_REPO_SIZE_MB: int = 100
    MAX_REPO_FILES: int = 2500
    MAX_FILE_SIZE_KB: int = 512
    GIT_CLONE_TIMEOUT_SECONDS: int = 120

    @property
    def cors_origins_list(self) -> List[str]:
        origins = [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]
        for env_key in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
            host = (os.environ.get(env_key) or "").strip()
            if host:
                url = host if host.startswith(("http://", "https://")) else f"https://{host}"
                if url not in origins:
                    origins.append(url)
        return origins

    @property
    def effective_database_url(self) -> str:
        raw = (self.DATABASE_URL or "").strip()
        if raw:
            if raw.startswith("postgres://"):
                return "postgresql+psycopg://" + raw[len("postgres://") :]
            if raw.startswith("postgresql://"):
                return "postgresql+psycopg://" + raw[len("postgresql://") :]
            return raw
        db_path = Path(self.SQLITE_DB_PATH)
        db_path.parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{db_path.as_posix()}"

    @property
    def is_postgres(self) -> bool:
        return self.effective_database_url.startswith("postgresql")

    @property
    def effective_jwt_secret(self) -> str:
        if (
            self.JWT_SECRET_KEY
            and self.JWT_SECRET_KEY != "change-this-to-a-secure-random-secret-key"
            and len(self.JWT_SECRET_KEY) >= 16
        ):
            return self.JWT_SECRET_KEY
        return _resolve_or_create_jwt_secret()

    @property
    def NVIDIA_MODEL(self) -> str:
        """Backwards-compatible accessor returning the configured NVIDIA chat model."""
        return self.NVIDIA_CHAT_MODEL

    @property
    def nvidia_configured(self) -> bool:
        key = (self.NVIDIA_API_KEY or "").strip()
        return bool(key and key != "your_nvidia_api_key" and not key.startswith("your_"))

    @property
    def nvidia_api_key_masked(self) -> Optional[str]:
        if not self.nvidia_configured:
            return None
        return mask_secret(self.NVIDIA_API_KEY)

    @property
    def effective_embedding_api_key(self) -> str:
        emb_key = (self.NVIDIA_EMBEDDING_API_KEY or "").strip()
        if emb_key and emb_key != "your_nvidia_api_key" and not emb_key.startswith("your_"):
            return emb_key
        chat_key = (self.NVIDIA_API_KEY or "").strip()
        if chat_key and chat_key != "your_nvidia_api_key" and not chat_key.startswith("your_"):
            return chat_key
        return ""

    @property
    def embedding_configured(self) -> bool:
        return bool(self.effective_embedding_api_key)

    @property
    def using_shared_embedding_key(self) -> bool:
        emb_key = (self.NVIDIA_EMBEDDING_API_KEY or "").strip()
        chat_key = (self.NVIDIA_API_KEY or "").strip()
        if not emb_key or emb_key.startswith("your_"):
            return True
        return emb_key == chat_key

    @property
    def embedding_api_key_masked(self) -> Optional[str]:
        key = self.effective_embedding_api_key
        return mask_secret(key) if key else None

    def validate_configuration(self) -> dict[str, object]:
        provider = (self.EMBEDDING_PROVIDER or "").strip().lower()
        if provider != "nvidia":
            raise ValueError(
                f"Unsupported EMBEDDING_PROVIDER '{self.EMBEDDING_PROVIDER}'. CodeCraft requires 'nvidia'."
            )
        if not (128 <= self.EMBEDDING_DIMENSIONS <= 4096):
            raise ValueError(
                f"EMBEDDING_DIMENSIONS ({self.EMBEDDING_DIMENSIONS}) must be between 128 and 4096."
            )
        if not (1 <= self.EMBEDDING_BATCH_SIZE <= 64):
            raise ValueError(
                f"EMBEDDING_BATCH_SIZE ({self.EMBEDDING_BATCH_SIZE}) must be between 1 and 64."
            )
        if not (64 <= self.IMAGE_LONGEST_EDGE <= self.IMAGE_MAX_LONGEST_EDGE <= 1540):
            raise ValueError(
                f"IMAGE_LONGEST_EDGE ({self.IMAGE_LONGEST_EDGE}) must be <= IMAGE_MAX_LONGEST_EDGE ({self.IMAGE_MAX_LONGEST_EDGE}) <= 1540."
            )
        if not (self.CHUNK_MIN_TOKENS < self.CHUNK_TARGET_TOKENS <= self.CHUNK_MAX_TOKENS < self.EMBEDDING_MAX_INPUT_TOKENS):
            raise ValueError("Invalid token chunking bounds configured in backend settings.")
        if not (self.NVIDIA_CHAT_MODEL or "").strip():
            raise ValueError("NVIDIA_CHAT_MODEL cannot be empty.")
        effort = (self.NVIDIA_REASONING_EFFORT or "").strip().lower()
        if effort not in {"none", "low", "medium", "high", "max"}:
            raise ValueError(
                f"NVIDIA_REASONING_EFFORT '{self.NVIDIA_REASONING_EFFORT}' must be one of none, low, medium, high, max."
            )
        base_url = (self.NVIDIA_BASE_URL or "").strip().lower()
        if not (base_url.startswith("https://") or base_url.startswith("http://")):
            raise ValueError(f"Invalid NVIDIA_BASE_URL '{self.NVIDIA_BASE_URL}'.")
        if not (64 <= self.NVIDIA_MAX_TOKENS <= self.NVIDIA_MAX_TOKENS_CAP <= 16384):
            raise ValueError(
                f"NVIDIA_MAX_TOKENS ({self.NVIDIA_MAX_TOKENS}) must be <= NVIDIA_MAX_TOKENS_CAP ({self.NVIDIA_MAX_TOKENS_CAP})."
            )
        if not (500 <= self.NVIDIA_MAX_PROMPT_TOKENS <= 128000):
            raise ValueError(
                f"NVIDIA_MAX_PROMPT_TOKENS ({self.NVIDIA_MAX_PROMPT_TOKENS}) must be between 500 and 128000."
            )
        return {
            "nvidia_chat_model": self.NVIDIA_CHAT_MODEL,
            "nvidia_reasoning_effort": effort,
            "nvidia_max_tokens": self.NVIDIA_MAX_TOKENS,
            "nvidia_max_tokens_cap": self.NVIDIA_MAX_TOKENS_CAP,
            "nvidia_max_prompt_tokens": self.NVIDIA_MAX_PROMPT_TOKENS,
            "nvidia_session_token_budget": self.NVIDIA_SESSION_TOKEN_BUDGET,
            "nvidia_chat_key": "configured" if self.nvidia_configured else "missing",
            "embedding_provider": self.EMBEDDING_PROVIDER,
            "embedding_model": self.EMBEDDING_MODEL,
            "embedding_dimensions": self.EMBEDDING_DIMENSIONS,
            "image_longest_edge": self.IMAGE_LONGEST_EDGE,
            "embedding_key": "configured" if self.embedding_configured else "missing",
            "chroma_collection": self.CHROMA_COLLECTION_NAME,
        }


def mask_secret(secret: str) -> Optional[str]:
    cleaned = (secret or "").strip()
    if not cleaned:
        return None
    if len(cleaned) <= 8:
        return "****" + cleaned[-2:] if len(cleaned) >= 2 else "****"
    prefix = "nvapi-" if cleaned.startswith("nvapi-") else cleaned[:4]
    return f"{prefix}••••{cleaned[-4:]}"


_ENV_KEY_RE = re.compile(r"^[A-Z0-9_]+$")


def update_env_keys(updates: Dict[str, str], env_file: Optional[Path] = None) -> Path:
    """Safely upsert secret/config entries in the backend .env file and refresh runtime settings."""
    target = env_file or ENV_FILE
    clean_updates: Dict[str, str] = {}
    for k, v in updates.items():
        if not _ENV_KEY_RE.match(k):
            raise ValueError(f"Invalid environment variable key '{k}'.")
        if any(ch in v for ch in ("\r", "\n", "\x00")):
            raise ValueError(f"Invalid newline or control character in value for '{k}'.")
        clean_updates[k] = v.strip()

    if not IS_VERCEL or env_file is not None:
        try:
            target.parent.mkdir(parents=True, exist_ok=True)
            existing_lines = target.read_text(encoding="utf-8").splitlines() if target.exists() else []
            seen: set[str] = set()
            new_lines: List[str] = []

            for line in existing_lines:
                stripped = line.strip()
                if stripped and not stripped.startswith("#") and "=" in stripped:
                    key_part = stripped.split("=", 1)[0].strip()
                    if key_part in clean_updates:
                        new_lines.append(f"{key_part}={clean_updates[key_part]}")
                        seen.add(key_part)
                        continue
                new_lines.append(line)

            for k, v in clean_updates.items():
                if k not in seen:
                    new_lines.append(f"{k}={v}")

            target.write_text("\n".join(new_lines).rstrip("\n") + "\n", encoding="utf-8")
        except OSError:
            pass

    for k, v in clean_updates.items():
        os.environ[k] = v

    get_settings.cache_clear()
    return target


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    env_path = str(ENV_FILE) if ENV_FILE.exists() else None
    settings = Settings(_env_file=env_path)
    Path(settings.SQLITE_DB_PATH).parent.mkdir(parents=True, exist_ok=True)
    Path(settings.CHROMA_PERSIST_DIR).mkdir(parents=True, exist_ok=True)
    Path(settings.REPOS_STORAGE_DIR).mkdir(parents=True, exist_ok=True)
    return settings
