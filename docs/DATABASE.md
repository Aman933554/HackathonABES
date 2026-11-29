# VINXA AI — Database Schema

VINXA AI preserves all **18 core tables** (`001_initial.sql`) and extends them with additive evidence, telemetry, audit, and collaboration columns (`002_upgrade_extensions.sql`).

## Core Tables

1. **`profiles`**: `id`, `email`, `full_name`, `password_hash`, `role`, `preferred_language`, `timezone`, `email_verified`, `created_at`
2. **`workspaces`**: `id`, `name`, `slug`, `owner_id`, `is_demo`, `invitations_json` *(upgrade)*, `created_at`
3. **`workspace_members`**: `id`, `workspace_id`, `user_id`, `role` (`owner`/`admin`/`member`/`viewer`), `created_at`
4. **`projects`**: `id`, `workspace_id`, `name`, `description`, `status`, `color`, `created_at`
5. **`meetings`**: `id`, `workspace_id`, `project_id`, `owner_id`, `title`, `description`, `status`, `recording_source`, `language`, `summary_language`, `started_at`, `ended_at`, `duration_seconds`, `audio_url`, `audio_mime_type` *(upgrade)*, `template_type` *(upgrade)*, `latency_stats_json` *(upgrade)*, `summary_json`, `summary_error`, `is_demo`, `consent_acknowledged`, `created_at`
6. **`transcript_segments`**: `id`, `meeting_id`, `speaker_label`, `speaker_name`, `text`, `language`, `start_time_seconds`, `end_time_seconds`, `is_final`, `confidence`, `provider`, `embedding_json`, `created_at`
7. **`meeting_participants`**: `id`, `meeting_id`, `speaker_label`, `display_name`, `is_verified`, `speaking_seconds`
8. **`meeting_highlights`**: `id`, `meeting_id`, `speaker`, `transcript_segment`, `category`, `timestamp_seconds`, `created_at`
9. **`decisions`**: `id`, `workspace_id`, `project_id`, `meeting_id`, `title`, `description`, `topic_key`, `decision_value`, `speaker`, `speaker_id` *(upgrade)*, `transcript_segment_id` *(upgrade)*, `timestamp_seconds`, `decision_date`, `status`, `evidence_excerpt`, `is_ai_extracted`, `confidence` *(upgrade)*, `is_ambiguous` *(upgrade)*, `change_history_json` *(upgrade)*, `depends_on_decision_id` *(upgrade)*, `approved_by` *(upgrade)*, `approved_at` *(upgrade)*, `created_at`
10. **`decision_relationships`**: `id`, `workspace_id`, `source_decision_id`, `target_decision_id`, `relationship_type`, `explanation`, `status`, `resolved_by`, `resolution_note`, `created_at`
11. **`commitments`**: `id`, `workspace_id`, `meeting_id`, `owner_name`, `task_description`, `deadline_label`, `due_date`, `status`, `verified_by_user`, `evidence_excerpt`, `timestamp_seconds`, `transcript_segment_id` *(upgrade)*, `speaker_id` *(upgrade)*, `confidence` *(upgrade)*, `history_json` *(upgrade)*, `reminder_sent_at` *(upgrade)*, `created_at`
12. **`tasks`**: `id`, `workspace_id`, `project_id`, `meeting_id`, `title`, `assigned_to`, `due_label`, `priority`, `status`, `external_provider`, `external_issue_id`, `transcript_segment_id` *(upgrade)*, `speaker_id` *(upgrade)*, `timestamp_seconds` *(upgrade)*, `evidence_excerpt` *(upgrade)*, `confidence` *(upgrade)*, `depends_on_task_id` *(upgrade)*, `created_at`
13. **`unresolved_questions`**: `id`, `workspace_id`, `meeting_id`, `question`, `asked_by`, `assigned_to`, `status`, `answer_text`, `timestamp_seconds`, `transcript_segment_id` *(upgrade)*, `speaker_id` *(upgrade)*, `evidence_excerpt` *(upgrade)*, `confidence` *(upgrade)*, `created_at`
14. **`risks`**: `id`, `workspace_id`, `meeting_id`, `title`, `category`, `risk_level`, `explanation`, `evidence_excerpt`, `timestamp_seconds`, `suggested_mitigation`, `status`, `transcript_segment_id` *(upgrade)*, `speaker_id` *(upgrade)*, `confidence` *(upgrade)*, `created_at`
15. **`notifications`**: `id`, `workspace_id`, `user_id`, `type`, `title`, `message`, `is_read`, `link_url`, `created_at`
16. **`integrations`**: `id`, `workspace_id`, `provider`, `is_enabled`, `config_json`, `updated_at`
17. **`ai_chat_messages`**: `id`, `workspace_id`, `meeting_id`, `user_id`, `role`, `content`, `citations_json`, `created_at`
18. **`shared_meetings`**: `id`, `meeting_id`, `created_by`, `share_token`, `is_active`, `include_transcript`, `expires_at`, `created_at`

## Migrations
- PostgreSQL / Supabase: Apply `supabase/migrations/001_initial.sql` followed by `supabase/migrations/002_upgrade_extensions.sql`.
- SQLite (Local Dev): Handled automatically at startup by `init_db()` and `_sync_sqlite_columns()` in `backend/app/db/database.py`.
