from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, EmailStr, Field


# --- Auth & Profile ---
class SignUpRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    full_name: str = Field(min_length=1, max_length=120)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str
    new_password: str = Field(min_length=6, max_length=128)


class EmailOtpRequest(BaseModel):
    email: EmailStr


class VerifyOtpRequest(BaseModel):
    email: EmailStr
    code: str = Field(min_length=4, max_length=12)


class OtpSentResponse(BaseModel):
    message: str
    email: str
    requires_verification: bool = True


class ProfileUpdateRequest(BaseModel):
    full_name: Optional[str] = None
    preferred_language: Optional[str] = None
    timezone: Optional[str] = None


class ProfileOut(BaseModel):
    id: str
    email: str
    full_name: str
    role: str
    preferred_language: str
    timezone: str
    email_verified: bool

    model_config = {"from_attributes": True}


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: ProfileOut
    workspace_id: str
    mode: str = "local"


# --- Projects ---
class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    description: str = ""
    color: str = "#3B82F6"


class ProjectOut(BaseModel):
    id: str
    workspace_id: str
    name: str
    description: str
    status: str
    color: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Meetings ---
class MeetingCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    project_id: Optional[str] = None
    recording_source: Literal["microphone", "browser_tab", "demo"] = "microphone"
    template_type: Literal[
        "Team Meeting",
        "Client Meeting",
        "Sprint Planning",
        "Brainstorming",
        "Interview",
        "Project Review",
        "College Meeting",
    ] = "Team Meeting"
    language: str = "en"
    summary_language: str = "en"
    consent_acknowledged: bool = False


class MeetingUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=200)
    description: Optional[str] = None
    project_id: Optional[str] = None
    status: Optional[str] = None
    template_type: Optional[str] = None
    language: Optional[str] = None
    summary_language: Optional[str] = None


class SpeakerRenameRequest(BaseModel):
    speaker_label: str
    display_name: str = Field(min_length=1, max_length=100)


class ParticipantOut(BaseModel):
    id: str
    meeting_id: str
    speaker_label: str
    display_name: str
    is_verified: bool
    speaking_seconds: int

    model_config = {"from_attributes": True}


class TranscriptSegmentCreate(BaseModel):
    speaker_label: str = "Speaker 1"
    speaker_name: Optional[str] = None
    text: str = Field(min_length=1)
    language: str = "en"
    start_time_seconds: float = 0.0
    end_time_seconds: float = 0.0
    is_final: bool = True
    confidence: float = 0.95
    provider: str = "demo"


class TranscriptSegmentOut(BaseModel):
    id: str
    meeting_id: str
    speaker_label: str
    speaker_name: str
    text: str
    language: str
    start_time_seconds: float
    end_time_seconds: float
    is_final: bool
    confidence: float
    provider: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- 10-Section AI Meeting Summary (Validated JSON Output + Evidence Grounding) ---
class SummaryDecisionItem(BaseModel):
    title: str
    description: str
    topic_key: str = ""
    decision_value: str = ""
    speaker: str = "Unknown"
    speaker_id: Optional[str] = None
    transcript_segment_id: Optional[str] = None
    status: Literal["Proposed", "Approved", "Rejected", "Changed", "Superseded"] = "Proposed"
    evidence_excerpt: str = ""
    timestamp_seconds: float = 0.0
    confidence: float = 0.9
    is_ambiguous: bool = False


class SummaryCommitmentItem(BaseModel):
    task_description: str
    owner_name: str
    deadline_label: str = "TBD"
    evidence_excerpt: str = ""
    timestamp_seconds: float = 0.0
    transcript_segment_id: Optional[str] = None
    speaker_id: Optional[str] = None
    confidence: float = 0.9


class SummaryActionItem(BaseModel):
    title: str
    assigned_to: str = "Unassigned"
    deadline: str = "TBD"
    priority: Literal["Low", "Medium", "High", "Critical"] = "Medium"
    transcript_segment_id: Optional[str] = None
    speaker_id: Optional[str] = None
    timestamp_seconds: float = 0.0
    evidence_excerpt: str = ""
    confidence: float = 0.88


class SummaryQuestionItem(BaseModel):
    question: str
    asked_by: str = "Unknown"
    assigned_to: Optional[str] = None
    timestamp_seconds: float = 0.0
    transcript_segment_id: Optional[str] = None
    speaker_id: Optional[str] = None
    evidence_excerpt: str = ""
    confidence: float = 0.9


class SummaryRiskItem(BaseModel):
    title: str
    category: str = "Delivery"
    risk_level: Literal["Low", "Medium", "High"] = "Medium"
    explanation: str
    evidence_excerpt: str = ""
    timestamp_seconds: float = 0.0
    suggested_mitigation: str = ""
    transcript_segment_id: Optional[str] = None
    speaker_id: Optional[str] = None
    confidence: float = 0.85


