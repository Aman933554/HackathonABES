-- ============================================================================
-- VINXA AI - Migration 004: Speaker Identification Status & Participant ID
-- ============================================================================

ALTER TABLE public.transcript_segments
  ADD COLUMN IF NOT EXISTS participant_id TEXT;

ALTER TABLE public.speaker_profiles
  ADD COLUMN IF NOT EXISTS identification_status TEXT NOT NULL DEFAULT 'temporary_unconfirmed';
