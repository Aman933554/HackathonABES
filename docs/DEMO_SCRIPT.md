# VINXA AI — 8-Minute Hackathon Demo Script

## 0:00 – 0:30 | Opening & Hook
- **Tagline:** *"Don't Just Record Meetings. Remember Every Decision. Track Every Promise. Drive Every Action."*
- **Problem:** Teams lose 60% of meeting decisions within a week, miss silent contradictions across sprints, and have zero accountability on verbal commitments.
- **Solution:** VINXA AI — an evidence-grounded autonomous meeting intelligence platform.

## 0:30 – 1:30 | Instant Demo Login & Dashboard Tour
- Click **Instant Demo Login** → lands on `/dashboard`.
- Highlight real DB-computed metrics: total meetings, decisions made, open conflicts, overdue commitments.
- Mention **Judge Demo Mode** (`/dashboard/judge-demo`) for self-guided exploration.

## 1:30 – 3:30 | Live Meeting Studio & Real-Time Performance
- Open **Live Meeting Studio** (`/dashboard/meetings/[id]`).
- Point out the **Telemetry HUD**: WebSocket status, diarization status, and live end-to-end latency (`< 2s` target, p95 tracking, duplicate prevention).
- Trigger **Demo Stream** (or live mic) → watch real-time transcript segments appear.
- Click a transcript segment → **AI Meeting Playback** jumps the synchronized `<audio>` player directly to that timestamp; demonstrate speed controls (`1.5x`) and speaker filters.
- Click **View Evidence** on an extracted item → show `transcript_segment_id`, `speaker_id`, confidence %, and ambiguity protection.

## 3:30 – 5:00 | Decision DNA & Contradiction Radar
- Navigate to **Decision DNA** (`/dashboard/decisions`).
- Show **Contradiction Radar** catching `₹50,000` vs `₹75,000` and `December 10` vs `December 15` across two different meetings, with evidence excerpts from both.
- Approve a **Proposed** decision with a reason and expand **Change History** to show the immutable audit trail.

## 5:00 – 6:00 | PromiseGuard Commitments
- Navigate to **PromiseGuard** (`/dashboard/commitments`).
- Demonstrate the **Verification Gate**: trying to mark a commitment `Completed` without confirmation is blocked; confirming via the dialog records the completion with audit history.

## 6:00 – 7:00 | Meeting Comparison Engine
- Navigate to **Compare Meetings** (`/dashboard/compare`).
- Select both demo meetings and click **Compare** → show modified decisions side-by-side, new risks, and pending vs. completed commitments.

## 7:00 – 7:30 | Scoped AI Copilot & Follow-Ups
- Open **AI Copilot** (`/dashboard/copilot`), select focus `decisions` or `risks`, and ask *"Did the project deadline change?"* → show answer grounded with meeting citations and timestamps.

## 7:30 – 8:00 | Closing & Architecture
- Open **System Health** (`/dashboard/health`) to show all 6 subsystems operational.
- Recap stack: Next.js 15, FastAPI, PostgreSQL/pgvector, WebSockets, multi-provider AI abstraction with zero-key deterministic fallback.