class MeetingSummaryPayload(BaseModel):
    executive_summary: str
    meeting_overview: str
    key_discussion_points: List[str]
    important_decisions: List[SummaryDecisionItem]
    action_items: List[SummaryActionItem]
    assigned_responsibilities: List[Dict[str, str]]
    deadlines: List[Dict[str, str]]
    unresolved_questions: List[SummaryQuestionItem]
    risks_and_blockers: List[SummaryRiskItem]
    recommended_next_steps: List[str]
    commitments: List[SummaryCommitmentItem] = Field(default_factory=list)
    summary_language: str = "en"
    provider_used: str = "demo"
    is_demo_ai: bool = True


class MeetingOut(BaseModel):
    id: str
    workspace_id: str
    project_id: Optional[str]
    owner_id: str
    title: str
    description: str
    status: str
    recording_source: str
    language: str
    summary_language: str
    started_at: Optional[datetime]
    ended_at: Optional[datetime]
    duration_seconds: int
    audio_url: Optional[str] = None
    audio_mime_type: Optional[str] = None
    template_type: str = "Team Meeting"
    latency_stats_json: Optional[Dict[str, Any]] = None
    summary_json: Optional[Dict[str, Any]]
    summary_error: Optional[str]
    is_demo: bool
    consent_acknowledged: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# --- Highlights ---
class HighlightCreate(BaseModel):
    speaker: str = "Speaker 1"
    transcript_segment: str = Field(min_length=1)
    category: Literal[
        "Important Decision", "Action Item", "Question", "Risk", "General Highlight"
    ] = "General Highlight"
    timestamp_seconds: float = 0.0
    note: str = ""


class HighlightOut(BaseModel):
    id: str
    meeting_id: str
    speaker: str
    transcript_segment: str
    category: str
    timestamp_seconds: float
    note: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Decision DNA & Contradiction Radar ---
class DecisionCreate(BaseModel):
    meeting_id: str
    project_id: Optional[str] = None
    title: str = Field(min_length=1)
    description: str = ""
    topic_key: str = ""
    decision_value: str = ""
    speaker: str = "Unknown"
    timestamp_seconds: float = 0.0
    status: Literal["Proposed", "Approved", "Rejected", "Changed", "Superseded"] = "Proposed"
    evidence_excerpt: str = ""


class DecisionUpdate(BaseModel):
    status: Optional[Literal["Proposed", "Approved", "Rejected", "Changed", "Superseded"]] = None
    title: Optional[str] = None
    description: Optional[str] = None
    decision_value: Optional[str] = None
    depends_on_decision_id: Optional[str] = None
    reason: Optional[str] = None


class DecisionApproveRequest(BaseModel):
    reason: str = "Explicitly approved by user"


class DecisionCompareRequest(BaseModel):
    decision_a_id: str
    decision_b_id: str


class ContradictionResolveRequest(BaseModel):
    action: Literal["Accept change", "Reject change", "Mark as unresolved"]
    reason: str = ""


class DecisionOut(BaseModel):
    id: str
    workspace_id: str
    project_id: Optional[str]
    meeting_id: str
    meeting_title: Optional[str] = None
    project_name: Optional[str] = None
    title: str
    description: str
    topic_key: str
    decision_value: str
    speaker: str
    speaker_id: Optional[str] = None
    transcript_segment_id: Optional[str] = None
    timestamp_seconds: float
    decision_date: datetime
    status: str
    evidence_excerpt: str
    is_ai_extracted: bool
    confidence: float = 0.9
    is_ambiguous: bool = False
    change_history_json: List[Dict[str, Any]] = Field(default_factory=list)
    depends_on_decision_id: Optional[str] = None
    approved_by: Optional[str] = None
    approved_at: Optional[datetime] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# --- PromiseGuard Commitments ---
class CommitmentUpdate(BaseModel):
    status: Optional[Literal["Pending", "In Progress", "Completed", "Delayed", "Overdue", "Not Verified"]] = None
    verified_by_user: bool = False
    owner_name: Optional[str] = None
    deadline_label: Optional[str] = None
    note: Optional[str] = None


