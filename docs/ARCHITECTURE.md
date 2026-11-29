# VINXA AI — System Architecture

## 1. High-Level Overview

VINXA AI is a full-stack autonomous meeting intelligence platform built with a decoupled Next.js frontend and FastAPI backend, connected over REST and WebSockets.

```
+-------------------------------------------------------------------+
|                     Frontend (Next.js 15 / React)                 |
|  - Landing, Auth, Dashboard, Live Studio, Decision DNA, Copilot   |
|  - MediaRecorder / Web Audio / Web Speech API + WS Client         |
+---------------------------------+---------------------------------+
                                  | HTTPS (REST) + WSS (WebSocket)
                                  | Headers: Authorization, X-Workspace-Id
+---------------------------------v---------------------------------+
|                     Backend (FastAPI / Python)                    |
|  - RateLimitMiddleware (120 req/min sliding window)               |
|  - Routers: auth, meetings, intelligence, copilot_graph,          |
|             sharing_demo, workspaces                              |
|  - Services: RAG, Contradiction Radar, Demo Seed, Audio Synthesis |
|  - Provider Abstraction: STT (Deepgram/Azure/Demo)                |
|                          LLM (OpenAI/Azure OpenAI/Demo)           |
+---------------------------------+---------------------------------+
                                  | SQLAlchemy ORM
+---------------------------------v---------------------------------+
|           Database: SQLite (Local Dev) / PostgreSQL + pgvector    |
|  - 18+ Tables with Workspace & Project Isolation                  |
+-------------------------------------------------------------------+
```

## 2. Frontend Architecture (`frontend/src/`)

- **App Router (`app/`):**
  - Public: `/`, `/login`, `/signup`, `/forgot-password`, `/reset-password`, `/share/[token]`
  - Authenticated Dashboard (`/dashboard/*`):
    - `/dashboard` — Executive overview & analytics
    - `/dashboard/meetings` & `/dashboard/meetings/[id]` — Live Meeting Studio (WebSocket streaming, latency HUD, audio playback, follow-up generator)
    - `/dashboard/decisions` — Decision DNA, approval workflow, Contradiction Radar
    - `/dashboard/commitments` — PromiseGuard, verification gate, tasks, integrations
    - `/dashboard/compare` — Multi-meeting comparison engine
    - `/dashboard/copilot` — Scoped AI Copilot with focus modes
    - `/dashboard/workspaces` — Multi-workspace management & RBAC
    - `/dashboard/judge-demo` — 10-step hackathon walkthrough
    - `/dashboard/health` — System health & provider status
- **Shared UI & State:**
  - `lib/api.ts`: Centralized `apiRequest()` sending JWT `Authorization` and `X-Workspace-Id` headers.
  - `components/ui/EvidenceModal.tsx`: Reusable transcript evidence & confidence inspector.
  - `components/layout/DashboardShell.tsx`: Sidebar navigation with live workspace switcher.

## 3. Backend Architecture (`backend/app/`)

- **Routers (`api/`):**
  - `auth.py`: Signup, login, demo-login, password reset, profile.
  - `meetings.py`: CRUD, WebSocket `/api/ws/meetings/{id}/transcription`, latency telemetry, deduplication, audio upload/playback, summary generation, meeting comparison, follow-up generation.
  - `intelligence.py`: Decisions (create, approve, reject, history, compare), contradictions, commitments (lifecycle, deadline checks), tasks, risks, questions, integrations.
  - `copilot_graph.py`: Scoped RAG Copilot, dashboard overview, analytics, knowledge graph.
  - `workspaces.py`: Multi-workspace CRUD, email invitations, role updates, member removal.
  - `sharing_demo.py`: Public share links (`/api/shared/{token}`), notifications, `/api/system/health`.
- **AI Provider Abstraction (`services/providers/`):**
  - `llm_provider.py`: `OpenAILLMProvider`, `AzureOpenAILLMProvider`, and `DeterministicDemoAIProvider`. Enforces `_ground_summary_payload()` and `is_ambiguous_statement()` across **all** providers.
  - `stt_provider.py`: `DeepgramSTTProvider`, `AzureSpeechSTTProvider`, and `DemoSTTProvider`.

## 4. Evidence-Grounded AI Pipeline

1. **Audio / Speech Ingestion:** WebSocket receives audio chunks or speech-to-text events, measures end-to-end latency, and deduplicates final segments (`_is_duplicate_segment`).
2. **Summary & Extraction:** LLM generates structured 10-section `MeetingSummaryPayload`.
3. **Evidence Grounding (`_ground_summary_payload`):** Every extracted decision, commitment, action item, question, and risk is matched to its source `TranscriptSegment` (`transcript_segment_id`, `speaker_id`, `timestamp_seconds`, `evidence_excerpt`).
4. **Safety & Trust Gates:**
   - Ambiguous statements (`maybe`, `might`, `not sure`, `tentative`, etc.) are flagged `is_ambiguous=True`, capped at `confidence <= 0.55`, and **never** created as `Approved`.
   - Commitments **cannot** be marked `Completed` without `verified_by_user=True`.

## 5. Security Architecture

- **Authentication:** HS256 JWT tokens (`Authorization: Bearer <token>`), supporting both local auth and Supabase JWT verification.
- **Multi-Workspace Isolation & RBAC:** `get_user_workspace_id()` validates `X-Workspace-Id` against `WorkspaceMember` / `Workspace.owner_id`. `require_workspace_role()` enforces `owner`, `admin`, `member`, `viewer` permissions.
- **Rate Limiting:** `RateLimitMiddleware` limits each client IP to 120 requests/minute.
