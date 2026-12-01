-- ============================================================================
-- VINXA AI – Upgrade Migration 002
-- Preserves all 18 core tables and adds additive columns for:
-- - Real-Time Performance Intelligence (latency telemetry)
-- - AI Evidence & Trust Engine (segment_id, speaker_id, confidence, ambiguity)
-- - Advanced Decision DNA (change history, approval metadata, dependencies)
-- - Advanced PromiseGuard (history, reminders, task dependencies)
-- - Meeting Templates & Workspace Invitations
-- ============================================================================

ALTER TABLE public.workspaces
    ADD COLUMN IF NOT EXISTS invitations_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.meetings
    ADD COLUMN IF NOT EXISTS template_type TEXT NOT NULL DEFAULT 'Team Meeting',
    ADD COLUMN IF NOT EXISTS latency_stats_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS audio_mime_type TEXT;

ALTER TABLE public.decisions
    ADD COLUMN IF NOT EXISTS transcript_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS speaker_id TEXT,
    ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION NOT NULL DEFAULT 0.9,
    ADD COLUMN IF NOT EXISTS is_ambiguous BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS change_history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS depends_on_decision_id UUID REFERENCES public.decisions(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS approved_by TEXT,
    ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE public.commitments
    DROP CONSTRAINT IF EXISTS commitments_status_check,
    ADD CONSTRAINT commitments_status_check CHECK (status IN ('Pending', 'In Progress', 'Completed', 'Delayed', 'Overdue', 'Not Verified')),
    ADD COLUMN IF NOT EXISTS transcript_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS speaker_id TEXT,
    ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION NOT NULL DEFAULT 0.9,
    ADD COLUMN IF NOT EXISTS history_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;

ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS transcript_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS speaker_id TEXT,
    ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION NOT NULL DEFAULT 0.9,
    ADD COLUMN IF NOT EXISTS depends_on_task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL;

ALTER TABLE public.unresolved_questions
    ADD COLUMN IF NOT EXISTS transcript_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS speaker_id TEXT,
    ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION NOT NULL DEFAULT 0.9;

ALTER TABLE public.risks
    ADD COLUMN IF NOT EXISTS transcript_segment_id UUID REFERENCES public.transcript_segments(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS speaker_id TEXT,
    ADD COLUMN IF NOT EXISTS confidence DOUBLE PRECISION NOT NULL DEFAULT 0.85;

-- Real Email OTP Verification & Live Room Invite Token
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS otp_code TEXT,
    ADD COLUMN IF NOT EXISTS otp_expires_at TIMESTAMPTZ;

ALTER TABLE public.meetings
    ADD COLUMN IF NOT EXISTS invite_token TEXT UNIQUE;