class CommitmentOut(BaseModel):
    id: str
    workspace_id: str
    project_id: Optional[str]
    meeting_id: str
    meeting_title: Optional[str] = None
    task_description: str
    owner_name: str
    deadline: Optional[datetime]
    deadline_label: str
    status: str
    verified_by_user: bool
    evidence_excerpt: str
    timestamp_seconds: float
    transcript_segment_id: Optional[str] = None
    speaker_id: Optional[str] = None
    confidence: float = 0.9
    history_json: List[Dict[str, Any]] = Field(default_factory=list)
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Tasks & Integrations ---
class TaskCreate(BaseModel):
    meeting_id: Optional[str] = None
    project_id: Optional[str] = None
    commitment_id: Optional[str] = None
    depends_on_task_id: Optional[str] = None
    title: str = Field(min_length=1)
    description: str = ""
    assigned_to: str = "Unassigned"
    due_label: str = "TBD"
    priority: Literal["Low", "Medium", "High", "Critical"] = "Medium"


class TaskUpdate(BaseModel):
    title: Optional[str] = None
    assigned_to: Optional[str] = None
    priority: Optional[Literal["Low", "Medium", "High", "Critical"]] = None
    status: Optional[Literal["Todo", "In Progress", "Done"]] = None
    due_label: Optional[str] = None
    depends_on_task_id: Optional[str] = None


class TaskSyncRequest(BaseModel):
    provider: Literal["jira", "azure_devops", "notion", "slack"]
    user_approved: bool = False


class IntegrationUpdate(BaseModel):
    is_enabled: bool = True
    config_json: Dict[str, Any] = Field(default_factory=dict)


# --- Silent Intelligence & Risk Predictor ---
class QuestionUpdate(BaseModel):
    status: Literal["Unresolved", "Resolved"]
    answer_text: Optional[str] = None
    assigned_to: Optional[str] = None


class RiskUpdate(BaseModel):
    status: Literal["Open", "Confirmed", "Mitigated", "Dismissed"]


# --- AI Copilot (Scoped RAG) ---
class CopilotChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=2000)
    meeting_id: Optional[str] = None
    project_id: Optional[str] = None
    compare_meeting_ids: Optional[List[str]] = None
    focus: Literal["all", "decisions", "commitments", "risks", "comparison"] = "all"


class CopilotCitation(BaseModel):
    segment_id: Optional[str] = None
    meeting_id: str
    meeting_title: str
    speaker_name: str
    timestamp_seconds: float
    excerpt: str
    similarity: float


class CopilotChatResponse(BaseModel):
    answer: str
    citations: List[CopilotCitation]
    has_evidence: bool
    provider_used: str


# --- Meeting Comparison & Follow-Ups ---
class MeetingCompareRequest(BaseModel):
    meeting_ids: List[str] = Field(min_length=2, max_length=6)


class FollowUpGenerateRequest(BaseModel):
    followup_type: Literal["email", "minutes", "client_summary", "project_update", "team_notification"]
    tone: Literal["executive", "concise", "friendly"] = "executive"


class FollowUpSendRequest(BaseModel):
    recipients: List[EmailStr] = Field(min_length=1, max_length=20)
    subject: str = Field(min_length=1, max_length=255)
    body: str = Field(min_length=1, max_length=20000)
    user_approved: bool = False


# --- Meeting Invitations, Waiting Room & Speaker ID ---
class InviteEmailRequest(BaseModel):
    recipients: List[EmailStr] = Field(min_length=1, max_length=20)
    message: str = ""


class MeetingLockRequest(BaseModel):
    is_locked: bool
    require_approval: Optional[bool] = None


class GuestJoinRequestCreate(BaseModel):
    display_name: str = Field(min_length=1, max_length=80)
    email: Optional[EmailStr] = None


class HostJoinDecisionRequest(BaseModel):
    action: Literal["approve", "reject", "kick", "mute"]


class SpeakerIdentifyRequest(BaseModel):
    embedding: List[float] = Field(min_length=4, max_length=512)
    sample_seconds: float = 2.0
    consent_granted: bool = True


class SpeakerConfirmRequest(BaseModel):
    speaker_label: str
    display_name: str = Field(min_length=1, max_length=100)
    confirm: bool = True
    merge_into_label: Optional[str] = None


class SpeakerProfileOut(BaseModel):
    id: str
    meeting_id: str
    speaker_label: str
    display_name: str
    color: str
    speaking_seconds: int
    utterance_count: int
    confidence: float
    is_confirmed: bool
    identification_status: str = "temporary_unconfirmed"
    last_active_at: Optional[datetime] = None

    model_config = {"from_attributes": True}


# --- Multi-Project Workspaces ---
class WorkspaceCreate(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class WorkspaceInviteRequest(BaseModel):
    email: EmailStr
    role: Literal["admin", "member", "viewer"] = "member"


class WorkspaceRoleUpdate(BaseModel):
    role: Literal["admin", "member", "viewer"]


# --- Sharing ---
class ShareCreateRequest(BaseModel):
    include_transcript: bool = True
    expires_in_hours: Optional[int] = Field(default=168, ge=1, le=8760)
