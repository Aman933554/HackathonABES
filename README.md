# VINXA AI – Autonomous Meeting Intelligence Platform

> *"Don't Just Record Meetings. Remember Every Decision. Track Every Promise. Drive Every Action."*

VINXA AI is a full-stack SaaS meeting intelligence platform that captures live audio (microphone, browser tab audio, or guided demo stream), streams real-time transcripts over WebSockets, tracks cross-meeting decisions (**Decision DNA**), detects conflicts (**Contradiction Radar**), verifies commitments (**PromiseGuard AI**), surfaces unanswered questions (**Silent Intelligence**), predicts project risks (**Meeting Risk Predictor**), visualizes relationships (**Decision Knowledge Graph**), and answers cross-meeting questions via a grounded **RAG AI Copilot**.

---

## Architecture

```
HackathonABES/
├── frontend/                   # Next.js 15 App Router, TypeScript, Tailwind, Framer Motion, Recharts, React Flow
├── backend/                    # Python FastAPI, WebSockets, SQLAlchemy, Pydantic v2, Provider Abstractions
├── supabase/migrations/        # 18-table PostgreSQL + pgvector + Row Level Security (RLS) SQL migrations
├── docker-compose.yml          # PostgreSQL (pgvector) + FastAPI + Next.js
└── .env.example                # Environment variable reference
```

### AI & Speech Provider Abstraction
VINXA AI reads API credentials strictly from environment variables (never hardcoded or exposed to frontend):
- **Speech-to-Text (`STT_PROVIDER`)**: `deepgram` (`DEEPGRAM_API_KEY`), `azure` (`AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`), or `demo` (clearly labeled Demo Simulation + Browser Web Speech Assist when keys are unset).
- **LLM & Embeddings (`LLM_PROVIDER`)**: `openai` (OpenAI-compatible `OPENAI_API_KEY`, `OPENAI_BASE_URL`), `azure_openai` (`AZURE_OPENAI_*`), or `demo` (deterministic grounded NLP intelligence operating strictly on stored transcripts).

---

## Quick Start (Local Development — Zero External Keys Needed)

### 1. Start the Backend (FastAPI)
```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip.exe install -r requirements.txt
.venv\Scripts\uvicorn.exe app.main:app --reload --port 8000
```
- Uses `vinxa_local.db` (SQLite) automatically when `DATABASE_URL` is blank.
- Automatically seeds the Hackathon Demo account (`demo@vinxa.ai` / `VinxaDemo2026!`) and the **Meeting 1 → Meeting 2** demo scenario.
- Swagger API Docs available at `http://localhost:8000/docs`.

### 2. Start the Frontend (Next.js)
```powershell
cd frontend
npm install
npm run dev
```
- Open `http://localhost:3000` in Chrome or Edge.
- Click **"Explore Demo"** on the landing page (or **"Explore Interactive Demo Workspace"** on `/login`) to launch the guided hackathon tour immediately.

---

## Production Setup (Supabase + PostgreSQL + pgvector)

1. Run [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql) in your Supabase SQL Editor. This creates all **18 tables**, `pgvector` HNSW index, `match_transcript_segments` RPC, `updated_at` triggers, and **Row Level Security (RLS)** policies.
2. Copy `.env.example` to `backend/.env` and `frontend/.env.local` and populate:
   - `DATABASE_URL` (Supabase Postgres URI)
   - `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_JWT_SECRET`
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - Optional AI keys: `DEEPGRAM_API_KEY` or `AZURE_SPEECH_KEY`, `OPENAI_API_KEY` or `AZURE_OPENAI_API_KEY`

### Deployment
- **Frontend**: Deploy `frontend/` to **Vercel** (`NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL`, `NEXT_PUBLIC_SUPABASE_*`).
- **Backend**: Deploy `backend/` to **Render** or **Azure Container Apps** using `backend/Dockerfile`.
- **Database & Auth**: **Supabase**.

---

## Key API Endpoints

| Domain | Endpoints |
| --- | --- |
| **Auth & Profile** | `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/demo-login`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `GET /api/auth/me`, `PATCH /api/profile` |
| **Meetings & Recording** | `POST /api/meetings`, `GET /api/meetings`, `GET /api/meetings/{id}`, `PATCH /api/meetings/{id}`, `DELETE /api/meetings/{id}`, `POST /api/meetings/{id}/recording/start`, `POST /api/meetings/{id}/recording/stop`, `WS /api/ws/meetings/{id}/transcription` |
| **AI Summary & Highlights** | `POST /api/meetings/{id}/generate-summary`, `PATCH /api/meetings/{id}/speakers`, `POST /api/meetings/{id}/highlights`, `GET /api/meetings/{id}/export` |
| **Decision DNA & Radar** | `POST /api/decisions`, `GET /api/decisions/timeline`, `POST /api/decisions/compare`, `GET /api/contradictions`, `POST /api/contradictions/{id}/resolve` |
| **PromiseGuard & Tasks** | `GET /api/commitments`, `PATCH /api/commitments/{id}`, `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/{id}`, `POST /api/tasks/{id}/sync` |
| **Questions & Risks** | `GET /api/questions`, `PATCH /api/questions/{id}`, `GET /api/risks`, `PATCH /api/risks/{id}` |
| **Copilot, Graph & Analytics** | `POST /api/copilot/chat`, `GET /api/graph`, `GET /api/analytics`, `GET /api/dashboard/overview`, `GET /api/search` |
| **Sharing & Notifications** | `POST /api/meetings/{id}/share`, `GET /api/shared/{token}`, `DELETE /api/shared/{token}`, `GET /api/notifications`, `POST /api/demo/seed` |

---

## Running Automated Tests

```powershell
# Backend REST + WebSocket integration tests
backend\.venv\Scripts\pytest.exe backend\tests\test_api.py -v

# Frontend production TypeScript build
cd frontend && npm run build
```
