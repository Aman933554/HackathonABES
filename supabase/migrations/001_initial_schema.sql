-- ============================================================================
-- VINXA AI – Initial PostgreSQL & Supabase Migration
-- Includes all 18 normalized tables, pgvector semantic search, indexes,
-- updated_at triggers, and strict Row Level Security (RLS) policies.
-- ============================================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- Helper function for automatic updated_at timestamps
CREATE OR REPLACE FUNCTION public.handle_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ============================================================================
-- 1. profiles
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT UNIQUE NOT NULL,
    full_name TEXT NOT NULL DEFAULT '',
    avatar_url TEXT,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'owner', 'member', 'viewer')),
    preferred_language TEXT NOT NULL DEFAULT 'en',
    timezone TEXT NOT NULL DEFAULT 'UTC',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER set_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 2. workspaces
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    retention_days INTEGER NOT NULL DEFAULT 365 CHECK (retention_days > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspaces_owner ON public.workspaces(owner_id);

CREATE TRIGGER set_workspaces_updated_at
    BEFORE UPDATE ON public.workspaces
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 3. workspace_members
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.workspace_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member', 'viewer')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_members_user ON public.workspace_members(user_id);
CREATE INDEX IF NOT EXISTS idx_workspace_members_workspace ON public.workspace_members(workspace_id);

CREATE TRIGGER set_workspace_members_updated_at
    BEFORE UPDATE ON public.workspace_members
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 4. projects
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'on_hold', 'completed', 'archived')),
    color TEXT NOT NULL DEFAULT '#3B82F6',
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_projects_workspace ON public.projects(workspace_id);

CREATE TRIGGER set_projects_updated_at
    BEFORE UPDATE ON public.projects
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 5. meetings
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meetings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
    owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'recording', 'paused', 'processing', 'completed', 'archived', 'failed')),
    recording_source TEXT NOT NULL DEFAULT 'microphone' CHECK (recording_source IN ('microphone', 'browser_tab', 'demo')),
    language TEXT NOT NULL DEFAULT 'en',
    summary_language TEXT NOT NULL DEFAULT 'en',
    started_at TIMESTAMPTZ,
    ended_at TIMESTAMPTZ,
    duration_seconds INTEGER NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
    audio_url TEXT,
    summary_json JSONB,
    summary_error TEXT,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    consent_acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meetings_workspace ON public.meetings(workspace_id);
CREATE INDEX IF NOT EXISTS idx_meetings_project ON public.meetings(project_id);
CREATE INDEX IF NOT EXISTS idx_meetings_owner ON public.meetings(owner_id);
CREATE INDEX IF NOT EXISTS idx_meetings_created_at ON public.meetings(created_at DESC);

CREATE TRIGGER set_meetings_updated_at
    BEFORE UPDATE ON public.meetings
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 6. meeting_participants
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meeting_participants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    speaker_label TEXT NOT NULL,
    display_name TEXT NOT NULL,
    email TEXT,
    is_verified BOOLEAN NOT NULL DEFAULT FALSE,
    speaking_seconds INTEGER NOT NULL DEFAULT 0 CHECK (speaking_seconds >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (meeting_id, speaker_label)
);

CREATE INDEX IF NOT EXISTS idx_participants_meeting ON public.meeting_participants(meeting_id);

CREATE TRIGGER set_meeting_participants_updated_at
    BEFORE UPDATE ON public.meeting_participants
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 7. transcript_segments
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.transcript_segments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    speaker_label TEXT NOT NULL DEFAULT 'Speaker 1',
    speaker_name TEXT NOT NULL DEFAULT 'Speaker 1',
    text TEXT NOT NULL,
    language TEXT NOT NULL DEFAULT 'en',
    start_time_seconds DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (start_time_seconds >= 0),
    end_time_seconds DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (end_time_seconds >= 0),
    is_final BOOLEAN NOT NULL DEFAULT TRUE,
    confidence DOUBLE PRECISION NOT NULL DEFAULT 0.95,
    provider TEXT NOT NULL DEFAULT 'demo',
    embedding vector(1536),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_segments_meeting ON public.transcript_segments(meeting_id, start_time_seconds);
