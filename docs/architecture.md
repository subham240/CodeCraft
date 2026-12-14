# CodeCraft System Architecture

## High-Level Layers

1. **Presentation Layer (`D:\CodeCraft\frontend`)**
   * React 18, TypeScript, Vite, Tailwind CSS with CSS-variable Dark & Light Glassmorphism tokens (`src/styles/tokens.css`).
   * Monaco Editor (`@monaco-editor/react`) for read-only code inspection, cited line highlighting, and side-by-side refactoring diffs.
   * React Flow (`@xyflow/react`) for interactive module/file/database dependency visualization.
   * Mermaid for statically inferred execution sequence diagrams.

2. **API & Security Layer (`D:\CodeCraft\backend\app\api`, `app\core`)**
   * FastAPI + Pydantic v2 request/response schemas.
   * `bcrypt` password hashing, JWT Bearer auth with server-side `RevokedToken` logout, `slowapi` rate limiting, strict CORS, and secret redaction log filters.
   * Ownership verification (`get_owned_repo`) on every repository endpoint.

3. **Code Intelligence & RAG Pipeline (`D:\CodeCraft\backend\app\services`)**
   * `github_service.py` + `url_validator.py` + `git_helpers.py`: Validates `https://github.com/<owner>/<repo>`, resolves DNS to block private/loopback IPs (SSRF prevention), shallow-clones with hooks/symlinks disabled, strips `.git`, and excludes secrets/binaries.
   * `code_parser.py` + `tokenizer.py`: Tree-sitter AST parsing across Python, JS, TS/TSX, Java, C, C++, HTML, and CSS with token-aware logical chunking (`target=400`, `max=600`, `overlap=60`, `min=80`), full source preservation, parent symbol attribution, and SHA-256 content hashes.
   * `embedding_service.py` + `vector_service.py`: Hosted NVIDIA Nemotron 3.5 Embed 8B (`nvidia/nemotron-3.5-embed-8b`, `POST /embeddings`, multimodal `text`, `image`, and `text_image` with `input_type=passage|query`, `4096d` vectors, bounded batches of `16` / `4` images with `truncate=NONE`, `longest_edge=1120`, and exponential retry) feeding versioned persistent ChromaDB collection `codecraft_nemotron_35_embed_8b_v1` (`D:\CodeCraft\data\chroma`) tagged by `repository_id`, `source_type`, `modality`, `parent_symbol`, `commit_sha`, and `content_hash`.
   * `retrieval_service.py` + `rag_service.py`: Combines ChromaDB semantic similarity with SQLite lexical/symbol matching, deduplicates overlapping line windows, enforces `MAX_CONTEXT_CHARS`, wraps retrieved code as untrusted data, and verifies every returned citation against indexed files.
   * `llm_service.py`: OpenAI-compatible async HTTPX client targeting `https://integrate.api.nvidia.com/v1/chat/completions` (`moonshotai/kimi-k3.1-pro`) with SSE streaming, `reasoning_effort` control, tool calling, structured JSON output, token-usage tracking, and retry/error handling.

4. **Persistence (`D:\CodeCraft\data`)**
   * `D:\CodeCraft\data\sqlite\codecraft.db`: Users, repositories, indexing progress, files, AST symbols, conversations, messages, bug findings, activity logs, and user settings (SQLite WAL mode; modular SQLAlchemy setup for future PostgreSQL migration).
   * `D:\CodeCraft\data\chroma\`: Persistent ChromaDB vector store.
   * `D:\CodeCraft\data\repositories\`: Isolated shallow-cloned repository directories (never executed).
