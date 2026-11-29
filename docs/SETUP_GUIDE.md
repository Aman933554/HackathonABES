# VINXA AI — Setup Guide

## Prerequisites
- **Python:** 3.11+
- **Node.js:** 18+ (with `npm`)
- **Git**

---

## 1. Backend Setup

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

Create `.env` in `backend/` (optional — runs in **Local Demo Mode** out of the box with zero API keys):

| Variable | Description | Default |
|---|---|---|
| `DATABASE_URL` | SQLite or PostgreSQL connection string | `sqlite:///./vinxa.db` |
| `JWT_SECRET` | Secret key for signing local JWTs | dev default |
| `FRONTEND_URL` | Allowed CORS origin & share link base | `http://localhost:3000` |
| `OPENAI_API_KEY` | OpenAI-compatible API key (optional) | `""` (Demo AI) |
| `OPENAI_BASE_URL` | OpenAI-compatible base URL | `https://api.openai.com/v1` |
| `OPENAI_MODEL` | LLM model name | `gpt-4o-mini` |
| `AZURE_OPENAI_ENDPOINT` | Azure OpenAI endpoint (optional) | `""` |
| `AZURE_OPENAI_API_KEY` | Azure OpenAI key (optional) | `""` |
| `DEEPGRAM_API_KEY` | Deepgram STT key (optional) | `""` (Demo STT) |
| `AZURE_SPEECH_KEY` | Azure AI Speech key (optional) | `""` |
| `SUPABASE_JWT_SECRET` | Supabase JWT secret for prod auth (optional) | `""` |

Start the backend server:

```powershell
.venv\Scripts\python -m uvicorn app.main:app --reload --port 8000
```

API docs are available at `http://localhost:8000/docs`.

---

## 2. Frontend Setup

```powershell
cd frontend
npm install
```

Create `.env.local` in `frontend/` if needed:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

Start the frontend development server:

```powershell
npm run dev
```

Open `http://localhost:3000` in Chrome or Edge.

---

## 3. Running Tests

```powershell
cd backend
.venv\Scripts\python -m pytest tests/ -v
```

---

## 4. Demo Mode Behavior

When no external STT/LLM API keys are configured:
- `DeterministicDemoAIProvider` and `DemoSTTProvider` activate automatically.
- All demo meetings and transcripts are clearly labeled with `is_demo = true` badges.
- **Instant Demo Login** seeds two realistic meetings with contradictions, commitments, risks, and audio playback support.
