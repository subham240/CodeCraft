from __future__ import annotations

import asyncio
import inspect
import json
import random
import re
import time
from dataclasses import asdict, dataclass, field
from typing import Any, AsyncGenerator, Awaitable, Callable, Dict, List, Optional

import httpx

from app.core.config import get_settings
from app.core.logging import logger
from app.services.usage_tracker import record_api_usage
from app.utils.tokenizer import count_tokens, truncate_text_to_token_budget

VALID_REASONING_EFFORTS = {"none", "low", "medium", "high", "max"}
_TRANSIENT_STATUS_CODES = {429, 500, 502, 503, 504}
_QUOTA_EXHAUSTION_KEYWORDS = ("quota", "credit", "insufficient", "exhausted", "billing", "limit reached")


class LLMAPIError(Exception):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass
class LLMUsage:
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    reasoning_tokens: int = 0
    cached_tokens: int = 0

    def to_dict(self) -> Dict[str, int]:
        return asdict(self)


@dataclass
class LLMCompletionResult:
    content: str
    reasoning_content: str = ""
    tool_calls: List[Dict[str, Any]] = field(default_factory=list)
    finish_reason: str = "stop"
    model: str = ""
    usage: LLMUsage = field(default_factory=LLMUsage)


class LLMService:
    """Reusable OpenAI-compatible async client for NVIDIA-hosted chat models (Nemotron 3.5 Super VL 120B)."""

    _THINK_TAG_RE = re.compile(r"<think>[\s\S]*?</think>", re.IGNORECASE)

    def __init__(self) -> None:
        self.last_usage: Optional[LLMUsage] = None
        self.last_stream_usage: Optional[LLMUsage] = None
        self._last_error_ts: Optional[float] = None
        self._last_error_detail: Optional[str] = None
        self.usage_totals: Dict[str, int] = {
            "requests": 0,
            "prompt_tokens": 0,
            "completion_tokens": 0,
            "reasoning_tokens": 0,
            "total_tokens": 0,
        }

    def _record_success(self) -> None:
        self._last_error_ts = None
        self._last_error_detail = None

    def _record_failure(self, detail: str) -> None:
        self._last_error_ts = time.monotonic()
        self._last_error_detail = detail[:140]

    def clear_runtime_state(self, reset_session: bool = False) -> None:
        self._last_error_ts = None
        self._last_error_detail = None
        if reset_session:
            for k in self.usage_totals:
                self.usage_totals[k] = 0
            self.last_usage = None
            self.last_stream_usage = None

    @property
    def recent_error_active(self) -> bool:
        return self._last_error_ts is not None and (time.monotonic() - self._last_error_ts) < 90.0

    @staticmethod
    def _parse_retry_after(resp: httpx.Response, attempt: int) -> float:
        raw = resp.headers.get("Retry-After") or resp.headers.get("retry-after")
        if raw:
            try:
                val = float(raw.strip())
                if val > 0:
                    return min(val, 20.0)
            except ValueError:
                pass
        if resp.status_code == 503:
            # NIM router already waited ~15s in queue; space retries cleanly to avoid burst 429 limits.
            return round(min(2.5 + 1.5 * attempt + random.uniform(0.2, 1.0), 8.5), 2)
        base = 2.0 * (2**attempt)
        jitter = random.uniform(0.2, 0.9)
        return min(base + jitter, 15.0)

    def _log_transient_retry(self, status_code: int, attempt: int, max_attempts: int, wait_s: float, stream: bool) -> None:
        logger.warning(
            "LLM %s transient status=%d attempt=%d/%d retrying in %.2fs",
            "SSE" if stream else "API",
            status_code,
            attempt + 1,
            max_attempts,
            wait_s,
        )

    @staticmethod
    def _extract_usage(data: Dict[str, Any]) -> LLMUsage:
        usage = data.get("usage")
        if not isinstance(usage, dict):
            return LLMUsage()
        prompt_details = usage.get("prompt_tokens_details") or {}
        comp_details = usage.get("completion_tokens_details") or {}
        prompt_t = int(usage.get("prompt_tokens") or 0)
        comp_t = int(usage.get("completion_tokens") or 0)
        total_t = int(usage.get("total_tokens") or (prompt_t + comp_t))
        reasoning_t = int(comp_details.get("reasoning_tokens") or usage.get("reasoning_tokens") or 0)
        cached_t = int(prompt_details.get("cached_tokens") or 0)
        return LLMUsage(
            prompt_tokens=prompt_t,
            completion_tokens=comp_t,
            total_tokens=total_t,
            reasoning_tokens=reasoning_t,
            cached_tokens=cached_t,
        )

    def _record_usage(self, usage: LLMUsage, model: str, stream: bool = False) -> None:
        if stream:
            self.last_stream_usage = usage
        self.last_usage = usage
        self.usage_totals["requests"] += 1
        self.usage_totals["prompt_tokens"] += usage.prompt_tokens
        self.usage_totals["completion_tokens"] += usage.completion_tokens
        self.usage_totals["reasoning_tokens"] += usage.reasoning_tokens
        self.usage_totals["total_tokens"] += usage.total_tokens
        record_api_usage(
            service="llm",
            model=model,
            operation="chat_stream" if stream else "chat_complete",
            requests_count=1,
            prompt_tokens=usage.prompt_tokens,
            completion_tokens=usage.completion_tokens,
            reasoning_tokens=usage.reasoning_tokens,
            total_tokens=usage.total_tokens,
            status="success",
        )
        if usage.total_tokens > 0:
            logger.info(
                "LLM %s complete | model=%s prompt_tokens=%d completion_tokens=%d reasoning_tokens=%d total_tokens=%d",
                "stream" if stream else "chat",
                model,
                usage.prompt_tokens,
                usage.completion_tokens,
                usage.reasoning_tokens,
                usage.total_tokens,
            )

    @staticmethod
    def _resolve_reasoning_effort(
        enable_thinking: Optional[bool],
        reasoning_effort: Optional[str],
    ) -> str:
        settings = get_settings()
        if reasoning_effort is not None:
            eff = reasoning_effort.strip().lower()
            if eff in VALID_REASONING_EFFORTS:
                return eff
        use_thinking = settings.NVIDIA_ENABLE_THINKING if enable_thinking is None else bool(enable_thinking)
        if not use_thinking:
            return "none"
        configured = (settings.NVIDIA_REASONING_EFFORT or "low").strip().lower()
        return configured if configured in VALID_REASONING_EFFORTS and configured != "none" else "low"

    @classmethod
    def _is_quota_429(cls, resp: httpx.Response) -> bool:
        if resp.status_code != 429:
            return False
        try:
            body_l = resp.text.lower()
        except Exception:
            return False
        return any(kw in body_l for kw in _QUOTA_EXHAUSTION_KEYWORDS)

    def _check_session_budget(self) -> None:
        settings = get_settings()
        budget = settings.NVIDIA_SESSION_TOKEN_BUDGET
        if budget > 0 and self.usage_totals["total_tokens"] >= budget:
            err = LLMAPIError(
                f"Local CodeCraft session token budget reached ({self.usage_totals['total_tokens']:,}/{budget:,} tokens). "
                "Increase NVIDIA_SESSION_TOKEN_BUDGET in backend/.env or restart the backend to reset the session counter.",
                status_code=429,
            )
            self._record_failure(str(err))
            raise err

    @classmethod
    def _enforce_prompt_token_budget(cls, messages: List[Dict[str, Any]], max_prompt_tokens: int) -> List[Dict[str, Any]]:
        """Drop oldest conversational history first, then trim oversized message bodies to fit max_prompt_tokens."""
        if not messages or max_prompt_tokens <= 0:
            return messages
        working = [dict(m) for m in messages]

        def _total_toks(msgs: List[Dict[str, Any]]) -> int:
            return sum(count_tokens(str(m.get("content") or "")) + 6 for m in msgs)

        # Preserve system prompt (index 0) and latest user prompt (index -1) while dropping oldest middle turns.
        while len(working) > 2 and _total_toks(working) > max_prompt_tokens:
            working.pop(1)

        if _total_toks(working) <= max_prompt_tokens:
            return working

        # Trim the largest non-system message first (typically the latest user message containing retrieved context).
        sys_tokens = count_tokens(str(working[0].get("content") or "")) + 6 if len(working) > 1 and working[0].get("role") == "system" else 0
        target_idx = len(working) - 1
        available_for_target = max(256, max_prompt_tokens - sys_tokens - 12)
        content_str = str(working[target_idx].get("content") or "")
        if count_tokens(content_str) > available_for_target:
            working[target_idx]["content"] = truncate_text_to_token_budget(content_str, available_for_target)

        if _total_toks(working) > max_prompt_tokens and working[0].get("role") == "system":
            sys_cap = max(256, max_prompt_tokens - count_tokens(str(working[-1].get("content") or "")) - 16)
            working[0]["content"] = truncate_text_to_token_budget(str(working[0].get("content") or ""), sys_cap)

        return working

    def _build_payload(
        self,
        messages: List[Dict[str, Any]],
        stream: bool,
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        enable_thinking: Optional[bool] = None,
        reasoning_effort: Optional[str] = None,
        tools: Optional[List[Dict[str, Any]]] = None,
        tool_choice: Optional[Any] = None,
        response_format: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        settings = get_settings()
        effort = self._resolve_reasoning_effort(enable_thinking=enable_thinking, reasoning_effort=reasoning_effort)
        requested_max = settings.NVIDIA_MAX_TOKENS if max_tokens is None else max_tokens
        effective_max = max(64, min(int(requested_max), settings.NVIDIA_MAX_TOKENS_CAP))
        trimmed_messages = self._enforce_prompt_token_budget(messages, settings.NVIDIA_MAX_PROMPT_TOKENS)
        payload: Dict[str, Any] = {
            "model": settings.NVIDIA_CHAT_MODEL,
            "messages": trimmed_messages,
            "temperature": settings.NVIDIA_TEMPERATURE if temperature is None else temperature,
            "top_p": 0.95,
            "max_tokens": effective_max,
            "stream": stream,
            "reasoning_effort": effort,
        }
        if stream:
            payload["stream_options"] = {"include_usage": True}
        if tools:
            payload["tools"] = tools
            if tool_choice is not None:
                payload["tool_choice"] = tool_choice
        if response_format is not None:
            payload["response_format"] = response_format
        return payload

    def _headers(self) -> Dict[str, str]:
        settings = get_settings()
        if not settings.nvidia_configured:
            raise LLMAPIError(
                "NVIDIA_API_KEY is not configured. Add your key to D:\\CodeCraft\\backend\\.env and restart the backend.",
                status_code=503,
            )
        return {
            "Authorization": f"Bearer {settings.NVIDIA_API_KEY}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _endpoint(self) -> str:
        settings = get_settings()
        return f"{settings.NVIDIA_BASE_URL.rstrip('/')}/chat/completions"

    def _map_http_error(self, status_code: int, body: str) -> LLMAPIError:
        if status_code in (401, 403):
            return LLMAPIError(
                "NVIDIA API authentication failed. Please verify NVIDIA_API_KEY in backend/.env.",
                status_code=502,
            )
        if status_code == 404:
            return LLMAPIError(
                "Configured NVIDIA chat model endpoint was not found or is unavailable.",
                status_code=502,
            )
        if status_code in (400, 413, 422):
            return LLMAPIError(
                f"NVIDIA API rejected request payload ({status_code}): {body[:200]}",
                status_code=400 if status_code == 400 else 502,
            )
        if status_code == 429:
            body_l = body.lower()
            if any(kw in body_l for kw in _QUOTA_EXHAUSTION_KEYWORDS):
                return LLMAPIError(
                    "NVIDIA API token/credit limit reached. Reduce request frequency or inspect your NVIDIA Build quota.",
                    status_code=429,
                )
            return LLMAPIError(
                "NVIDIA API rate limit reached. Please wait a moment and try again.",
                status_code=429,
            )
        if status_code >= 500:
            settings = get_settings()
            is_queue_overload = status_code == 503 and ("Overloaded" in body or "max_wait_ms" in body)
            if is_queue_overload:
                return LLMAPIError(
                    f"NVIDIA NIM queue overloaded for {settings.NVIDIA_CHAT_MODEL} (HTTP 503 max queue wait reached). Please retry shortly.",
                    status_code=503,
                )
            return LLMAPIError(
                f"NVIDIA API upstream server error ({status_code}) for {settings.NVIDIA_CHAT_MODEL}. Please retry shortly.",
                status_code=503 if status_code == 503 else 502,
            )
        return LLMAPIError(
            f"NVIDIA API returned status {status_code}: {body[:200]}",
            status_code=502,
        )

    @classmethod
    def sanitize_output(cls, text: str) -> str:
        return cls._THINK_TAG_RE.sub("", text).strip()

    async def complete_detailed(
        self,
        messages: List[Dict[str, Any]],
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        enable_thinking: Optional[bool] = None,
        reasoning_effort: Optional[str] = None,
        tools: Optional[List[Dict[str, Any]]] = None,
        tool_choice: Optional[Any] = None,
        response_format: Optional[Dict[str, Any]] = None,
    ) -> LLMCompletionResult:
        settings = get_settings()
        self._check_session_budget()
        payload = self._build_payload(
            messages=messages,
            stream=False,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_thinking=enable_thinking,
            reasoning_effort=reasoning_effort,
            tools=tools,
            tool_choice=tool_choice,
            response_format=response_format,
        )
        headers = self._headers()
        endpoint = self._endpoint()

        last_exc: Optional[Exception] = None
        max_attempts = 3
        for attempt in range(max_attempts):
            try:
                async with httpx.AsyncClient(timeout=settings.NVIDIA_TIMEOUT_SECONDS) as client:
                    resp = await client.post(endpoint, headers=headers, json=payload)

                if resp.status_code in _TRANSIENT_STATUS_CODES and not self._is_quota_429(resp) and attempt < (max_attempts - 1):
                    wait_s = self._parse_retry_after(resp, attempt)
                    self._log_transient_retry(resp.status_code, attempt, max_attempts, wait_s, stream=False)
                    await asyncio.sleep(wait_s)
                    continue

                if resp.status_code >= 400:
                    err = self._map_http_error(resp.status_code, resp.text)
                    self._record_failure(str(err))
                    raise err

                data = resp.json()
                choices = data.get("choices") or []
                if not choices:
                    err = LLMAPIError("NVIDIA API returned an empty response.", status_code=502)
                    self._record_failure(str(err))
                    raise err

                msg = choices[0].get("message") or {}
                raw_content = msg.get("content") or ""
                reasoning_content = msg.get("reasoning_content") or ""
                tool_calls = msg.get("tool_calls") or []
                finish_reason = str(choices[0].get("finish_reason") or "stop")
                model_name = str(data.get("model") or settings.NVIDIA_CHAT_MODEL)
                usage = self._extract_usage(data)
                self._record_usage(usage, model_name, stream=False)
                self._record_success()

                return LLMCompletionResult(
                    content=self.sanitize_output(raw_content),
                    reasoning_content=str(reasoning_content).strip(),
                    tool_calls=list(tool_calls) if isinstance(tool_calls, list) else [],
                    finish_reason=finish_reason,
                    model=model_name,
                    usage=usage,
                )

            except LLMAPIError:
                raise
            except httpx.TimeoutException as exc:
                last_exc = exc
                if attempt < (max_attempts - 1):
                    await asyncio.sleep(min(2.0 * (attempt + 1), 8.0))
                    continue
                err = LLMAPIError(
                    "NVIDIA API request timed out while generating response.",
                    status_code=504,
                )
                self._record_failure(str(err))
                raise err from exc
            except httpx.RequestError as exc:
                last_exc = exc
                if attempt < 2:
                    await asyncio.sleep(1.5)
                    continue
                err = LLMAPIError(f"Network error connecting to NVIDIA API: {exc}", status_code=502)
                self._record_failure(str(err))
                raise err from exc

        err = LLMAPIError(f"Failed calling NVIDIA API: {last_exc}", status_code=502)
        self._record_failure(str(err))
        raise err

    async def complete(
        self,
        messages: List[Dict[str, Any]],
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        enable_thinking: Optional[bool] = None,
        reasoning_effort: Optional[str] = None,
        tools: Optional[List[Dict[str, Any]]] = None,
        tool_choice: Optional[Any] = None,
        response_format: Optional[Dict[str, Any]] = None,
    ) -> str:
        result = await self.complete_detailed(
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_thinking=enable_thinking,
            reasoning_effort=reasoning_effort,
            tools=tools,
            tool_choice=tool_choice,
            response_format=response_format,
        )
        return result.content

    async def complete_with_tools(
        self,
        messages: List[Dict[str, Any]],
        tools: List[Dict[str, Any]],
        tool_choice: Any = "auto",
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        enable_thinking: Optional[bool] = None,
        reasoning_effort: Optional[str] = None,
    ) -> LLMCompletionResult:
        return await self.complete_detailed(
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_thinking=enable_thinking,
            reasoning_effort=reasoning_effort,
            tools=tools,
            tool_choice=tool_choice,
        )

    async def complete_json(
        self,
        messages: List[Dict[str, Any]],
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        enable_thinking: Optional[bool] = None,
        reasoning_effort: Optional[str] = None,
        schema: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        fmt: Dict[str, Any] = {"type": "json_object"} if schema is None else schema
        result = await self.complete_detailed(
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_thinking=enable_thinking,
            reasoning_effort=reasoning_effort,
            response_format=fmt,
        )
        raw = result.content.strip()
        fence = re.search(r"```(?:json)?\s*(\{[\s\S]*\})\s*```", raw)
        if fence:
            raw = fence.group(1)
        elif not raw.startswith("{"):
            match = re.search(r"(\{[\s\S]*\})", raw)
            if match:
                raw = match.group(1)
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except Exception as exc:
            raise LLMAPIError(f"Model returned invalid JSON structured output: {exc}", status_code=502) from exc

    async def stream_chat(
        self,
        messages: List[Dict[str, Any]],
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
        enable_thinking: Optional[bool] = None,
        reasoning_effort: Optional[str] = None,
        tools: Optional[List[Dict[str, Any]]] = None,
        tool_choice: Optional[Any] = None,
        response_format: Optional[Dict[str, Any]] = None,
        on_status: Optional[Callable[[str], Awaitable[None]]] = None,
    ) -> AsyncGenerator[str, None]:
        settings = get_settings()
        self._check_session_budget()
        payload = self._build_payload(
            messages=messages,
            stream=True,
            temperature=temperature,
            max_tokens=max_tokens,
            enable_thinking=enable_thinking,
            reasoning_effort=reasoning_effort,
            tools=tools,
            tool_choice=tool_choice,
            response_format=response_format,
        )
        headers = self._headers()
        headers["Accept"] = "text/event-stream"
        endpoint = self._endpoint()

        self.last_stream_usage = None
        in_think_block = False
        pending_buf = ""
        yielded_any = False

        max_attempts = 3
        for attempt in range(max_attempts):
            try:
                async with httpx.AsyncClient(timeout=settings.NVIDIA_TIMEOUT_SECONDS) as client:
                    async with client.stream("POST", endpoint, headers=headers, json=payload) as resp:
                        if resp.status_code in _TRANSIENT_STATUS_CODES and attempt < (max_attempts - 1) and not yielded_any:
                            body_bytes = await resp.aread()
                            body_txt = body_bytes.decode("utf-8", errors="replace")
                            if resp.status_code == 429 and any(kw in body_txt.lower() for kw in _QUOTA_EXHAUSTION_KEYWORDS):
                                err = self._map_http_error(resp.status_code, body_txt)
                                self._record_failure(str(err))
                                raise err
                            wait_s = self._parse_retry_after(resp, attempt)
                            self._log_transient_retry(resp.status_code, attempt, max_attempts, wait_s, stream=True)
                            if on_status:
                                await on_status(
                                    f"NVIDIA NIM queue busy upstream (HTTP {resp.status_code}) — retrying ({attempt + 2}/{max_attempts}) in {wait_s:.1f}s..."
                                )
                            await asyncio.sleep(wait_s)
                            continue

                        if resp.status_code >= 400:
                            body = (await resp.aread()).decode("utf-8", errors="replace")
                            err = self._map_http_error(resp.status_code, body)
                            self._record_failure(str(err))
                            raise err

                        stream_usage = LLMUsage()
                        async for raw_line in resp.aiter_lines():
                            line = raw_line.strip()
                            if not line or not line.startswith("data:"):
                                continue
                            data_str = line[5:].strip()
                            if data_str == "[DONE]":
                                break
                            try:
                                chunk = json.loads(data_str)
                            except json.JSONDecodeError:
                                continue

                            if chunk.get("usage"):
                                stream_usage = self._extract_usage(chunk)

                            choices = chunk.get("choices") or []
                            if not choices:
                                continue
                            delta = choices[0].get("delta") or {}
                            # Model separates internal CoT into delta.reasoning_content;
                            # stream only user-visible delta.content while preserving <think> strip guard.
                            token = delta.get("content")
                            if not token:
                                continue

                            pending_buf += token
                            emit_parts: List[str] = []
                            while pending_buf:
                                if in_think_block:
                                    end_idx = pending_buf.find("</think>")
                                    if end_idx != -1:
                                        pending_buf = pending_buf[end_idx + len("</think>") :]
                                        in_think_block = False
                                        continue
                                    if len(pending_buf) > 8:
                                        pending_buf = pending_buf[-8:]
                                    break
                                else:
                                    start_idx = pending_buf.find("<think>")
                                    if start_idx != -1:
                                        if start_idx > 0:
                                            emit_parts.append(pending_buf[:start_idx])
                                        pending_buf = pending_buf[start_idx + len("<think>") :]
                                        in_think_block = True
                                        continue
                                    lt_pos = pending_buf.rfind("<")
                                    if lt_pos != -1 and len(pending_buf) - lt_pos < len("<think>"):
                                        tail = pending_buf[lt_pos:]
                                        if "<think>".startswith(tail):
                                            if lt_pos > 0:
                                                emit_parts.append(pending_buf[:lt_pos])
                                            pending_buf = tail
                                            break
                                    emit_parts.append(pending_buf)
                                    pending_buf = ""
                                    break

                            out = "".join(emit_parts)
                            if out:
                                yielded_any = True
                                yield out

                        if not in_think_block and pending_buf and not "<think>".startswith(pending_buf):
                            yielded_any = True
                            yield pending_buf

                        self._record_usage(stream_usage, settings.NVIDIA_CHAT_MODEL, stream=True)
                        self._record_success()
                        return
            except LLMAPIError:
                raise
            except httpx.TimeoutException as exc:
                if attempt < (max_attempts - 1) and not yielded_any:
                    wait_s = min(2.0 * (attempt + 1), 8.0)
                    if on_status:
                        await on_status(
                            f"NVIDIA NIM timed out waiting for response — retrying ({attempt + 2}/{max_attempts})..."
                        )
                    await asyncio.sleep(wait_s)
                    continue
                err = LLMAPIError("NVIDIA streaming request timed out.", status_code=504)
                self._record_failure(str(err))
                raise err from exc
            except httpx.RequestError as exc:
                if attempt < 2 and not yielded_any:
                    if on_status:
                        await on_status("Network interruption connecting to NVIDIA NIM — retrying...")
                    await asyncio.sleep(1.5)
                    continue
                err = LLMAPIError(f"Network error during NVIDIA stream: {exc}", status_code=502)
                self._record_failure(str(err))
                raise err from exc

    async def verify_api_key(self, api_key: str) -> tuple[str, str]:
        """Validate an NVIDIA NIM API key against the configured /models endpoint without persisting or logging it."""
        settings = get_settings()
        cleaned = (api_key or "").strip()
        if not cleaned or cleaned.startswith("your_"):
            return "unconfigured", f"NVIDIA API key is missing ({settings.NVIDIA_CHAT_MODEL})"
        try:
            models_url = f"{settings.NVIDIA_BASE_URL.rstrip('/')}/models"
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    models_url,
                    headers={"Authorization": f"Bearer {cleaned}"},
                )
            if resp.status_code in (401, 403):
                return "offline", "NVIDIA API key rejected (401/403)"
            if resp.status_code < 400:
                try:
                    models_data = resp.json().get("data") or []
                    model_ids = {str(m.get("id") or "") for m in models_data if isinstance(m, dict)}
                    if model_ids and settings.NVIDIA_CHAT_MODEL not in model_ids:
                        return "degraded", f"Model {settings.NVIDIA_CHAT_MODEL} not listed on NVIDIA endpoint"
                except Exception:
                    pass
                return "online", f"Connected ({settings.NVIDIA_CHAT_MODEL})"
            return "degraded", f"NVIDIA endpoint returned HTTP {resp.status_code}"
        except Exception as exc:
            logger.debug(f"NVIDIA health check failed: {exc}")
            return "degraded", "Configured, unable to reach NVIDIA endpoint right now"

    async def check_status(self) -> tuple[str, str]:
        settings = get_settings()
        if not settings.nvidia_configured:
            return "unconfigured", f"NVIDIA_API_KEY missing in backend/.env ({settings.NVIDIA_CHAT_MODEL})"
        status_val, detail = await self.verify_api_key(settings.NVIDIA_API_KEY)
        if status_val == "online" and self.recent_error_active and self._last_error_detail:
            return "degraded", f"{settings.NVIDIA_CHAT_MODEL}: {self._last_error_detail}"
        return status_val, detail


llm_service = LLMService()
