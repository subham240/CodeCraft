# CodeCraft REST API Documentation

Base URL (local development): `http://127.0.0.1:8000`  
Interactive Swagger UI: `http://127.0.0.1:8000/docs`

All endpoints except `/api/health`, `/api/health/services`, and `/api/auth/*` (register, login, forgot, reset) require `Authorization: Bearer <access_token>`.

## Authentication
* `POST /api/auth/register`: Create user account and default settings
* `POST /api/auth/login`: Authenticate and issue JWT access token
* `POST /api/auth/logout`: Revoke active JWT token
* `GET /api/auth/me`: Fetch current user profile
* `PUT /api/auth/profile`: Update full name
* `POST /api/auth/change-password`: Update password
* `POST /api/auth/forgot-password`: Generate expiring recovery token
* `POST /api/auth/reset-password`: Reset password using recovery token

## Repositories & Dashboard
* `GET /api/repositories/dashboard/summary`: Real KPI totals, 7-day activity series, pipeline stage counts, and recent activity
* `POST /api/repositories/connect`: Validate public GitHub URL, check accessibility and size, and queue background indexing
* `GET /api/repositories`: List user's connected repositories
* `GET /api/repositories/{repo_id}`: Fetch repository details
* `POST /api/repositories/{repo_id}/index`: Trigger or resume incremental re-indexing background job
* `POST /api/repositories/{repo_id}/cancel`: Safely cancel active indexing while preserving completed checkpoints
* `GET /api/repositories/{repo_id}/status`: Poll live indexing progress, chunk/vector counts, API errors, and duration (`queued -> cloning -> parsing -> embedding -> indexing -> completed | cancelled | failed`)
* `DELETE /api/repositories/{repo_id}`: Remove repository files, SQLite records, and ChromaDB embeddings

## Exploration
* `GET /api/repositories/{repo_id}/tree`: Nested file tree
* `GET /api/repositories/{repo_id}/files`: Flat list of indexed files with language and category metadata
* `GET /api/repositories/{repo_id}/file?path=...`: Read-only file content, symbols, imports, and related files (path-traversal protected)
* `GET /api/repositories/{repo_id}/image?path=...`: Authenticated preview stream for indexed repository PNG/JPEG assets
* `GET /api/repositories/{repo_id}/statistics`: Repository language, framework, database, route, and symbol counts

## AI Mentor & Analysis
* `POST /api/chat/{repo_id}`: Repository-grounded RAG chat (`stream: true` returns SSE `meta`, `token`, `done`, `error` frames)
* `GET /api/chat/history/{repo_id}`: Retrieve persisted conversations and messages
* `DELETE /api/chat/history/{repo_id}`: Clear all or a specific conversation
* `POST /api/explain/{repo_id}`: Explain a file or symbol using source code and static callers
* `POST /api/search/{repo_id}`: Hybrid semantic (NVIDIA Nemotron 3.5 Embed 8B + ChromaDB) and lexical search with `source_filter` (`all`, `code`, `documentation`, `images`)
* `GET /api/functions/{repo_id}`: Filterable list of extracted symbols with call and caller metadata
* `POST /api/execution-flow/{repo_id}`: Statically inferred entry points, call paths, Mermaid sequence diagram, and AI summary
* `POST /api/bugs/analyze/{repo_id}`: Run static rule scan plus contextual Kimi K3.1 Pro review
* `GET /api/bugs/{repo_id}/findings`: Retrieve saved bug findings
* `POST /api/improvements/{repo_id}`: Read-only side-by-side refactoring suggestions
* `POST /api/documentation/{repo_id}`: Generate editable Markdown documentation
* `GET /api/architecture/{repo_id}`: File, module, and database React Flow graph

## Settings & Health
* `GET /api/settings` / `PUT /api/settings`: Manage non-secret user preferences and model/retrieval parameters
* `GET /api/health`: Basic liveness check
* `GET /api/health/services`: Live checks for Backend API, SQLite, ChromaDB, Embedding Service, and NVIDIA API
