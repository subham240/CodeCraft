# CodeCraft Test Execution Report

**Verification Timestamp:** 2026-12-13  
**Target Workspace:** `D:\CodeCraft`  

---

## 1. Automated Backend Suite (`pytest`)

- **Command:** `Set-Location D:\CodeCraft\backend; D:\CodeCraft\backend\.venv\Scripts\python.exe -m pytest -v tests/`
- **Result:** **23 passed, 0 failed, 1 Starlette AnyIO deprecation warning** (`36.93s`)

| Test File | Test Case | Status | Scope |
| :--- | :--- | :--- | :--- |
| `tests/test_api_integration.py` | `test_full_api_workflow_and_ownership` | **PASSED** | Health, `/api/health/services`, `/api/settings` (`moonshotai/kimi-k3.1-pro`, `nvidia`, `nvidia/nemotron-3.5-embed-8b`, `4096`), 2-user isolation (`404`), tree/file/traversal (`400`), functions, keyword search, flow, bugs, arch, dashboard, delete |
| `tests/test_api_integration.py` | `test_connect_pending_without_auto_index_and_duplicates` | **PASSED** | `auto_index=False` -> `pending`, duplicate `409`, unindexed `/explain` & `/search` `409` |
| `tests/test_api_integration.py` | `test_usage_summary_and_direct_api_key_integration` | **PASSED** | Persistent `ApiUsageRecord` + session telemetry (`/api/usage/summary`), invalid/401 API key rejection without saving, verified write-only save to temp `.env` + masked `nvapi-••••abcd` response (`PUT /api/settings/api-key`), and `POST /api/usage/reset-session` |
| `tests/test_chat_and_ai_endpoints.py` | `test_streaming_chat_explain_improvements_and_docs` | **PASSED (Mocked NIM)** | SSE chat stream (`moonshotai/kimi-k3.1-pro`), SQLite persistence, explain + `token_usage`, improvements DiffEditor payload, docs, history clear, plus SSE `"status"` & orphan rollback on `503` |
| `tests/test_code_parser_and_analysis.py` | `test_parse_python_symbols_and_routes` | **PASSED** | Tree-sitter Python classes, methods, calls, FastAPI routes |
| `tests/test_code_parser_and_analysis.py` | `test_parse_typescript_and_java_and_cpp` | **PASSED** | Tree-sitter TSX components, Java methods, C++ includes/functions |
| `tests/test_nemotron_embed_and_migration.py` | `test_8b_multimodal_embedding_client_modalities_ordering_and_errors` | **PASSED (Mocked HTTPX)** | Single/batch `text` (`truncate=NONE`), single/batch `image` (`longest_edge=1120`), `text_image` (`<img src=... />`), mixed `modality` array, text-only `query` + non-text query `400` guard, reversed `index` alignment, `4096d`, `401` fast-fail, `429 Retry-After` recovery, dimension mismatch rejection |
| `tests/test_nemotron_embed_and_migration.py` | `test_markdown_heading_chunker_and_oversized_ast_split` | **PASSED** | Fenced-code-safe Markdown heading splitting, image caption context extraction, oversized Python method splitting within 600 tokens without silent truncation |
| `tests/test_nemotron_embed_and_migration.py` | `test_image_discovery_filtering_dedup_resize_and_text_image_pairing` | **PASSED** | PNG/JPEG Pillow verification, resize (`2400x1200` -> `1120`), SHA-256 dedup, favicon/tiny/corrupt exclusion, Markdown `text_image` vs standalone `image` |
| `tests/test_nemotron_embed_and_migration.py` | `test_chroma_8b_collection_isolation_rollback_filters_and_sqlite_migration` | **PASSED** | Separates `codecraft_nemotron_35_embed_8b_v1` (`4096d`) from `codecraft_nemotron_embed_1b_v1` (`2048d`), rollback inventory check, `code`/`documentation`/`images` source filter queries, SQLite column auto-migration |
| `tests/test_nemotron_embed_and_migration.py` | `test_checkpoint_resume_partial_failure_and_incremental_reindex` | **PASSED (Mocked NIM)** | Partial failure stores clean vectors (`status=failed`), resume embeds only remaining items (`1` batch call), unchanged re-index issues `0` API requests |
| `tests/test_nemotron_embed_and_migration.py` | `test_multimodal_422_bisect_safe_cancel_and_image_endpoint` | **PASSED (Mocked NIM)** | Recursive `422` bisect isolates 1 flagged chunk while keeping clean text + PNG vectors (`vectors_stored=4`), partial-index `/api/search` usability (`200`) vs empty `409`, authenticated `/api/repositories/{repo_id}/image` PNG fetch, `../` traversal `400`, cross-user `404`, `/cancel` flag |
| `tests/test_rag_and_nemotron.py` | `test_vector_service_repo_filtering_and_cleanup` | **PASSED** | `4096d` ChromaDB upsert with `source_type`, `modality`, `parent_symbol`, `commit_sha`, `content_hash`, `embedding_model`, filtering, delete |
| `tests/test_rag_and_nemotron.py` | `test_llm_error_handling_and_sanitization` | **PASSED** | Missing key (`503`), `<think>` redaction, `401`/`429` error mapping |
| `tests/test_rag_and_nemotron.py` | `test_rag_prompt_isolation_and_citation_verification` | **PASSED** | Line clamping, fabricated file rejection, `untrusted_data` framing |
| `tests/test_rag_and_nemotron.py` | `test_kimi_payload_reasoning_effort_tools_json_and_streaming_usage` | **PASSED (Mocked HTTPX)** | Kimi K3.1 Pro `reasoning_effort`, zero `chat_template_kwargs`, `delta.reasoning_content` suppression, SSE `include_usage`, `on_status` retry telemetry, `degraded` health state check, `tools`/`json_object`, split `<think>` strip, `429` retry |
| `tests/test_rag_and_nemotron.py` | `test_user_settings_propagation_and_search_validation` | **PASSED** | `PUT /api/settings` persistence + `load_user_llm_params` |
| `tests/test_rag_and_nemotron.py` | `test_token_budget_caps_prompt_trim_and_quota_429_no_retry` | **PASSED (Mocked HTTPX)** | Prompt-token trimming via Rust tokenizer (`<= 500`), `NVIDIA_MAX_TOKENS_CAP` clamping, immediate 1-call quota `429` fast-fail, and `NVIDIA_SESSION_TOKEN_BUDGET` guard |
| `tests/test_security_and_auth.py` | All 5 security & auth tests | **PASSED** | SSRF validator, path traversal, `.env`/`.pt`/`.joblib`/lockfile/bulk-data filters, register/login/logout/reset |

