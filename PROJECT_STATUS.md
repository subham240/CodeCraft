# CodeCraft Project Status

**Project Root:** `D:\CodeCraft`  
**Stack:** React `18.3.1` + TypeScript `5.7.2` + Vite `7.3.8` + Tailwind CSS + Framer Motion + Monaco Editor + React Flow | FastAPI `0.115.12` + SQLAlchemy (SQLite WAL) + Tree-sitter `0.25.x` + Pillow `13.0.0` + ChromaDB `1.0.21` (`4096d`) + NVIDIA Nemotron 3.5 Embed 8B + Moonshot AI Kimi K3.1 Pro (NVIDIA NIM)

---

## Working Features (Tested & Verified End-to-End)
- **Authentication & Access Control:** Registration, login, logout with server-side JWT `jti` revocation, profile update, password change, forgot/reset password, and per-user repository ownership enforcement (`pytest` + live Edge E2E verified).
- **Safe GitHub Ingestion, AST/Markdown Chunking & Image Filtering:** SSRF-guarded URL validation, shallow clone capturing `commit_sha` (`hooksPath=NUL`, `symlinks=false`), secret/binary/ML-weight/lockfile/bulk-data exclusions, inline secret redaction, Tree-sitter AST parsing (`9` languages), fenced-code-safe Markdown heading splitting (`target=400`, `max=600`, `overlap=60`, `min=80`, zero silent truncation), and Pillow image discovery (`PNG`/`JPEG` validation, icon/noise/duplicate filtering, `1120px` longest-edge resize, Markdown caption pairing).
- **Hosted NVIDIA Nemotron 3.5 Embed 8B (`4096d`) & Multimodal RAG:** Centralized [embedding_service.py](file:///D:/CodeCraft/backend/app/services/embedding_service.py) targeting `POST https://integrate.api.nvidia.com/v1/embeddings` (`nvidia/nemotron-3.5-embed-8b`, `4096d`) with `text`/`image`/`text_image` (`passage`) and text-only `query`, `"truncate": "NONE"`, `"longest_edge": 1120`, bounded batching (`16` text / `4` images), concurrency (`2`), `Retry-After` + exponential jitter backoff, recursive `422` isolation, checkpoint resume, `/cancel`, unchanged skip, and isolated ChromaDB collection `codecraft_nemotron_35_embed_8b_v1` (preserving prior `codecraft_nemotron_embed_1b_v1` `1,236` vectors in `D:\CodeCraft\data\chroma` intact for rollback).
- **Moonshot AI Kimi K3.1 Pro Primary Chat & Reasoning LLM:** Centralized [llm_service.py](file:///D:/CodeCraft/backend/app/services/llm_service.py) targeting `POST https://integrate.api.nvidia.com/v1/chat/completions` (`NVIDIA_CHAT_MODEL=moonshotai/kimi-k3.1-pro`) with OpenAI-compatible payloads, Token Saver caps (`NVIDIA_MAX_TOKENS=1024`, `NVIDIA_MAX_TOKENS_CAP=2048`, `NVIDIA_MAX_PROMPT_TOKENS=3500`, `NVIDIA_SESSION_TOKEN_BUDGET=100000`, `RETRIEVAL_TOP_K=5`, `MAX_CONTEXT_CHARS=7500`), configurable `reasoning_effort` (`none`, `low`, `medium`, `high`, `max`), SSE streaming (`stream_options.include_usage=True`, clean `delta.reasoning_content` suppression + `<think>` guard), tool/function calling (`tools`, `tool_choice`), structured JSON (`response_format`), token-usage telemetry, and bounded transient recovery while preserving `nemotron_service.py` as a clean alias shim and keeping `nvidia/nemotron-3.5-embed-8b` untouched.
- **Black & Warm Orange/Terracotta UI/UX System (Landing + Full-Screen Dashboard & Architecture):** Dedicated public landing page (`/`) featuring minimal top navigation, architectural grid, illuminated orange curved arc, authentic capabilities row, realistic product workspace preview, 8 feature cards, 3-step workflow, and clean footer without fake statistics or reviews. Authenticated workspace renders every opened dashboard tab full-width/full-screen (`w-full`, viewport-filling IDE panes, compact `h-12` top header, and 1-click **Full Screen** focus mode toggling sidebar visibility cleanly), a **single full-screen Architecture Canvas** (`/architecture` with balanced 2D layered grid layout, auto-fit `ResizeObserver`, dark/light themed React Flow controls, and optional slide-over drawers closed by default), alongside a dedicated **API Usage & Token Limits** section and write-only **Direct NVIDIA API Key Integration** (`PUT /api/settings/api-key`) (`pytest 23/23`, `Vitest 11/11`, `vite build 4088 modules`).

## External / Credential Verification Status
- **NVIDIA NIM Live Integration:** `NVIDIA_API_KEY` and `NVIDIA_EMBEDDING_API_KEY` are stored exclusively in gitignored `D:\CodeCraft\backend\.env` (backups at `D:\CodeCraft\backend\.env.bak` and `D:\CodeCraft\backend\.env.pre_kimi.bak`) and in encrypted Vercel project environment variables (`prj_QIMiYPCFpxWCz5UmAIUe8r3Zxeiv`), and can also be updated or verified live from Dashboard/Settings via write-only `PUT /api/settings/api-key` (masked `nvapi-••••` previews only; raw secrets are never returned). Live `/api/health/services` probes confirm `Backend API`, `SQLite`, `ChromaDB` (`codecraft_nemotron_35_embed_8b_v1`), `Embedding Service` (`nvidia/nemotron-3.5-embed-8b, 4096d`), and `NVIDIA API` (`moonshotai/kimi-k3.1-pro`) are `online` both locally and on Vercel.
- **Production Vercel Deployment (`Vercel Services` Beta):** Deployed to `https://codecraft-orcin.vercel.app` (`dpl_FdYiqTeuF6mPht2Ga3meodg5RcF4`, inspector: `https://vercel.com/subhams-projects-3d0bd9b5/codecraft/FdYiqTeuF6mPht2Ga3meodg5RcF4`) via [vercel.json](file:///D:/CodeCraft/vercel.json) (`frontend/` Vite + `backend/` FastAPI). Vercel Deployment Protection (`vercel_authentication`) is active for `.vercel.app` team access.

## Remaining Risks & Operational Notes
- **Serverless Storage Persistence on Vercel:** On Vercel serverless containers (`IS_VERCEL=True`), mutable SQLite, ChromaDB, and downloaded repository files default to `/tmp/codecraft_data` because `/var/task` is read-only. Data written during runtime on Vercel persists per warm instance rather than permanently across cold starts (attach an external Postgres `DATABASE_URL` or stateful container host for permanent cloud database persistence; local dev uses persistent `D:\CodeCraft\data`).
- **Hosted NIM Content-Safety Filtering & Rate Limits:** Remote `/embeddings` calls on payload-heavy files or upstream safety screening transients are isolated per batch/item (`_embed_batch_with_isolation`) without discarding clean vectors and can be resumed via checkpoints.
- **Static Analysis Scope:** Execution Flow and Bug Analysis use deterministic AST/pattern heuristics without executing repository code (`statically_inferred`); code improvements are strictly read-only.

## How to Start the Application (Windows PowerShell)

1. Ensure `NVIDIA_API_KEY` (and optional `NVIDIA_EMBEDDING_API_KEY`) is configured in `D:\CodeCraft\backend\.env`.
2. **Backend (Terminal 1):**
   ```powershell
   Set-Location D:\CodeCraft\backend
   D:\CodeCraft\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
   ```
3. **Frontend (Terminal 2):**
   ```powershell
   Set-Location D:\CodeCraft\frontend
   npm run dev
   ```
4. Open `http://localhost:5173` (Swagger API docs: `http://127.0.0.1:8000/docs`).