CREATE INDEX IF NOT EXISTS idx_segments_embedding ON public.transcript_segments USING hnsw (embedding vector_cosine_ops);

CREATE TRIGGER set_transcript_segments_updated_at
    BEFORE UPDATE ON public.transcript_segments
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 8. decisions
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    topic_key TEXT NOT NULL DEFAULT '',
    decision_value TEXT NOT NULL DEFAULT '',
    speaker TEXT NOT NULL DEFAULT 'Unknown',
    timestamp_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    decision_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    status TEXT NOT NULL DEFAULT 'Proposed' CHECK (status IN ('Proposed', 'Approved', 'Rejected', 'Changed', 'Superseded')),
    evidence_excerpt TEXT NOT NULL DEFAULT '',
    is_ai_extracted BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_decisions_workspace ON public.decisions(workspace_id);
CREATE INDEX IF NOT EXISTS idx_decisions_project ON public.decisions(project_id);
CREATE INDEX IF NOT EXISTS idx_decisions_meeting ON public.decisions(meeting_id);

CREATE TRIGGER set_decisions_updated_at
    BEFORE UPDATE ON public.decisions
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 9. commitments
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.commitments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    task_description TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    deadline TIMESTAMPTZ,
    deadline_label TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Completed', 'Overdue')),
    verified_by_user BOOLEAN NOT NULL DEFAULT FALSE,
    evidence_excerpt TEXT NOT NULL DEFAULT '',
    timestamp_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_commitments_workspace ON public.commitments(workspace_id);
CREATE INDEX IF NOT EXISTS idx_commitments_meeting ON public.commitments(meeting_id);
CREATE INDEX IF NOT EXISTS idx_commitments_status ON public.commitments(status);

