# VINXA AI — API Documentation

Base URL: `http://localhost:8000`
Protected endpoints require `Authorization: Bearer <token>` and optionally `X-Workspace-Id: <workspace_id>`.

---

## 1. Authentication (`/api/auth`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/auth/signup` | No | Create user, profile, and personal workspace |
| `POST` | `/api/auth/login` | No | Authenticate with email & password |
| `POST` | `/api/auth/demo-login` | No | Instant login + seed hackathon demo data |
| `POST` | `/api/auth/forgot-password` | No | Request password reset token |
| `POST` | `/api/auth/reset-password` | No | Reset password using token |
| `GET` | `/api/auth/me` | Yes | Get current user profile |

**Demo Login Response:**
```json
{
  "access_token": "eyJ...",
  "token_type": "bearer",
  "user": { "id": "...", "email": "demo@vinxa.ai", "full_name": "Aarav Sharma", "role": "owner" },
  "workspace_id": "...",
  "mode": "local"
}
```

---

## 2. Meetings & Live Studio (`/api/meetings`, `/api/ws`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/meetings` | Yes | List meetings in active workspace |
| `POST` | `/api/meetings` | Yes | Create meeting (`title`, `recording_source`, `template_type`, `consent_acknowledged`) |
| `GET` | `/api/meetings/{id}` | Yes | Get meeting details, segments, participants, highlights, decisions, commitments, risks |
| `PATCH` | `/api/meetings/{id}` | Yes | Update meeting metadata or template |
| `DELETE` | `/api/meetings/{id}` | Yes | Delete meeting |
| `POST` | `/api/meetings/{id}/recording/start` | Yes | Start recording (`?consent_acknowledged=true`) |
| `POST` | `/api/meetings/{id}/recording/stop` | Yes | Stop recording (`?duration_seconds=N`) |
| `POST` | `/api/meetings/{id}/segments` | Yes | Add transcript segment manually |
| `PATCH` | `/api/meetings/{id}/speakers` | Yes | Rename speaker label |
| `POST` | `/api/meetings/{id}/highlights` | Yes | Pin a meeting highlight |
| `POST` | `/api/meetings/{id}/audio` | Yes | Upload recorded audio blob |
| `GET` | `/api/meetings/{id}/audio` | Token | Stream audio for playback (supports `?token=` query param) |
| `POST` | `/api/meetings/{id}/generate-summary` | Yes | Generate evidence-grounded 10-section AI summary |
| `POST` | `/api/meetings/{id}/generate-followup` | Yes | Generate follow-up (`email`, `minutes`, `client_summary`, `project_update`, `team_notification`) |
| `POST` | `/api/meetings/compare` | Yes | Compare 2–6 meetings (`{"meeting_ids": [...]}`) |
| `GET` | `/api/meetings/{id}/export` | Yes | Export meeting notes |
| `WS` | `/api/ws/meetings/{id}/transcription?token=` | Token | Real-time transcription, latency telemetry, deduplication, demo stream |

**Comparison Request / Response:**
```json
// POST /api/meetings/compare
{ "meeting_ids": ["id1", "id2"] }
```
Returns `meetings`, `new_decisions`, `modified_decisions`, `unchanged_decisions`, `completed_commitments`, `pending_commitments`, `overdue_tasks`, `new_risks`, `resolved_questions`, `unresolved_questions`.

---

## 3. Intelligence: Decisions, Radar, Commitments, Tasks, Risks (`/api`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/decisions` | Yes | Create decision & run Contradiction Radar |
| `GET` | `/api/decisions` | Yes | List decisions |
| `GET` | `/api/decisions/timeline` | Yes | Chronological decision timeline |
| `GET` | `/api/decisions/{id}/history` | Yes | Audit log of decision changes |
| `POST` | `/api/decisions/{id}/approve` | Yes | Approve decision (`{"reason": "..."}`) |
| `POST` | `/api/decisions/{id}/reject` | Yes | Reject decision (`{"reason": "..."}`) |
| `PATCH` | `/api/decisions/{id}` | Yes | Update decision status/value with history |
| `POST` | `/api/decisions/compare` | Yes | Compare two decisions |
| `GET` | `/api/contradictions` | Yes | List detected cross-meeting contradictions |
| `POST` | `/api/contradictions/{id}/resolve` | Yes | Resolve contradiction with reason |
| `GET` | `/api/commitments` | Yes | List PromiseGuard commitments |
| `PATCH` | `/api/commitments/{id}` | Yes | Update status/owner (requires `verified_by_user: true` for `Completed`) |
| `POST` | `/api/commitments/check-deadlines` | Yes | Detect overdue commitments & create notifications |
| `GET`/`POST`/`PATCH` | `/api/tasks` | Yes | Manage action items & dependencies |
| `POST` | `/api/tasks/{id}/sync` | Yes | Sync task to external integration (`user_approved: true`) |
| `GET`/`PATCH` | `/api/risks` | Yes | List and update risks |
| `GET`/`PATCH` | `/api/questions` | Yes | List and resolve questions |

---

## 4. Copilot, Analytics & Graph (`/api`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/copilot/chat` | Yes | Scoped RAG query (`message`, `meeting_id`, `project_id`, `compare_meeting_ids`, `focus`) |
| `GET` | `/api/dashboard/overview` | Yes | Workspace stats, recent meetings, overdue alerts |
| `GET` | `/api/analytics` | Yes | Completion rates, speaker stats, breakdowns |
| `GET` | `/api/graph` | Yes | Knowledge graph nodes & edges (including `depends_on`) |

---

## 5. Multi-Project Workspaces (`/api/workspaces`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/workspaces` | Yes | List user workspaces |
| `POST` | `/api/workspaces` | Yes | Create workspace (`{"name": "..."}`) |
| `GET` | `/api/workspaces/{id}` | Yes | Workspace details, members, projects, analytics |
| `POST` | `/api/workspaces/{id}/invite` | Yes | Invite member by email (`email`, `role`) |
| `POST` | `/api/workspaces/accept-invite/{token}` | Yes | Accept workspace invitation |
| `PATCH` | `/api/workspaces/{id}/members/{user_id}` | Yes | Update member role |
| `DELETE` | `/api/workspaces/{id}/members/{user_id}` | Yes | Remove member |

---

## 6. Sharing & System Health (`/api`)

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/meetings/{id}/share` | Yes | Create public share link |
| `GET` | `/api/shared/{token}` | No | View shared meeting notes |
| `DELETE` | `/api/shared/{token}` | Yes | Revoke share link |
| `GET` | `/api/health` | No | Basic liveness check |
| `GET` | `/api/providers/status` | No | Active STT/LLM provider names |
| `GET` | `/api/system/health` | No | 6-component health matrix (no secrets exposed) |
