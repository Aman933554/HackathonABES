import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_uuid() -> str:
    return str(uuid.uuid4())


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


# 1. profiles
class Profile(Base, TimestampMixin):
    __tablename__ = "profiles"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(255), default="")
    password_hash: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    role: Mapped[str] = mapped_column(String(32), default="member")
    preferred_language: Mapped[str] = mapped_column(String(16), default="en")
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    email_verified: Mapped[bool] = mapped_column(Boolean, default=True)
    reset_token: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    otp_code: Mapped[Optional[str]] = mapped_column(String(16), nullable=True)
    otp_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 2. workspaces
class Workspace(Base, TimestampMixin):
    __tablename__ = "workspaces"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    owner_id: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"))
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    retention_days: Mapped[int] = mapped_column(Integer, default=365)
    invitations_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, default=list)


# 3. workspace_members
class WorkspaceMember(Base, TimestampMixin):
    __tablename__ = "workspace_members"
    __table_args__ = (UniqueConstraint("workspace_id", "user_id", name="uq_workspace_user"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(32), default="member")


# 4. projects
class Project(Base, TimestampMixin):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(32), default="active")
    color: Mapped[str] = mapped_column(String(32), default="#3B82F6")
    created_by: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)


# 5. meetings
class Meeting(Base, TimestampMixin):
    __tablename__ = "meetings"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    owner_id: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(32), default="scheduled")
    recording_source: Mapped[str] = mapped_column(String(32), default="microphone")
    language: Mapped[str] = mapped_column(String(16), default="en")
    summary_language: Mapped[str] = mapped_column(String(16), default="en")
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    duration_seconds: Mapped[int] = mapped_column(Integer, default=0)
    audio_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    audio_mime_type: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    template_type: Mapped[str] = mapped_column(String(64), default="Team Meeting")
    latency_stats_json: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict)
    summary_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    summary_error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    consent_acknowledged: Mapped[bool] = mapped_column(Boolean, default=False)
    invite_token: Mapped[Optional[str]] = mapped_column(String(128), nullable=True, unique=True)
    is_locked: Mapped[bool] = mapped_column(Boolean, default=False)
    require_approval: Mapped[bool] = mapped_column(Boolean, default=True)

    participants: Mapped[List["MeetingParticipant"]] = relationship(cascade="all, delete-orphan")
    segments: Mapped[List["TranscriptSegment"]] = relationship(cascade="all, delete-orphan", order_by="TranscriptSegment.start_time_seconds")


# 6. meeting_participants
class MeetingParticipant(Base, TimestampMixin):
    __tablename__ = "meeting_participants"
    __table_args__ = (UniqueConstraint("meeting_id", "speaker_label", name="uq_meeting_speaker"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    speaker_label: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    speaking_seconds: Mapped[int] = mapped_column(Integer, default=0)
    utterance_count: Mapped[int] = mapped_column(Integer, default=0)
    confidence: Mapped[float] = mapped_column(Float, default=0.9)
    last_active_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 7. transcript_segments
class TranscriptSegment(Base, TimestampMixin):
    __tablename__ = "transcript_segments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    speaker_label: Mapped[str] = mapped_column(String(64), default="Speaker 1")
    speaker_name: Mapped[str] = mapped_column(String(128), default="Speaker 1")
    text: Mapped[str] = mapped_column(Text, nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="en")
    start_time_seconds: Mapped[float] = mapped_column(Float, default=0.0)
    end_time_seconds: Mapped[float] = mapped_column(Float, default=0.0)
    is_final: Mapped[bool] = mapped_column(Boolean, default=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.95)
    provider: Mapped[str] = mapped_column(String(32), default="demo")
    participant_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    embedding_json: Mapped[Optional[List[float]]] = mapped_column(JSON, nullable=True)


# 8. decisions
class Decision(Base, TimestampMixin):
    __tablename__ = "decisions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    topic_key: Mapped[str] = mapped_column(String(128), default="")
    decision_value: Mapped[str] = mapped_column(String(255), default="")
    speaker: Mapped[str] = mapped_column(String(128), default="Unknown")
    timestamp_seconds: Mapped[float] = mapped_column(Float, default=0.0)
    decision_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    status: Mapped[str] = mapped_column(String(32), default="Proposed")
    evidence_excerpt: Mapped[str] = mapped_column(Text, default="")
    is_ai_extracted: Mapped[bool] = mapped_column(Boolean, default=True)
    transcript_segment_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("transcript_segments.id", ondelete="SET NULL"), nullable=True)
    speaker_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.9)
    is_ambiguous: Mapped[bool] = mapped_column(Boolean, default=False)
    change_history_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, default=list)
    depends_on_decision_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("decisions.id", ondelete="SET NULL"), nullable=True)
    approved_by: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 9. commitments