CREATE TRIGGER set_commitments_updated_at
    BEFORE UPDATE ON public.commitments
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 10. tasks
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
    meeting_id UUID REFERENCES public.meetings(id) ON DELETE SET NULL,
    commitment_id UUID REFERENCES public.commitments(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    assigned_to TEXT NOT NULL DEFAULT 'Unassigned',
    due_date TIMESTAMPTZ,
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
    status TEXT NOT NULL DEFAULT 'Todo' CHECK (status IN ('Todo', 'In Progress', 'Done')),
    external_provider TEXT,
    external_issue_id TEXT,
    external_url TEXT,
    user_approved_sync BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tasks_workspace ON public.tasks(workspace_id);
CREATE INDEX IF NOT EXISTS idx_tasks_meeting ON public.tasks(meeting_id);

CREATE TRIGGER set_tasks_updated_at
    BEFORE UPDATE ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 11. unresolved_questions
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.unresolved_questions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    question TEXT NOT NULL,
    asked_by TEXT NOT NULL DEFAULT 'Unknown',
    assigned_to TEXT,
    status TEXT NOT NULL DEFAULT 'Unresolved' CHECK (status IN ('Unresolved', 'Resolved')),
    answer_text TEXT,
    timestamp_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_questions_workspace ON public.unresolved_questions(workspace_id);
CREATE INDEX IF NOT EXISTS idx_questions_meeting ON public.unresolved_questions(meeting_id);

CREATE TRIGGER set_unresolved_questions_updated_at
    BEFORE UPDATE ON public.unresolved_questions
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 12. risks
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.risks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    project_id UUID REFERENCES public.projects(id) ON DELETE SET NULL,
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    risk_level TEXT NOT NULL DEFAULT 'Medium' CHECK (risk_level IN ('Low', 'Medium', 'High')),
    explanation TEXT NOT NULL,
    evidence_excerpt TEXT NOT NULL DEFAULT '',
    timestamp_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    suggested_mitigation TEXT NOT NULL DEFAULT '',
    is_ai_prediction BOOLEAN NOT NULL DEFAULT TRUE,
    status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Confirmed', 'Mitigated', 'Dismissed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_risks_workspace ON public.risks(workspace_id);
CREATE INDEX IF NOT EXISTS idx_risks_meeting ON public.risks(meeting_id);

CREATE TRIGGER set_risks_updated_at
    BEFORE UPDATE ON public.risks
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 13. meeting_highlights
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.meeting_highlights (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    speaker TEXT NOT NULL DEFAULT 'Speaker 1',
    transcript_segment TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General Highlight' CHECK (category IN ('Important Decision', 'Action Item', 'Question', 'Risk', 'General Highlight')),
    timestamp_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
    note TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_highlights_meeting ON public.meeting_highlights(meeting_id);

CREATE TRIGGER set_meeting_highlights_updated_at
    BEFORE UPDATE ON public.meeting_highlights
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 14. ai_chat_messages
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.ai_chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    meeting_id UUID REFERENCES public.meetings(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_workspace_user ON public.ai_chat_messages(workspace_id, user_id, created_at);

CREATE TRIGGER set_ai_chat_messages_updated_at
    BEFORE UPDATE ON public.ai_chat_messages
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 15. decision_relationships (Decision DNA lineage & Contradiction Radar)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.decision_relationships (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    source_decision_id UUID NOT NULL REFERENCES public.decisions(id) ON DELETE CASCADE,
    target_decision_id UUID NOT NULL REFERENCES public.decisions(id) ON DELETE CASCADE,
    relationship_type TEXT NOT NULL CHECK (relationship_type IN ('contradicts', 'supersedes', 'updates', 'supports')),
    previous_value TEXT NOT NULL DEFAULT '',
    proposed_value TEXT NOT NULL DEFAULT '',
    difference_summary TEXT NOT NULL DEFAULT '',
    explanation TEXT NOT NULL DEFAULT '',
    resolution_status TEXT NOT NULL DEFAULT 'Open' CHECK (resolution_status IN ('Open', 'Accepted', 'Rejected', 'Unresolved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_decision_rel_workspace ON public.decision_relationships(workspace_id);

CREATE TRIGGER set_decision_relationships_updated_at
    BEFORE UPDATE ON public.decision_relationships
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 16. notifications
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('summary', 'task', 'deadline', 'overdue', 'conflict', 'question', 'risk')),
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    link_url TEXT NOT NULL DEFAULT '/dashboard',
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON public.notifications(user_id, is_read, created_at DESC);

CREATE TRIGGER set_notifications_updated_at
    BEFORE UPDATE ON public.notifications
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 17. shared_meetings
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.shared_meetings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    meeting_id UUID NOT NULL REFERENCES public.meetings(id) ON DELETE CASCADE,
    created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    share_token TEXT UNIQUE NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    include_transcript BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shared_meetings_token ON public.shared_meetings(share_token);

CREATE TRIGGER set_shared_meetings_updated_at
    BEFORE UPDATE ON public.shared_meetings
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- 18. integrations
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.integrations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    provider TEXT NOT NULL CHECK (provider IN ('jira', 'azure_devops', 'notion', 'slack')),
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    config_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    last_synced_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_integrations_workspace ON public.integrations(workspace_id);

CREATE TRIGGER set_integrations_updated_at
    BEFORE UPDATE ON public.integrations
    FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ============================================================================
-- Semantic Search RPC (pgvector)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.match_transcript_segments(
    query_embedding vector(1536),
    target_workspace_id UUID,
    match_threshold DOUBLE PRECISION DEFAULT 0.35,
    match_count INTEGER DEFAULT 8
)
RETURNS TABLE (
    segment_id UUID,
    meeting_id UUID,
    meeting_title TEXT,
    speaker_name TEXT,
    text TEXT,
    start_time_seconds DOUBLE PRECISION,
    similarity DOUBLE PRECISION
)
LANGUAGE sql STABLE
AS $$
    SELECT
        ts.id AS segment_id,
        ts.meeting_id,
        m.title AS meeting_title,
        ts.speaker_name,
        ts.text,
        ts.start_time_seconds,
        1 - (ts.embedding <=> query_embedding) AS similarity
    FROM public.transcript_segments ts
    JOIN public.meetings m ON m.id = ts.meeting_id
    WHERE m.workspace_id = target_workspace_id
      AND ts.embedding IS NOT NULL
      AND 1 - (ts.embedding <=> query_embedding) > match_threshold
    ORDER BY ts.embedding <=> query_embedding
    LIMIT match_count;
$$;

-- ============================================================================
-- Row Level Security (RLS) Helpers & Policies
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_workspace_member(ws_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.workspace_members wm
        WHERE wm.workspace_id = ws_id
          AND wm.user_id = auth.uid()
    )
    OR EXISTS (
        SELECT 1
        FROM public.workspaces w
        WHERE w.id = ws_id
          AND w.owner_id = auth.uid()
    );
$$;

-- Enable RLS on all 18 tables
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transcript_segments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commitments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.unresolved_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.risks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meeting_highlights ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.decision_relationships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integrations ENABLE ROW LEVEL SECURITY;

-- Profiles: users only view and edit their own profile
CREATE POLICY "Users read own profile" ON public.profiles
    FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Users update own profile" ON public.profiles
    FOR UPDATE USING (auth.uid() = id);
CREATE POLICY "Users insert own profile" ON public.profiles
    FOR INSERT WITH CHECK (auth.uid() = id);

-- Workspaces & members
CREATE POLICY "Members read workspaces" ON public.workspaces
    FOR SELECT USING (public.is_workspace_member(id));
CREATE POLICY "Users create workspaces" ON public.workspaces
    FOR INSERT WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "Owners update workspaces" ON public.workspaces
    FOR UPDATE USING (auth.uid() = owner_id);
CREATE POLICY "Owners delete workspaces" ON public.workspaces
    FOR DELETE USING (auth.uid() = owner_id);

CREATE POLICY "Members read workspace_members" ON public.workspace_members
    FOR SELECT USING (public.is_workspace_member(workspace_id));
CREATE POLICY "Owners manage workspace_members" ON public.workspace_members
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = workspace_id AND w.owner_id = auth.uid())
    );

-- Workspace-scoped tables
CREATE POLICY "Members manage projects" ON public.projects
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage meetings" ON public.meetings
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage meeting_participants" ON public.meeting_participants
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND public.is_workspace_member(m.workspace_id))
    );

CREATE POLICY "Members manage transcript_segments" ON public.transcript_segments
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND public.is_workspace_member(m.workspace_id))
    );

