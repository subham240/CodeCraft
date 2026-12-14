# CodeCraft — Complete Project Audit

**Audit Date:** 2026-12-11  
**Project Root:** `D:\CodeCraft`  
**Product Name:** CodeCraft — AI-Powered GitHub Repository Intelligence Platform  

---

## 1. Architecture Overview

CodeCraft uses a separated client-server architecture rooted strictly inside `D:\CodeCraft`:

- **Frontend (`D:\CodeCraft\frontend`)**: React `18.3.1` + TypeScript `5.7.2` + Vite `7.3.8` SPA with Tailwind CSS `3.4.16`, Framer Motion `11.15.0`, Monaco Editor (`@monaco-editor/react`), React Flow (`@xyflow/react` `12.3.5`), Mermaid (`11.4.1`), React Router `7.0.2`, and Axios (`1.7.9`). Route pages are code-split via `React.lazy` and `Suspense`, wrapped globally in `<MotionConfig reducedMotion="user">`.
- **Backend (`D:\CodeCraft\backend`)**: FastAPI `0.115.12` + Uvicorn `0.34.x` + Pydantic v2 + SQLAlchemy `2.1.10` (`PRAGMA foreign_keys=ON`, WAL mode for SQLite + idempotent column migrations + `IndexedChunkCheckpoint`) + `slowapi` rate limiting + `bcrypt` password hashing + `PyJWT` (`HS256`) with server-side `RevokedToken` enforcement.
- **Code Intelligence & Multimodal RAG Pipeline**:
  - **Ingestion & Security**: Strict HTTPS `github.com` URL validation with DNS resolution SSRF blocking (including NAT64 IPv6 unwrapping), shallow `git clone --depth 1` (`commit_sha` recorded prior to stripping `.git`) with `core.hooksPath=NUL`, `core.symlinks=false`, `submodule.recurse=false`, `protocol.file.allow=never`, path traversal checks, lockfile/bulk-data/secret/binary exclusions (`secret_filter.py`), and inline secret redaction.
  - **AST, Documentation & Multimodal Image Processing**:
    - [code_parser.py](file:///D:/CodeCraft/backend/app/services/code_parser.py) + `tokenizer.py`: Tree-sitter `0.25.x` grammars (`c`, `cpp`, `css`, `html`, `java`, `javascript`, `python`, `tsx`, `typescript`), fenced-code-safe Markdown heading splitting, and token-aware logical chunking (`target=400`, `max=600`, `overlap=60`, `min=80`, zero silent truncation, `source_type="code"|"documentation"|"config"`).
    - [image_processor.py](file:///D:/CodeCraft/backend/app/services/image_processor.py): Selective PNG/JPEG discovery (`classify_image_asset`), Pillow `verify()` + decompression-bomb cap, icon/favicon/tiny noise exclusion, SHA-256 deduplication, LANCZOS resize to `IMAGE_LONGEST_EDGE=1120` (cap `1540`), base64 data URL generation, and Markdown caption pairing into `text_image` vs standalone `image` items.
  - **Hosted Multimodal Embeddings & Versioned Vector Store**:
    - Centralized [embedding_service.py](file:///D:/CodeCraft/backend/app/services/embedding_service.py) calling `POST https://integrate.api.nvidia.com/v1/embeddings` (`nvidia/nemotron-3.5-embed-8b`, `4096` dimensions) supporting `passage` (`text`, `image`, `text_image` via `f'{text}\n<img src="{data_url}" />'`) and text-only `query` inputs (`400` rejection on non-text queries), `"truncate": "NONE"` for pure text, `"longest_edge": 1120` for image batches, bounded batching (`16` text, `4` images), bounded concurrency (`2`), exponential jitter + `Retry-After` retry, strict `index` alignment, and recursive `400/413/422` batch bisection isolation.
    - Persistent ChromaDB collection `codecraft_nemotron_35_embed_8b_v1` (`4096d`) inside [vector_service.py](file:///D:/CodeCraft/backend/app/services/vector_service.py), preserving legacy `codecraft_nemotron_embed_1b_v1` (`1,236` vectors) intact for safe rollback until confirmed.
  - **Chat LLM Service**: Reusable async OpenAI-compatible HTTPX client (`NemotronService`) targeting `https://integrate.api.nvidia.com/v1/chat/completions` with `nvidia/nemotron-3.5-bolt-e4b`, supporting `temperature`, `max_tokens`, `chat_template_kwargs.enable_thinking`, SSE streaming, retries, and prompt-injection isolation (`<repository_context type="untrusted_data">`).

---

## 2. Migration Audit: Old Pipeline Removed vs. New 8B Pipeline Implemented

- **Removed / Replaced:** Removed active NVIDIA Embed 1B (`nvidia/nemotron-3.5-embed-1b`, `2048d`) client logic, `2048d` test/config defaults, stale docs/UI references, and confirmed `sentence-transformers` / `torch` remain completely uninstalled. Only intentional rollback reference `CHROMA_PREVIOUS_COLLECTION_NAME = "codecraft_nemotron_embed_1b_v1"` in [config.py](file:///D:/CodeCraft/backend/app/core/config.py) remains preserved for collection rollback inventory.
- **Added / Updated Files:**
  - **Backend Core & Data:** [config.py](file:///D:/CodeCraft/backend/app/core/config.py), [.env.example](file:///D:/CodeCraft/backend/.env.example), [requirements.txt](file:///D:/CodeCraft/backend/requirements.txt), [repository.py (model)](file:///D:/CodeCraft/backend/app/models/repository.py), [init_db.py](file:///D:/CodeCraft/backend/app/database/init_db.py), [repository.py (schema)](file:///D:/CodeCraft/backend/app/schemas/repository.py), [analysis.py (schema)](file:///D:/CodeCraft/backend/app/schemas/analysis.py).
  - **Backend Services & API:** [secret_filter.py](file:///D:/CodeCraft/backend/app/utils/secret_filter.py), [code_parser.py](file:///D:/CodeCraft/backend/app/services/code_parser.py), [image_processor.py](file:///D:/CodeCraft/backend/app/services/image_processor.py), [embedding_service.py](file:///D:/CodeCraft/backend/app/services/embedding_service.py), [vector_service.py](file:///D:/CodeCraft/backend/app/services/vector_service.py), [repository_analyzer.py](file:///D:/CodeCraft/backend/app/services/repository_analyzer.py), [retrieval_service.py](file:///D:/CodeCraft/backend/app/services/retrieval_service.py), [rag_service.py](file:///D:/CodeCraft/backend/app/services/rag_service.py), [repositories.py (api)](file:///D:/CodeCraft/backend/app/api/repositories.py), [explorer.py (api)](file:///D:/CodeCraft/backend/app/api/explorer.py), [analysis.py (api)](file:///D:/CodeCraft/backend/app/api/analysis.py), [chat.py (api)](file:///D:/CodeCraft/backend/app/api/chat.py), [system.py (api)](file:///D:/CodeCraft/backend/app/api/system.py).
  - **Frontend:** [types/index.ts](file:///D:/CodeCraft/frontend/src/types/index.ts), [analysisServices.ts](file:///D:/CodeCraft/frontend/src/services/analysisServices.ts), [explorerService.ts](file:///D:/CodeCraft/frontend/src/services/explorerService.ts), [IndexingVisualizer.tsx](file:///D:/CodeCraft/frontend/src/components/motion/IndexingVisualizer.tsx), [RepositoryCard.tsx](file:///D:/CodeCraft/frontend/src/components/repositories/RepositoryCard.tsx), [RepoImagePreview.tsx](file:///D:/CodeCraft/frontend/src/components/workspace/RepoImagePreview.tsx), [SearchPage.tsx](file:///D:/CodeCraft/frontend/src/pages/SearchPage.tsx), [WorkspacePage.tsx](file:///D:/CodeCraft/frontend/src/pages/WorkspacePage.tsx), [DashboardPage.tsx](file:///D:/CodeCraft/frontend/src/pages/DashboardPage.tsx), and partial-index usability (`isRepoUsable`) across all workspace/mentor/analysis pages.
  - **Tests & Docs:** Updated all 5 backend test modules + [codecraft.test.tsx](file:///D:/CodeCraft/frontend/src/tests/codecraft.test.tsx), [run_e2e_audit.py](file:///D:/CodeCraft/tests_e2e/run_e2e_audit.py), [README.md](file:///D:/CodeCraft/README.md), [architecture.md](file:///D:/CodeCraft/docs/architecture.md), [setup-guide.md](file:///D:/CodeCraft/docs/setup-guide.md), and [testing-guide.md](file:///D:/CodeCraft/docs/testing-guide.md).

---

## 3. Environment, Dependencies & Security Verification

- **Python (`D:\CodeCraft\backend\.venv`):** Python `3.12.15`; added `pillow>=10.0.0` (`pillow 13.0.0`); retained `fastapi`, `uvicorn`, `sqlalchemy`, `chromadb`, `httpx`, `tokenizers`, `tree-sitter*`, `slowapi`, `bcrypt`, `pyjwt`. `pip check`: **`No broken requirements found.`**
- **Configuration (`D:\CodeCraft\backend\.env`):** `NVIDIA_API_KEY`, `NVIDIA_EMBEDDING_API_KEY`, `EMBEDDING_PROVIDER=nvidia`, `EMBEDDING_MODEL=nvidia/nemotron-3.5-embed-8b`, `EMBEDDING_DIMENSIONS=4096`, `IMAGE_LONGEST_EDGE=1120`, `CHROMA_COLLECTION_NAME=codecraft_nemotron_35_embed_8b_v1` configured exclusively on the backend and never exposed to client code or logs.
- **Frontend (`D:\CodeCraft\frontend`):** Node `v22.23.2`, npm `10.9.8`; `npx tsc --noEmit` (0 errors), `vitest run` (`7/7` passed), `vite build` (`4086` modules, `27.50s`).