class Commitment(Base, TimestampMixin):
    __tablename__ = "commitments"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    task_description: Mapped[str] = mapped_column(Text, nullable=False)
    owner_name: Mapped[str] = mapped_column(String(128), nullable=False)
    deadline: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    deadline_label: Mapped[str] = mapped_column(String(128), default="")
    status: Mapped[str] = mapped_column(String(32), default="Pending")
    verified_by_user: Mapped[bool] = mapped_column(Boolean, default=False)
    evidence_excerpt: Mapped[str] = mapped_column(Text, default="")
    timestamp_seconds: Mapped[float] = mapped_column(Float, default=0.0)
    transcript_segment_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("transcript_segments.id", ondelete="SET NULL"), nullable=True)
    speaker_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.9)
    history_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, default=list)
    reminder_sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 10. tasks
class Task(Base, TimestampMixin):
    __tablename__ = "tasks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    meeting_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="SET NULL"), nullable=True, index=True)
    commitment_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("commitments.id", ondelete="SET NULL"), nullable=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    assigned_to: Mapped[str] = mapped_column(String(128), default="Unassigned")
    due_date: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    due_label: Mapped[str] = mapped_column(String(128), default="")
    priority: Mapped[str] = mapped_column(String(32), default="Medium")
    status: Mapped[str] = mapped_column(String(32), default="Todo")
    external_provider: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    external_issue_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    external_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    user_approved_sync: Mapped[bool] = mapped_column(Boolean, default=False)
    transcript_segment_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("transcript_segments.id", ondelete="SET NULL"), nullable=True)
    speaker_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.9)
    depends_on_task_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)


# 11. unresolved_questions
class UnresolvedQuestion(Base, TimestampMixin):
    __tablename__ = "unresolved_questions"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    question: Mapped[str] = mapped_column(Text, nullable=False)
    asked_by: Mapped[str] = mapped_column(String(128), default="Unknown")
    assigned_to: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="Unresolved")
    answer_text: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    timestamp_seconds: Mapped[float] = mapped_column(Float, default=0.0)
    transcript_segment_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("transcript_segments.id", ondelete="SET NULL"), nullable=True)
    speaker_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.9)


# 12. risks
class Risk(Base, TimestampMixin):
    __tablename__ = "risks"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(64), default="General")
    risk_level: Mapped[str] = mapped_column(String(32), default="Medium")
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_excerpt: Mapped[str] = mapped_column(Text, default="")
    timestamp_seconds: Mapped[float] = mapped_column(Float, default=0.0)
    suggested_mitigation: Mapped[str] = mapped_column(Text, default="")
    is_ai_prediction: Mapped[bool] = mapped_column(Boolean, default=True)
    status: Mapped[str] = mapped_column(String(32), default="Open")
    transcript_segment_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("transcript_segments.id", ondelete="SET NULL"), nullable=True)
    speaker_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.85)


# 13. meeting_highlights
class MeetingHighlight(Base, TimestampMixin):
    __tablename__ = "meeting_highlights"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="SET NULL"), nullable=True)
    speaker: Mapped[str] = mapped_column(String(128), default="Speaker 1")
    transcript_segment: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(64), default="General Highlight")
    timestamp_seconds: Mapped[float] = mapped_column(Float, default=0.0)
    note: Mapped[str] = mapped_column(Text, default="")