CREATE POLICY "Members manage decisions" ON public.decisions
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage commitments" ON public.commitments
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage tasks" ON public.tasks
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage unresolved_questions" ON public.unresolved_questions
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage risks" ON public.risks
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage meeting_highlights" ON public.meeting_highlights
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND public.is_workspace_member(m.workspace_id))
    );

CREATE POLICY "Users manage own ai_chat_messages" ON public.ai_chat_messages
    FOR ALL USING (auth.uid() = user_id AND public.is_workspace_member(workspace_id))
    WITH CHECK (auth.uid() = user_id AND public.is_workspace_member(workspace_id));

CREATE POLICY "Members manage decision_relationships" ON public.decision_relationships
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));

CREATE POLICY "Users manage own notifications" ON public.notifications
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Owners manage shared_meetings" ON public.shared_meetings
    FOR ALL USING (
        EXISTS (SELECT 1 FROM public.meetings m WHERE m.id = meeting_id AND public.is_workspace_member(m.workspace_id))
    );

CREATE POLICY "Public read active shared_meetings" ON public.shared_meetings
    FOR SELECT USING (
        is_active = TRUE AND (expires_at IS NULL OR expires_at > NOW())
    );

CREATE POLICY "Members manage integrations" ON public.integrations
    FOR ALL USING (public.is_workspace_member(workspace_id))
    WITH CHECK (public.is_workspace_member(workspace_id));
