# CodeCraft Testing & Verification Guide

## 1. Automated Backend Suite (`pytest`)

Run the backend test suite from `D:\CodeCraft\backend` in Windows PowerShell:

```powershell
Set-Location D:\CodeCraft\backend
.\.venv\Scripts\python.exe -m pytest -v tests/
```

### Verified Test Coverage (21/21 Passed)

* `tests/test_security_and_auth.py`: SSRF validator, path traversal checks, `.env`/`.pt`/`.joblib`/lockfile exclusions, inline secret redaction, registration, JWT auth, server-side logout revocation, and recovery token reset.
* `tests/test_code_parser_and_analysis.py`: Tree-sitter AST extraction across Python, TSX, Java, and C++ including classes, methods, calls, FastAPI routes, and includes.
* `tests/test_rag_and_nemotron.py`: `4096d` ChromaDB upsert and per-repo filtering, Kimi K3.1 Pro `reasoning_effort` payload (without Bolt E4B `chat_template_kwargs`), `tools`/`response_format` helpers, `delta.reasoning_content` suppression, SSE `include_usage` telemetry + `<think>` streaming strip, `503`/`401`/`429` mapping, prompt isolation, and `UserSettings` propagation.
* `tests/test_nemotron_embed_and_migration.py`: Multimodal `nvidia/nemotron-3.5-embed-8b` payloads (`text`, `image`, `text_image`), text-only `query` guard, reversed `index` alignment, Pillow validation and LANCZOS resizing (`1120px`), Markdown heading splitting, collection separation (`codecraft_nemotron_35_embed_8b_v1`), SQLite migration, checkpoint resume, `422` bisect, `ensure_repo_usable`, `/image` security, and `/cancel`.
* `tests/test_api_integration.py` & `tests/test_chat_and_ai_endpoints.py`: User isolation (`404`), `/api/settings` (`nvidia/nemotron-3.5-embed-8b`, `4096`), tree/file/traversal (`400`), SSE streaming chat, explain, improvements diff, docs, and history deletion.

---

## 2. Frontend TypeScript, Unit Tests & Production Build

Run from `D:\CodeCraft\frontend`:

```powershell
Set-Location D:\CodeCraft\frontend
npx tsc --noEmit
npm test
npm run build
```

Verified: `0` TypeScript errors, `7/7` Vitest tests passed, and `vite build` transformed `4,086` modules with zero bundle errors.

---

## 3. Live End-to-End Verification

Verified against live Uvicorn, Vite, ChromaDB, `https://integrate.api.nvidia.com/v1/embeddings` (`nvidia/nemotron-3.5-embed-8b`, `4096d`), and `/v1/chat/completions` (`moonshotai/kimi-k3.1-pro`):
* `/api/health/services`: `Backend API`, `SQLite`, `ChromaDB` (`codecraft_nemotron_35_embed_8b_v1`), `Embedding Service` (`Connected (nvidia/nemotron-3.5-embed-8b, 4096d)`), and `NVIDIA API` (`Connected (moonshotai/kimi-k3.1-pro)`) all report `online`.
* `karpathy/micrograd` live clone and 8B indexing stored `145` text + `2` image vectors (`4096d`), verified semantic code (`micrograd/engine.py`) and doc (`README.md`) retrieval, live Kimi K3.1 Pro Explain (`5,109` chars), Function Explain (`4,454` chars), Flow Summary, DiffEditor improvements, Docs (`2,699` chars), and Mentor streaming SSE (`4,340` chars), completing all 20 Playwright Edge E2E steps (`0` page errors, `0` server 5xx, `0` console errors).
* `subham240/Botpulse_Final` live 8B embedding benchmark completed `100%` (`130` files, `1,300/1,300` `4096d` text chunks stored, `420,556` tokens, `289.55s`, `4.49 chunks/s`, `0` failed).