# 14. ai_chat_messages
class AIChatMessage(Base, TimestampMixin):
    __tablename__ = "ai_chat_messages"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    meeting_id: Mapped[Optional[str]] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), nullable=True)
    role: Mapped[str] = mapped_column(String(32), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    citations_json: Mapped[List[Dict[str, Any]]] = mapped_column(JSON, default=list)


# 15. decision_relationships
class DecisionRelationship(Base, TimestampMixin):
    __tablename__ = "decision_relationships"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    source_decision_id: Mapped[str] = mapped_column(String(64), ForeignKey("decisions.id", ondelete="CASCADE"))
    target_decision_id: Mapped[str] = mapped_column(String(64), ForeignKey("decisions.id", ondelete="CASCADE"))
    relationship_type: Mapped[str] = mapped_column(String(32), default="contradicts")
    previous_value: Mapped[str] = mapped_column(String(255), default="")
    proposed_value: Mapped[str] = mapped_column(String(255), default="")
    difference_summary: Mapped[str] = mapped_column(String(255), default="")
    explanation: Mapped[str] = mapped_column(Text, default="")
    resolution_status: Mapped[str] = mapped_column(String(32), default="Open")


# 16. notifications
class Notification(Base, TimestampMixin):
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"), index=True)
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    link_url: Mapped[str] = mapped_column(String(500), default="/dashboard")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)


# 17. shared_meetings
class SharedMeeting(Base, TimestampMixin):
    __tablename__ = "shared_meetings"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"))
    share_token: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    include_transcript: Mapped[bool] = mapped_column(Boolean, default=True)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 18. integrations
class Integration(Base, TimestampMixin):
    __tablename__ = "integrations"
    __table_args__ = (UniqueConstraint("workspace_id", "provider", name="uq_workspace_provider"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"))
    provider: Mapped[str] = mapped_column(String(64), nullable=False)
    is_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    config_json: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict)
    last_synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 19. meeting_invitations
class MeetingInvitation(Base, TimestampMixin):
    __tablename__ = "meeting_invitations"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    created_by: Mapped[str] = mapped_column(String(64), ForeignKey("profiles.id", ondelete="CASCADE"))
    invite_token: Mapped[str] = mapped_column(String(128), unique=True, nullable=False, index=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 20. join_requests
class JoinRequest(Base, TimestampMixin):
    __tablename__ = "join_requests"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    peer_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="pending")  # pending | approved | rejected | kicked
    decided_by: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    decided_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 21. speaker_profiles
class SpeakerProfile(Base, TimestampMixin):
    __tablename__ = "speaker_profiles"
    __table_args__ = (UniqueConstraint("meeting_id", "speaker_label", name="uq_speaker_profile_label"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    workspace_id: Mapped[str] = mapped_column(String(64), ForeignKey("workspaces.id", ondelete="CASCADE"), index=True)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    speaker_label: Mapped[str] = mapped_column(String(64), nullable=False)
    display_name: Mapped[str] = mapped_column(String(128), nullable=False)
    color: Mapped[str] = mapped_column(String(32), default="#3B82F6")
    speaking_seconds: Mapped[int] = mapped_column(Integer, default=0)
    utterance_count: Mapped[int] = mapped_column(Integer, default=0)
    confidence: Mapped[float] = mapped_column(Float, default=0.9)
    is_confirmed: Mapped[bool] = mapped_column(Boolean, default=False)
    identification_status: Mapped[str] = mapped_column(String(32), default="temporary_unconfirmed")
    last_active_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)


# 22. speaker_embeddings
class SpeakerEmbedding(Base, TimestampMixin):
    __tablename__ = "speaker_embeddings"

    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_uuid)
    speaker_profile_id: Mapped[str] = mapped_column(String(64), ForeignKey("speaker_profiles.id", ondelete="CASCADE"), index=True)
    meeting_id: Mapped[str] = mapped_column(String(64), ForeignKey("meetings.id", ondelete="CASCADE"), index=True)
    embedding_json: Mapped[List[float]] = mapped_column(JSON, nullable=False)
    sample_seconds: Mapped[float] = mapped_column(Float, default=2.0)
    consent_granted: Mapped[bool] = mapped_column(Boolean, default=True)