---

## 2. Live Kimi K3.1 Pro (`moonshotai/kimi-k3.1-pro`) & Nemotron 3.5 Embed 8B Benchmarks

Executed against live `https://integrate.api.nvidia.com/v1/chat/completions` (`moonshotai/kimi-k3.1-pro`) and `https://integrate.api.nvidia.com/v1/embeddings` (`nvidia/nemotron-3.5-embed-8b`, `4096d`):

| Live Verification Check | Outcome | Measured Result & Evidence |
| :--- | :--- | :--- |
| **Kimi K3.1 Pro Non-Stream + Usage** | **PASSED** | HTTP `200`, `model=moonshotai/kimi-k3.1-pro`, `reasoning_effort="none"`, `prompt_tokens=27`, `completion_tokens=38`, `total_tokens=65`, `reasoning_tokens=0`. |
| **Kimi K3.1 Pro SSE Streaming + Usage** | **PASSED** | HTTP `200`, `stream_options.include_usage=True`, recovered from upstream NIM `503` queue wait, suppressed internal `delta.reasoning_content`, streamed `97` visible chars, captured `prompt_tokens=94`, `completion_tokens=81`, `reasoning_tokens=46`, `total_tokens=175`. |
| **Kimi K3.1 Pro Tool Calling (`tools`)** | **PASSED** | HTTP `200`, `finish_reason="tool_calls"`, structured call `read_file({"path":"backend/app/main.py"})`, `total_tokens=154`, recovered from transient NIM `429`/`503`. |
| **Kimi K3.1 Pro Structured JSON (`response_format`)** | **PASSED** | HTTP `200`, `response_format={"type":"json_object"}` returned valid JSON `{"model": "kimi-k3.1-pro", "status": "ready"}`, `total_tokens=117`. |
| **Kimi K3.1 Pro `reasoning_effort` Modes** | **PASSED** | Verified live HTTP `200` on `"none"`, `"low"`, `"medium"`, and `"high"` reasoning levels. |
| **Kimi K3.1 Pro `medical-lab-report-assistant` Live Stream** | **PASSED (`2026-12-13`)** | Recovered automatically from `HTTP 429` (`on_status` telemetry in `11.7s`), streamed `8,046`-char project architecture answer in `107.0s` (`prompt_tokens=3549`, `completion_tokens=1927`, `total_tokens=5476`). |
| **Live Invalid API Key Rejection** | **PASSED** | Invalid Bearer key on `/v1/chat/completions` rejected cleanly via `LLMAPIError(status_code=502)` ("NVIDIA API authentication failed"); `/v1/embeddings` rejected invalid key with HTTP `401`. |
| **8B Query Vector (`nvidia/nemotron-3.5-embed-8b`)** | **PASSED** | Untouched 8B embedding pipeline returned `4096d` float vector (`EMBED_HEALTH: online Connected (nvidia/nemotron-3.5-embed-8b, 4096d)`). |
| **Single / Batch / Image / `text_image` Embeddings (`4096d`)** | **PASSED** | Prior 8B suite verified HTTP `200` `4096d` vectors across `passage` text (`17` tokens), 3-item batch (`57` tokens), `image` PNG (`4096d`), `text_image` (`4096d`), and text-only `query` guard (`400` on non-text query). |
| **Small Repo (`karpathy/micrograd`)** | **PASSED (100%)** | Full clone, AST + Markdown + image multimodal indexing (`4096d`) completed end-to-end in live Edge E2E (`5_real_indexing_completed`); live Kimi K3.1 Pro Explain File (`5,109` chars), Function Explain (`4,454` chars), Execution Flow Summary, Bug Scan, DiffEditor Improvements, Documentation (`2,699` chars), and Mentor streaming SSE (`4,340` chars + citation jump) all passed. |
| **Medium Repo (`subham240/Botpulse_Final`)** | **PASSED (100%)** | `status="completed"`, `130/130` files, `1,300/1,300` text chunks embedded & persisted (`4096d`, `chroma_dims_valid=true`, `0` images, `0` failed), `420,556` tokens, `82` API requests, `289.55s` (`4.49 chunks/s`), Python `tracemalloc` peak `25.8 MB`, semantic top hit `src/services/api.ts`. |
| **Rollback Collection Preservation** | **PASSED** | Real `D:\CodeCraft\data\chroma` retains prior `codecraft_nemotron_embed_1b_v1` (`1,236` vectors) untouched until re-indexing confirmation. |

