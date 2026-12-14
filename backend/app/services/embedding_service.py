from __future__ import annotations

import asyncio
import math
import random
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence

import httpx

from app.core.config import get_settings
from app.core.logging import logger
from app.services.usage_tracker import record_api_usage
from app.utils.tokenizer import count_tokens

_DATA_URL_RE = re.compile(r"^data:image/(?:png|jpeg|jpg);base64,[A-Za-z0-9+/=\s]+$", re.IGNORECASE)


class EmbeddingAPIError(Exception):
    """Structured error raised when hosted NVIDIA multimodal embedding inference fails."""

    def __init__(self, message: str, status_code: int = 502, retryable: bool = False) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.retryable = retryable


@dataclass
class EmbeddingInputItem:
    """Single multimodal input item (`text`, `image`, or `text_image`)."""

    modality: str = "text"  # "text" | "image" | "text_image"
    text: Optional[str] = None
    image_data_url: Optional[str] = None


@dataclass
class EmbeddingBatchResult:
    embeddings: List[List[float]]
    prompt_tokens: int = 0
    total_tokens: int = 0
    api_requests: int = 0
    failed_requests: int = 0
    model: str = ""


class EmbeddingService:
    """
    Centralized hosted NVIDIA Nemotron 3.5 Embed 8B multimodal client (`nvidia/nemotron-3.5-embed-8b`).

    Supports `passage` inputs in three modalities (`text`, `image`, `text_image`)
    and text-only `query` inputs, returning 4096-dimensional dense vectors via
    `POST {NVIDIA_BASE_URL}/embeddings`.
    """

    VALID_INPUT_TYPES = {"passage", "query"}
    VALID_MODALITIES = {"text", "image", "text_image"}
    MAX_RETRIES = 4
    RETRYABLE_HTTP_STATUSES = {429, 500, 502, 503, 504}

    def _endpoint(self) -> str:
        settings = get_settings()
        return f"{settings.NVIDIA_BASE_URL.rstrip('/')}/embeddings"

    def _headers(self) -> Dict[str, str]:
        settings = get_settings()
        api_key = settings.effective_embedding_api_key
        if not api_key:
            raise EmbeddingAPIError(
                "NVIDIA embedding API key is missing. Set NVIDIA_API_KEY (or NVIDIA_EMBEDDING_API_KEY) in D:\\CodeCraft\\backend\\.env.",
                status_code=503,
                retryable=False,
            )
        return {
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

    def _validate_and_format_items(
        self, items: Sequence[EmbeddingInputItem], input_type: str
    ) -> tuple[List[str], List[str]]:
        if input_type not in self.VALID_INPUT_TYPES:
            raise EmbeddingAPIError(
                f"Invalid input_type '{input_type}'. Expected 'passage' or 'query'.",
                status_code=400,
                retryable=False,
            )

        settings = get_settings()
        formatted_inputs: List[str] = []
        modalities: List[str] = []

        for idx, item in enumerate(items):
            mod = (item.modality or "text").strip().lower()
            if mod not in self.VALID_MODALITIES:
                raise EmbeddingAPIError(
                    f"Unsupported modality '{item.modality}' at index {idx}. Expected text, image, or text_image.",
                    status_code=400,
                    retryable=False,
                )
            if input_type == "query" and mod != "text":
                raise EmbeddingAPIError(
                    f"Search queries must be text-only (got modality '{mod}' at index {idx}).",
                    status_code=400,
                    retryable=False,
                )

            if mod == "text":
                txt = (item.text or "").strip()
                if not txt:
                    raise EmbeddingAPIError(
                        f"Text embedding input at index {idx} is empty.",
                        status_code=400,
                        retryable=False,
                    )
                est_tokens = count_tokens(txt)
                if est_tokens > settings.EMBEDDING_MAX_INPUT_TOKENS:
                    raise EmbeddingAPIError(
                        f"Text input at index {idx} (~{est_tokens} tokens) exceeds the "
                        f"{settings.EMBEDDING_MAX_INPUT_TOKENS}-token limit.",
                        status_code=422,
                        retryable=False,
                    )
                formatted_inputs.append(txt)
                modalities.append("text")

            elif mod == "image":
                img_url = (item.image_data_url or "").strip()
                if not img_url or not _DATA_URL_RE.match(img_url):
                    raise EmbeddingAPIError(
                        f"Image input at index {idx} must be a valid base64 PNG/JPEG data URL.",
                        status_code=422,
                        retryable=False,
                    )
                formatted_inputs.append(img_url)
                modalities.append("image")

            else:  # text_image
                txt = (item.text or "").strip()
                img_url = (item.image_data_url or "").strip()
                if not txt:
                    raise EmbeddingAPIError(
                        f"text_image input at index {idx} is missing accompanying text description.",
                        status_code=400,
                        retryable=False,
                    )
                if not img_url or not _DATA_URL_RE.match(img_url):
                    raise EmbeddingAPIError(
                        f"text_image input at index {idx} requires one valid base64 PNG/JPEG data URL.",
                        status_code=422,
                        retryable=False,
                    )
                est_tokens = count_tokens(txt)
                if est_tokens > settings.EMBEDDING_MAX_INPUT_TOKENS:
                    raise EmbeddingAPIError(
                        f"text_image caption at index {idx} (~{est_tokens} tokens) exceeds the "
                        f"{settings.EMBEDDING_MAX_INPUT_TOKENS}-token limit.",
                        status_code=422,
                        retryable=False,
                    )
                formatted_inputs.append(f'{txt}\n<img src="{img_url}" />')
                modalities.append("text_image")

        return formatted_inputs, modalities

    def _build_payload(
        self,
        items: Sequence[EmbeddingInputItem],
        input_type: str,
    ) -> Dict[str, Any]:
        settings = get_settings()
        formatted_inputs, modalities = self._validate_and_format_items(items, input_type)
        unique_modalities = set(modalities)
        modality_field: Any = modalities[0] if len(unique_modalities) == 1 else modalities

        payload: Dict[str, Any] = {
            "model": settings.EMBEDDING_MODEL,
            "input": formatted_inputs,
            "input_type": input_type,
            "modality": modality_field,
            "encoding_format": "float",
            "dimensions": settings.EMBEDDING_DIMENSIONS,
        }
        if unique_modalities == {"text"}:
            payload["truncate"] = "NONE"
        else:
            payload["longest_edge"] = settings.IMAGE_LONGEST_EDGE
        return payload

    def _map_http_error(self, status_code: int, body: str) -> EmbeddingAPIError:
        snippet = body[:280].strip()
        if status_code in (401, 403):
            return EmbeddingAPIError(
                "NVIDIA embedding API authentication failed (401/403). Verify NVIDIA_API_KEY / NVIDIA_EMBEDDING_API_KEY in backend/.env.",
                status_code=401,
                retryable=False,
            )
        if status_code == 404:
            return EmbeddingAPIError(
                f"Configured NVIDIA embedding model or endpoint was not found (404): {snippet}",
                status_code=404,
                retryable=False,
            )
        if status_code == 413:
            return EmbeddingAPIError(
                f"Embedding request payload too large (413): {snippet}",
                status_code=413,
                retryable=False,
            )
        if status_code in (400, 422):
            return EmbeddingAPIError(
                f"NVIDIA embedding API rejected request ({status_code}): {snippet}",
                status_code=status_code,
                retryable=False,
            )
        if status_code == 429:
            return EmbeddingAPIError(
                "NVIDIA embedding API rate limit reached (429). Retry shortly or resume indexing.",
                status_code=429,
                retryable=True,
            )
        if status_code in (500, 502, 503, 504):
            return EmbeddingAPIError(
                f"NVIDIA embedding service temporarily unavailable ({status_code}): {snippet}",
                status_code=status_code,
                retryable=True,
            )
        return EmbeddingAPIError(
            f"NVIDIA embedding API error ({status_code}): {snippet}",
            status_code=502,
            retryable=False,
        )

    @staticmethod
    def _compute_retry_delay(attempt: int, retry_after_header: Optional[str] = None) -> float:
        if retry_after_header:
            try:
                parsed = float(retry_after_header.strip())
                if parsed > 0:
                    return min(parsed + random.uniform(0.05, 0.35), 30.0)
            except ValueError:
                pass
        base = min(16.0, 0.8 * (2 ** attempt))
        jitter = random.uniform(0.1, 0.6)
        return base + jitter

    def _parse_and_validate_response(self, body: Any, expected_count: int) -> EmbeddingBatchResult:
        if not isinstance(body, dict):
            raise EmbeddingAPIError("NVIDIA embedding API returned a malformed JSON body.", status_code=502)

        data = body.get("data")
        if not isinstance(data, list) or not data:
            raise EmbeddingAPIError("NVIDIA embedding API returned an empty data list.", status_code=502)

        if len(data) != expected_count:
            raise EmbeddingAPIError(
                f"Embedding count mismatch: sent {expected_count} inputs, received {len(data)} vectors.",
                status_code=502,
            )

        settings = get_settings()
        expected_dim = settings.EMBEDDING_DIMENSIONS
        ordered: List[Optional[List[float]]] = [None] * expected_count

        for pos, item in enumerate(data):
            if not isinstance(item, dict):
                raise EmbeddingAPIError(f"Malformed embedding item at position {pos}.", status_code=502)

            idx = item.get("index", pos)
            if not isinstance(idx, int) or idx < 0 or idx >= expected_count:
                raise EmbeddingAPIError(f"Invalid embedding response index {idx!r}.", status_code=502)
            if ordered[idx] is not None:
                raise EmbeddingAPIError(f"Duplicate embedding index {idx} in API response.", status_code=502)

            vec = item.get("embedding")
            if not isinstance(vec, list) or len(vec) != expected_dim:
                actual = len(vec) if isinstance(vec, list) else type(vec).__name__
                raise EmbeddingAPIError(
                    f"Embedding vector dimension mismatch at index {idx}: expected {expected_dim}, got {actual}.",
                    status_code=502,
                )

            cleaned_vec: List[float] = []
            for val in vec:
                if isinstance(val, bool) or not isinstance(val, (int, float)) or not math.isfinite(float(val)):
                    raise EmbeddingAPIError(
                        f"Embedding vector at index {idx} contains non-numeric or non-finite values.",
                        status_code=502,
                    )
                cleaned_vec.append(float(val))
            ordered[idx] = cleaned_vec

        if any(v is None for v in ordered):
            raise EmbeddingAPIError("Missing embedding vector(s) after index alignment.", status_code=502)

        usage = body.get("usage") if isinstance(body.get("usage"), dict) else {}
        return EmbeddingBatchResult(
            embeddings=[v for v in ordered if v is not None],
            prompt_tokens=int(usage.get("prompt_tokens") or 0),
            total_tokens=int(usage.get("total_tokens") or usage.get("prompt_tokens") or 0),
            api_requests=1,
            failed_requests=0,
            model=str(body.get("model") or settings.EMBEDDING_MODEL),
        )

    @staticmethod
    def _finalize_batch_result(
        res: EmbeddingBatchResult,
        *,
        input_type: str,
        attempt: int,
        failed_attempts: int,
    ) -> EmbeddingBatchResult:
        res.api_requests = attempt + 1
        res.failed_requests = failed_attempts
        record_api_usage(
            service="embedding",
            model=res.model,
            operation=f"embedding_{input_type}",
            requests_count=res.api_requests,
            prompt_tokens=res.prompt_tokens,
            total_tokens=res.total_tokens,
            status="success",
        )
        return res

    def _embed_single_batch_sync(
        self,
        items: Sequence[EmbeddingInputItem],
        input_type: str,
    ) -> EmbeddingBatchResult:
        if not items:
            return EmbeddingBatchResult(embeddings=[])

        settings = get_settings()
        payload = self._build_payload(items, input_type)
        headers = self._headers()
        endpoint = self._endpoint()

        last_err: Optional[EmbeddingAPIError] = None
        failed_attempts = 0
        for attempt in range(self.MAX_RETRIES):
            try:
                with httpx.Client(timeout=settings.EMBEDDING_TIMEOUT_SECONDS) as client:
                    resp = client.post(endpoint, headers=headers, json=payload)

                if resp.status_code in self.RETRYABLE_HTTP_STATUSES:
                    failed_attempts += 1
                    last_err = self._map_http_error(resp.status_code, resp.text)
                    if attempt < self.MAX_RETRIES - 1:
                        delay = self._compute_retry_delay(attempt, resp.headers.get("Retry-After"))
                        logger.warning(
                            f"NVIDIA 8B embedding retry {attempt + 1}/{self.MAX_RETRIES - 1} after HTTP {resp.status_code} ({delay:.2f}s)"
                        )
                        time.sleep(delay)
                        continue
                    raise last_err

                if resp.status_code >= 400:
                    raise self._map_http_error(resp.status_code, resp.text)

                res = self._parse_and_validate_response(resp.json(), expected_count=len(items))
                return self._finalize_batch_result(
                    res, input_type=input_type, attempt=attempt, failed_attempts=failed_attempts
                )

            except EmbeddingAPIError as exc:
                if not exc.retryable or attempt >= self.MAX_RETRIES - 1:
                    raise
                last_err = exc
            except httpx.TimeoutException as exc:
                failed_attempts += 1
                last_err = EmbeddingAPIError(
                    "NVIDIA embedding API request timed out.",
                    status_code=504,
                    retryable=True,
                )
                if attempt < self.MAX_RETRIES - 1:
                    delay = self._compute_retry_delay(attempt)
                    logger.warning(f"NVIDIA 8B embedding timeout; retrying in {delay:.2f}s")
                    time.sleep(delay)
                    continue
                raise last_err from exc
            except httpx.RequestError as exc:
                failed_attempts += 1
                last_err = EmbeddingAPIError(
                    f"Network error calling NVIDIA embedding API: {exc}",
                    status_code=502,
                    retryable=True,
                )
                if attempt < self.MAX_RETRIES - 1:
                    time.sleep(self._compute_retry_delay(attempt))
                    continue
                raise last_err from exc

        raise last_err or EmbeddingAPIError("NVIDIA embedding request failed.", status_code=502)

    async def _embed_single_batch_async(
        self,
        items: Sequence[EmbeddingInputItem],
        input_type: str,
    ) -> EmbeddingBatchResult:
        if not items:
            return EmbeddingBatchResult(embeddings=[])

        settings = get_settings()
        payload = self._build_payload(items, input_type)
        headers = self._headers()
        endpoint = self._endpoint()

        last_err: Optional[EmbeddingAPIError] = None
        failed_attempts = 0
        for attempt in range(self.MAX_RETRIES):
            try:
                async with httpx.AsyncClient(timeout=settings.EMBEDDING_TIMEOUT_SECONDS) as client:
                    resp = await client.post(endpoint, headers=headers, json=payload)

                if resp.status_code in self.RETRYABLE_HTTP_STATUSES:
                    failed_attempts += 1
                    last_err = self._map_http_error(resp.status_code, resp.text)
                    if attempt < self.MAX_RETRIES - 1:
                        delay = self._compute_retry_delay(attempt, resp.headers.get("Retry-After"))
                        await asyncio.sleep(delay)
                        continue
                    raise last_err

                if resp.status_code >= 400:
                    raise self._map_http_error(resp.status_code, resp.text)

                res = self._parse_and_validate_response(resp.json(), expected_count=len(items))
                return self._finalize_batch_result(
                    res, input_type=input_type, attempt=attempt, failed_attempts=failed_attempts
                )

            except EmbeddingAPIError as exc:
                if not exc.retryable or attempt >= self.MAX_RETRIES - 1:
                    raise
                last_err = exc
            except httpx.TimeoutException as exc:
                failed_attempts += 1
                last_err = EmbeddingAPIError(
                    "NVIDIA embedding API request timed out.",
                    status_code=504,
                    retryable=True,
                )
                if attempt < self.MAX_RETRIES - 1:
                    await asyncio.sleep(self._compute_retry_delay(attempt))
                    continue
                raise last_err from exc
            except httpx.RequestError as exc:
                failed_attempts += 1
                last_err = EmbeddingAPIError(
                    f"Network error calling NVIDIA embedding API: {exc}",
                    status_code=502,
                    retryable=True,
                )
                if attempt < self.MAX_RETRIES - 1:
                    await asyncio.sleep(self._compute_retry_delay(attempt))
                    continue
                raise last_err from exc

        raise last_err or EmbeddingAPIError("NVIDIA embedding request failed.", status_code=502)

    def embed_items_detailed(
        self,
        items: Sequence[EmbeddingInputItem],
        input_type: str = "passage",
        batch_size: Optional[int] = None,
        max_concurrency: Optional[int] = None,
    ) -> EmbeddingBatchResult:
        """
        Embed arbitrarily many multimodal items using bounded batches (`EMBEDDING_BATCH_SIZE`)
        and bounded concurrency while strictly preserving input-to-output order.
        """
        if not items:
            return EmbeddingBatchResult(embeddings=[])

        settings = get_settings()
        bs = max(1, batch_size or settings.EMBEDDING_BATCH_SIZE)
        concurrency = max(1, max_concurrency or settings.EMBEDDING_MAX_CONCURRENCY)
        slices = [items[i : i + bs] for i in range(0, len(items), bs)]

        if len(slices) == 1 or concurrency == 1:
            ordered_vectors: List[List[float]] = []
            prompt_tokens = 0
            total_tokens = 0
            api_requests = 0
            failed_requests = 0
            model_name = settings.EMBEDDING_MODEL
            for s in slices:
                r = self._embed_single_batch_sync(s, input_type=input_type)
                ordered_vectors.extend(r.embeddings)
                prompt_tokens += r.prompt_tokens
                total_tokens += r.total_tokens
                api_requests += r.api_requests
                failed_requests += r.failed_requests
                model_name = r.model or model_name
            return EmbeddingBatchResult(
                embeddings=ordered_vectors,
                prompt_tokens=prompt_tokens,
                total_tokens=total_tokens,
                api_requests=api_requests,
                failed_requests=failed_requests,
                model=model_name,
            )

        results_by_idx: Dict[int, EmbeddingBatchResult] = {}
        with ThreadPoolExecutor(max_workers=min(concurrency, len(slices))) as pool:
            future_map = {
                pool.submit(self._embed_single_batch_sync, s, input_type): idx
                for idx, s in enumerate(slices)
            }
            for fut in as_completed(future_map):
                idx = future_map[fut]
                results_by_idx[idx] = fut.result()

        ordered_vectors = []
        prompt_tokens = 0
        total_tokens = 0
        api_requests = 0
        failed_requests = 0
        model_name = settings.EMBEDDING_MODEL
        for idx in range(len(slices)):
            r = results_by_idx[idx]
            ordered_vectors.extend(r.embeddings)
            prompt_tokens += r.prompt_tokens
            total_tokens += r.total_tokens
            api_requests += r.api_requests
            failed_requests += r.failed_requests
            model_name = r.model or model_name

        return EmbeddingBatchResult(
            embeddings=ordered_vectors,
            prompt_tokens=prompt_tokens,
            total_tokens=total_tokens,
            api_requests=api_requests,
            failed_requests=failed_requests,
            model=model_name,
        )

    async def embed_items_async(
        self,
        items: Sequence[EmbeddingInputItem],
        input_type: str = "passage",
        batch_size: Optional[int] = None,
        max_concurrency: Optional[int] = None,
    ) -> EmbeddingBatchResult:
        if not items:
            return EmbeddingBatchResult(embeddings=[])

        settings = get_settings()
        bs = max(1, batch_size or settings.EMBEDDING_BATCH_SIZE)
        concurrency = max(1, max_concurrency or settings.EMBEDDING_MAX_CONCURRENCY)
        slices = [items[i : i + bs] for i in range(0, len(items), bs)]
        sem = asyncio.Semaphore(concurrency)

        async def _run_one(slice_idx: int, slice_items: Sequence[EmbeddingInputItem]) -> tuple[int, EmbeddingBatchResult]:
            async with sem:
                res = await self._embed_single_batch_async(slice_items, input_type=input_type)
                return slice_idx, res

        completed = await asyncio.gather(*(_run_one(i, s) for i, s in enumerate(slices)))
        completed.sort(key=lambda pair: pair[0])

        ordered_vectors: List[List[float]] = []
        prompt_tokens = 0
        total_tokens = 0
        api_requests = 0
        failed_requests = 0
        model_name = settings.EMBEDDING_MODEL
        for _i, r in completed:
            ordered_vectors.extend(r.embeddings)
            prompt_tokens += r.prompt_tokens
            total_tokens += r.total_tokens
            api_requests += r.api_requests
            failed_requests += r.failed_requests
            model_name = r.model or model_name

        return EmbeddingBatchResult(
            embeddings=ordered_vectors,
            prompt_tokens=prompt_tokens,
            total_tokens=total_tokens,
            api_requests=api_requests,
            failed_requests=failed_requests,
            model=model_name,
        )

    def embed_texts_detailed(
        self,
        texts: List[str],
        input_type: str = "passage",
        batch_size: Optional[int] = None,
        max_concurrency: Optional[int] = None,
    ) -> EmbeddingBatchResult:
        items = [EmbeddingInputItem(modality="text", text=t) for t in texts]
        return self.embed_items_detailed(
            items,
            input_type=input_type,
            batch_size=batch_size,
            max_concurrency=max_concurrency,
        )

    def embed_texts(
        self,
        texts: List[str],
        input_type: str = "passage",
        batch_size: Optional[int] = None,
    ) -> List[List[float]]:
        return self.embed_texts_detailed(texts, input_type=input_type, batch_size=batch_size).embeddings

    def embed_image(self, image_data_url: str) -> List[float]:
        """Embed a single image with input_type='passage' and modality='image'."""
        res = self._embed_single_batch_sync(
            [EmbeddingInputItem(modality="image", image_data_url=image_data_url)],
            input_type="passage",
        )
        return res.embeddings[0]

    def embed_text_image(self, text: str, image_data_url: str) -> List[float]:
        """Embed one accompanying text block plus one image with input_type='passage' and modality='text_image'."""
        res = self._embed_single_batch_sync(
            [EmbeddingInputItem(modality="text_image", text=text, image_data_url=image_data_url)],
            input_type="passage",
        )
        return res.embeddings[0]

    def embed_query(self, query: str) -> List[float]:
        """Embed a text-only search query with input_type='query' and modality='text'."""
        res = self._embed_single_batch_sync(
            [EmbeddingInputItem(modality="text", text=query)],
            input_type="query",
        )
        return res.embeddings[0]

    async def check_status(self) -> tuple[str, str]:
        settings = get_settings()
        if not settings.embedding_configured:
            return (
                "unconfigured",
                f"NVIDIA API key missing in backend/.env ({settings.EMBEDDING_MODEL})",
            )
        try:
            models_url = f"{settings.NVIDIA_BASE_URL.rstrip('/')}/models"
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.get(
                    models_url,
                    headers={"Authorization": f"Bearer {settings.effective_embedding_api_key}"},
                )
            if resp.status_code in (401, 403):
                return "offline", "NVIDIA embedding API key rejected (401/403)"
            if resp.status_code < 400:
                return (
                    "online",
                    f"Connected ({settings.EMBEDDING_MODEL}, {settings.EMBEDDING_DIMENSIONS}d)",
                )
            return "degraded", f"NVIDIA endpoint returned HTTP {resp.status_code}"
        except Exception as exc:
            logger.debug(f"NVIDIA embedding health check failed: {exc}")
            return (
                "degraded",
                f"Configured ({settings.EMBEDDING_MODEL}), endpoint unreachable right now",
            )


embedding_service = EmbeddingService()
