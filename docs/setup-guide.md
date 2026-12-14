# CodeCraft Setup & Troubleshooting Guide (Windows PowerShell)

## Prerequisites

* Windows 10/11 on `D:\CodeCraft`
* Python `3.12` (managed inside `D:\CodeCraft\backend\.venv`)
* Node.js `v22+` and `npm`
* Git for Windows (`git`)
* An NVIDIA Build API Key for `moonshotai/kimi-k3.1-pro` and `nvidia/nemotron-3.5-embed-8b`

---

## Environment Configuration

1. Copy the example configuration files:

```powershell
Copy-Item D:\CodeCraft\backend\.env.example D:\CodeCraft\backend\.env
Copy-Item D:\CodeCraft\frontend\.env.example D:\CodeCraft\frontend\.env
```

2. Edit `D:\CodeCraft\backend\.env` and replace `your_nvidia_api_key` with your real NVIDIA key:

```env
NVIDIA_API_KEY=nvapi-...
NVIDIA_EMBEDDING_API_KEY=   # Optional override; defaults to NVIDIA_API_KEY if empty
NVIDIA_CHAT_MODEL=moonshotai/kimi-k3.1-pro
NVIDIA_REASONING_EFFORT=low
NVIDIA_BASE_URL=https://integrate.api.nvidia.com/v1
EMBEDDING_PROVIDER=nvidia
EMBEDDING_MODEL=nvidia/nemotron-3.5-embed-8b
EMBEDDING_DIMENSIONS=4096
CHROMA_COLLECTION_NAME=codecraft_nemotron_35_embed_8b_v1
```

> **Security Note:** Never place `NVIDIA_API_KEY` inside `frontend/.env` or any React component.

---

## Running Locally

### Terminal 1: Backend (FastAPI)

```powershell
Set-Location D:\CodeCraft\backend
.\.venv\Scripts\Activate.ps1
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### Terminal 2: Frontend (Vite + React)

```powershell
Set-Location D:\CodeCraft\frontend
npm run dev
```

Visit `http://localhost:5173`.

---

## Troubleshooting

* **Git clone fails (`403` or unreachable):** Confirm the repository is public (`https://github.com/<owner>/<repo>`) and verify outbound Git HTTPS access.
* **NVIDIA API returns `401` / `503`:** Confirm `NVIDIA_API_KEY` is valid inside `D:\CodeCraft\backend\.env` and restart Uvicorn so updated environment settings load.
* **Empty code tree:** Repositories exceeding configured size/file limits (`MAX_REPO_SIZE_MB=250`, `MAX_REPO_FILES=1500`) or containing only unsupported binary assets are filtered automatically.