---

## 3. Frontend Checks, Build, Redesign & 20-Step Browser E2E Suite

- **TypeScript (`npx tsc --noEmit` & `tsc -b`):** **PASSED** (`0` errors).
- **Vitest (`npm test -- --run`):** **12 passed, 0 failed** (`22.25s`, tests `2800ms`) in [codecraft.test.tsx](file:///D:/CodeCraft/frontend/src/tests/codecraft.test.tsx), including `GlassNavbar` full-screen toggle, `ApiUsagePanel` session/SQLite usage & limit meters, `ApiKeyIntegrationCard` write-only key submission & clearing, `computeReadableLayout` 2D architecture node placement, and `caches ExecutionFlow analysis across remounts without re-spending LLM tokens`.
- **Production Build (`npm run build`):** **PASSED** (`tsc -b && vite build`, `4089` modules, `✓ built in 32.26s`).
- **Vercel Production Deployment Verification (`2026-12-13`):**
  - Deployed `D:\CodeCraft` (`vercel.json` Vercel Services Beta: Vite `frontend` + FastAPI `backend`) to `https://codecraft-orcin.vercel.app` (`dpl_FdYiqTeuF6mPht2Ga3meodg5RcF4`, build `58.9s`, `readyState: READY`).
  - Verified live via `vercel curl`: `GET /` (`HTTP 200` SPA HTML), `GET /dashboard` (`HTTP 200` SPA rewrite), `GET /api/health` (`HTTP 200 ok`), `GET /api/health/services` (`HTTP 200`, `5/5` services `online`: Backend API, SQLite, ChromaDB `codecraft_nemotron_35_embed_8b_v1`, Embedding Service `nvidia/nemotron-3.5-embed-8b, 4096d`, NVIDIA API `moonshotai/kimi-k3.1-pro`), and `get_runtime_errors` (`No runtime errors found`).
- **Live Architecture Layout API & Full-Screen UI Verification (`2026-12-13`):**
  - Live `GET /api/architecture/{repo_id}` returned a balanced 3-column × 4-row 2D grid (`NODES=10`, `EDGES=2`, `XS=[0,290,580]`, `YS=[0,125,250,375]`).
  - Live browser visual inspection of `/architecture` paused cleanly upon `[BROWSER_USER_TAKEOVER]` when the user stopped the browser agent to take manual control of `http://127.0.0.1:5173`.
- **Live Full-Screen Dashboard & API Telemetry Check (`2026-12-13`):**
  - Live `GET /api/health`, `GET /api/health/services` (`5/5` services `online`: Backend API, SQLite, ChromaDB `191 x 4096d`, `nvidia/nemotron-3.5-embed-8b`, `moonshotai/kimi-k3.1-pro`), `GET /api/usage/summary`, and `GET /api/settings` verified returning masked previews (`nvapi-••••7z1n`, `nvapi-••••2a5a`) and active guardrail limits without exposing raw secrets.
  - Browser verification across `http://127.0.0.1:5173` (`/login`, `/dashboard`, `/settings`, `/mentor`): zero horizontal overflow (`855.33px`–`862px`), `0` console errors, `0` page errors, `0` HTTP `>= 400` responses; `Full Screen` header toggle hid the sidebar cleanly and expanded opened tabs 100% edge-to-edge; `API Usage & Token Limits` and `Direct NVIDIA API Key Integration` verified interactive cleanly.
- **Token Saver Prompt Measurement (`2026-12-13`):** Measured on indexed `subham240/medical-lab-report-assistant` (`top_k=5`, `max_tokens=1024`, `prompt_chars=5,377`, `est_prompt_tokens=1,358` within `max_prompt_cap=3,500`).
- **Mentor Scroll Container Edge Verification (`2026-12-13`):** Verified live Vite `/mentor` layout with a multi-section Markdown fixture (`overflowY='auto'`, `clientHeight=536`, `scrollHeight=3397`, mouse-wheel `scrollTop` `0 -> 900 -> 0`).
- **Playwright Edge E2E (`tests_e2e/run_e2e_audit.py` — `2026-12-12` baseline run):** **20/20 steps PASSED** (`11m18s`), `page_errors: []`, `server_5xx: []`, `unexpected_console_errors_count: 0`, covering Landing through Logout prior to the Issue 17–20 UI updates.

---

## 4. Unresolved / Blocked Tests

- **Live Full-Screen Architecture Visual Browser Verification:** **PAUSED / USER TAKEOVER** — Automated backend `pytest` (**23/23**), TypeScript + Vitest (**11/11** including `computeReadableLayout` 2D grid test), Vite build (**4088** modules), and live `GET /api/architecture/{id}` coordinates (`XS=[0,290,580]`, `YS=[0,125,250,375]`) passed; live browser rendering of `/architecture` was handed over to the user on `[BROWSER_USER_TAKEOVER]`.
