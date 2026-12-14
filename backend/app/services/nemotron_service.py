from __future__ import annotations

# Backwards-compatibility exports pointing exclusively to the unified LLMService (Kimi K3.1 Pro).
from app.services.llm_service import (
    LLMAPIError as NemotronAPIError,
    LLMCompletionResult,
    LLMService as NemotronService,
    LLMUsage,
    llm_service as nemotron_service,
)

__all__ = [
    "NemotronAPIError",
    "NemotronService",
    "nemotron_service",
    "LLMCompletionResult",
    "LLMUsage",
]
