# CodeCraft

**AI-Powered GitHub Repository Intelligence Platform**  
*Understand Code. Master Projects. Build Better.*

CodeCraft is an interactive developer mentor and codebase intelligence platform built inside `D:\CodeCraft`. Developers connect public GitHub repositories, inspect syntax-aware AST symbols and dependency graphs, search codebases semantically, audit potential bugs and security risks, generate documentation, and chat with **Moonshot AI Kimi K3.1 Pro** grounded in real source-code citations.

---

## Core Capabilities

* **Safe GitHub Ingestion:** Strict HTTPS GitHub URL validation, SSRF protection, shallow clones with git hooks and symlinks disabled, size/file limits, binary/secret exclusion, and zero execution of cloned repository code.
* **Tree-sitter Code Intelligence:** Syntax-aware AST parsing for Python, JavaScript, TypeScript/TSX, Java, C, C++, HTML, and CSS — extracting functions, classes, methods, parameters, imports, API routes, and call sites with exact 1-based line numbers.
* **NVIDIA Nemotron 3.5 Embed 8B & Multimodal ChromaDB RAG:** Hosted `nvidia/nemotron-3.5-embed-8b` (`4096d`) multimodal embeddings supporting code, Markdown documentation (`target=400`, `max=600`, `overlap=60`), and technical diagrams/screenshots (`PNG`/`JPEG`, `text_image` caption pairing, `longest_edge=1120`) stored in versioned persistent ChromaDB collection `codecraft_nemotron_35_embed_8b_v1` with `repository_id` and modality filtering (`All`, `Code`, `Documentation`, `Images`) plus hybrid semantic + lexical retrieval.
* **Moonshot AI Kimi K3.1 Pro AI Mentor:** Streaming SSE responses (`moonshotai/kimi-k3.1-pro` via NVIDIA NIM), `reasoning_effort` budget control, tool calling & structured JSON support, prompt-injection isolation (`<repository_context type="untrusted_data">`), clickable source citations jumping straight into Monaco Editor, and SQLite conversation persistence.
* **Full Developer Suite:**
  * Dual-theme (Dark & Light) Glassmorphism UI
  * Authentication (`/login`, `/signup`, `/forgot-password`) with `bcrypt` hashing and JWT revocation
  * 3-Panel Repository Workspace & Code Explorer (Monaco Editor + cited line highlighting)
  * Function Explorer, Natural Language Search, and Static Execution Flow (Mermaid sequence diagrams)
  * Bug & Security Analysis (static rules + contextual AI review)
  * Read-only Side-by-Side Code Improvement Advisor (`DiffEditor`)
  * Markdown Documentation Generator & Interactive React Flow Architecture Explorer

---

## Quick Start (Windows PowerShell)

### 1. Configure Backend Environment

```powershell
Set-Location D:\CodeCraft\backend
Copy-Item .env.example .env
```

Edit `D:\CodeCraft\backend\.env` and set your NVIDIA API key:

```env
NVIDIA_API_KEY=nvapi-your-actual-key
NVIDIA_EMBEDDING_API_KEY=   # Optional dedicated key for nvidia/nemotron-3.5-embed-8b
NVIDIA_CHAT_MODEL=moonshotai/kimi-k3.1-pro
NVIDIA_REASONING_EFFORT=low
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
EMBEDDING_PROVIDER=nvidia
EMBEDDING_MODEL=nvidia/nemotron-3.5-embed-8b
EMBEDDING_DIMENSIONS=4096
CHROMA_COLLECTION_NAME=codecraft_nemotron_35_embed_8b_v1
```

### 2. Start Backend Server

```powershell
Set-Location D:\CodeCraft\backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

FastAPI Swagger docs will be available at `http://127.0.0.1:8000/docs`.

### 3. Start Frontend Dev Server

In a second PowerShell terminal:

```powershell
Set-Location D:\CodeCraft\frontend
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## Documentation Index

* [Architecture Overview](docs/architecture.md)
* [API Documentation](docs/api-documentation.md)
* [Setup & Troubleshooting Guide](docs/setup-guide.md)
* [Testing Guide](docs/testing-guide.md)
* [Project Status](PROJECT_STATUS.md)
