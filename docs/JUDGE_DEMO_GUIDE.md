# VINXA AI — Judge Demo Guide

Welcome to **VINXA AI** (*"Don't Just Record Meetings. Remember Every Decision. Track Every Promise. Drive Every Action."*).

You can evaluate the entire platform in **under 5 minutes** using the built-in **Judge Demo Mode** — no external API keys required.

---

## 10-Step Walkthrough

### Step 1: Open Judge Demo Mode
1. Launch the frontend (`http://localhost:3000`) and click **Get Started** or go to `/login`.
2. Click **Instant Demo Login** (uses `POST /api/auth/demo-login`).
3. In the left sidebar, click **Judge Demo Mode** (`/dashboard/judge-demo`).

### Step 2: Inspect Seeded Intelligence
Demo login automatically seeds two realistic cross-meeting scenarios:
- **Meeting 1:** *Q4 Architecture & Budget Alignment*
- **Meeting 2:** *Sprint 14 Risk & Launch Review*

### Step 3: Explore Dashboard Overview
Navigate to **Overview** (`/dashboard`) to view live metrics computed from the database:
- Total meetings, decisions made, open conflicts, and pending commitments.
- Overdue commitment alerts and risk breakdown.

### Step 4: Live Meeting Studio & Real-Time Performance
Open **Meetings** → select a meeting or create a new one with a template (`Team Meeting`, `Client Meeting`, `Sprint Planning`, etc.).
- **Real-Time Telemetry HUD:** Displays WebSocket status, audio stream status, diarization status, and live end-to-end transcription latency (`last`, `avg`, `p95` ms with a `< 2s` SLA indicator).
- **Audio & Demo Stream:** Test real microphone capture (`getUserMedia`) or run the deterministic demo stream.
- **AI Playback:** Click any transcript segment to jump the synchronized `<audio>` player to that timestamp, filter by speaker, or adjust playback speed (`0.75x`–`2x`).

### Step 5: Evidence-Grounded Extraction
In the meeting's **Evidence & Summary** panel:
- Every extracted **Decision**, **Commitment**, **Risk**, **Question**, and **Action Item** includes a source `transcript_segment_id`, `speaker_id`, timestamp, and confidence score.
- Click **View Evidence** on any item to inspect the exact transcript excerpt in the Evidence Modal.
- **Ambiguity Guard:** Tentative statements (e.g., *"maybe"*, *"not sure"*) are flagged as `is_ambiguous = true` and are **never** auto-approved.

### Step 6: Decision DNA & Contradiction Radar
Navigate to **Decision DNA** (`/dashboard/decisions`):
- **Contradiction Radar** highlights cross-meeting conflicts (e.g. `₹50,000` vs `₹75,000`, `December 10` vs `December 15`) with side-by-side evidence from both meetings.
- Approve or reject **Proposed** decisions with a reason, and expand the inline **Change History** audit log.

### Step 7: PromiseGuard Commitments
Navigate to **PromiseGuard** (`/dashboard/commitments`):
- Update commitment statuses (`Pending`, `In Progress`, `Delayed`, `Overdue`, `Not Verified`, `Completed`), reassign owners, and run **Check Deadlines**.
- **Verification Gate:** Attempting to mark a commitment `Completed` without explicit user confirmation (`verified_by_user: true`) is blocked by the backend (`HTTP 400`).

### Step 8: Meeting Comparison Engine
Navigate to **Compare Meetings** (`/dashboard/compare`):
- Select both seeded demo meetings and click **Compare**.
- View new decisions, modified decisions (side-by-side diff), unchanged decisions, completed vs. pending commitments, overdue tasks, new risks, and resolved/unresolved questions.

### Step 9: Scoped AI Copilot & Follow-Ups
- **AI Copilot** (`/dashboard/copilot`): Ask questions scoped to a workspace, project, or specific meeting with focus modes (`all`, `decisions`, `commitments`, `risks`, `comparison`). Every answer cites source meetings and timestamps.
- **Follow-Up Generator** (inside any meeting): Generate formatted follow-up emails, meeting minutes, client summaries, or team notifications.

### Step 10: Workspaces & System Health
- **Workspaces** (`/dashboard/workspaces`): Create workspaces, invite members by email, and switch active workspaces via `X-Workspace-Id`.
- **System Health** (`/dashboard/health`): Inspect live operational status across Database, Backend, WebSocket, Speech Provider, LLM Provider, and Vector Search — with zero credentials exposed.
