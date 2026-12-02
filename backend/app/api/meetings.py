import asyncio
import io
import json
import secrets
import struct
import time
import uuid
import wave
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import websockets

from fastapi import (
    APIRouter,
    Depends,
    File,
    Header,
    HTTPException,
    Query,
    UploadFile,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.responses import FileResponse, Response
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decode_token, get_current_user, get_user_workspace_id
from app.db.database import SessionLocal, get_db
from app.db.models import (
    Commitment,
    Decision,
    JoinRequest,
    Meeting,
    MeetingHighlight,
    MeetingInvitation,
    MeetingParticipant,
    Notification,
    Profile,
    Project,
    Risk,
    SharedMeeting,
    SpeakerProfile,
    Task,
    TranscriptSegment,
    UnresolvedQuestion,
)
from app.schemas.schemas import (
    FollowUpGenerateRequest,
    FollowUpSendRequest,
    GuestJoinRequestCreate,
    HighlightCreate,
    HighlightOut,
    HostJoinDecisionRequest,
    InviteEmailRequest,
    MeetingCompareRequest,
    MeetingCreate,
    MeetingLockRequest,
    MeetingOut,
    MeetingUpdate,
    ParticipantOut,
    ProjectCreate,
    ProjectOut,
    SpeakerConfirmRequest,
    SpeakerIdentifyRequest,
    SpeakerProfileOut,
    SpeakerRenameRequest,
    TranscriptSegmentCreate,
    TranscriptSegmentOut,
)
from app.services.contradiction_service import detect_contradictions_for_decision
from app.services.providers.llm_provider import get_llm_provider
from app.services.providers.stt_provider import DemoSTTProvider, get_stt_provider
from app.services.rag_service import index_segment_embedding
from app.services.speaker_service import (
    confirm_or_rename_speaker,
    delete_speaker_embeddings,
    identify_speaker_by_embedding,
    record_speaker_activity,
    resolve_speaker_for_utterance,
)

router = APIRouter(prefix="/api", tags=["Meetings & Live Studio"])

RECORDINGS_DIR = Path(__file__).resolve().parent.parent.parent / "recordings"
RECORDINGS_DIR.mkdir(parents=True, exist_ok=True)


def _get_meeting_for_user(
    db: Session,
    meeting_id: str,
    user_id: str,
    x_workspace_id: Optional[str] = None,
) -> Meeting:
    ws_id = get_user_workspace_id(db, user_id, x_workspace_id)
    meeting = db.query(Meeting).filter(Meeting.id == meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found or access denied.")
    return meeting


def _normalize_text(text: str) -> str:
    return " ".join((text or "").lower().strip().split())


def _is_duplicate_segment(db: Session, meeting_id: str, speaker_label: str, text: str) -> bool:
    norm = _normalize_text(text)
    if not norm:
        return True
    recent = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.meeting_id == meeting_id, TranscriptSegment.is_final.is_(True))
        .order_by(TranscriptSegment.created_at.desc())
        .limit(8)
        .all()
    )
    for seg in recent:
        if seg.speaker_label == speaker_label and _normalize_text(seg.text) == norm:
            return True
    return False


def _synthesize_demo_wav(duration_seconds: int) -> bytes:
    """Generates a valid lightweight mono 8kHz WAV stream matching meeting duration for Demo Playback."""
    dur = max(10, min(180, int(duration_seconds or 60)))
    sample_rate = 8000
    num_samples = dur * sample_rate
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        # Write clean low-amplitude silent frames in chunks so memory stays tiny
        chunk = struct.pack("<h", 0) * 8000
        for _ in range(num_samples // 8000):
            wf.writeframes(chunk)
    return buf.getvalue()


# --- Projects ---
@router.get("/projects", response_model=List[ProjectOut])
def list_projects(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    return db.query(Project).filter(Project.workspace_id == ws_id).order_by(Project.created_at.desc()).all()


@router.post("/projects", response_model=ProjectOut, status_code=status.HTTP_201_CREATED)
def create_project(
    payload: ProjectCreate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    project = Project(
        workspace_id=ws_id,
        name=payload.name.strip(),
        description=payload.description.strip(),
        color=payload.color,
        created_by=current_user.id,
    )
    db.add(project)
    db.commit()
    db.refresh(project)
    return project


# --- Meetings CRUD ---
@router.post("/meetings/{meeting_id}/invite", response_model=dict)
def create_invite(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Generate (or reuse) an invite token for a meeting and return the guest URL.
    Only the meeting owner can create an invite.
    """
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    meeting = db.query(Meeting).filter(Meeting.id == meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found")
    if meeting.owner_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the meeting owner can create an invite")
    if not meeting.invite_token:
        meeting.invite_token = secrets.token_urlsafe(16)
        db.add(meeting)
        db.commit()
        db.refresh(meeting)
    guest_url = f"{settings.FRONTEND_URL}/meet/{meeting.invite_token}"
    return {"invite_url": guest_url}

@router.get("/meetings/invite/{token}", response_model=MeetingOut)
def get_meeting_by_token(
    token: str,
    db: Session = Depends(get_db),
):
    """Resolve a meeting via its invite token.
    Returns the meeting details (including ID) if token is valid.
    """
    meeting = db.query(Meeting).filter(Meeting.invite_token == token).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Invalid invite token")
    return meeting


@router.post("/meetings", response_model=MeetingOut, status_code=status.HTTP_201_CREATED)
def create_meeting(
    payload: MeetingCreate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    if payload.project_id:
        proj = db.query(Project).filter(Project.id == payload.project_id, Project.workspace_id == ws_id).first()
        if not proj:
            raise HTTPException(status_code=404, detail="Project not found in workspace.")

    meeting = Meeting(
        workspace_id=ws_id,
        project_id=payload.project_id,
        owner_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        recording_source=payload.recording_source,
        template_type=payload.template_type,
        language=payload.language,
        summary_language=payload.summary_language,
        consent_acknowledged=payload.consent_acknowledged,
        is_demo=(payload.recording_source == "demo"),
        status="scheduled",
    )
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return meeting
def create_meeting(
    payload: MeetingCreate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    if payload.project_id:
        proj = db.query(Project).filter(Project.id == payload.project_id, Project.workspace_id == ws_id).first()
        if not proj:
            raise HTTPException(status_code=404, detail="Project not found in workspace.")

    meeting = Meeting(
        workspace_id=ws_id,
        project_id=payload.project_id,
        owner_id=current_user.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        recording_source=payload.recording_source,
        template_type=payload.template_type,
        language=payload.language,
        summary_language=payload.summary_language,
        consent_acknowledged=payload.consent_acknowledged,
        is_demo=(payload.recording_source == "demo"),
        status="scheduled",
    )
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return meeting


@router.get("/meetings", response_model=List[MeetingOut])
def list_meetings(
    search: Optional[str] = None,
    project_id: Optional[str] = None,
    participant: Optional[str] = None,
    status_filter: Optional[str] = Query(default=None, alias="status"),
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    q = db.query(Meeting).filter(Meeting.workspace_id == ws_id)

    if search:
        like = f"%{search.strip()}%"
        q = q.filter(Meeting.title.ilike(like) | Meeting.description.ilike(like))
    if project_id:
        q = q.filter(Meeting.project_id == project_id)
    if status_filter:
        q = q.filter(Meeting.status == status_filter)
    else:
        q = q.filter(Meeting.status != "archived")
    if date_from:
        try:
            q = q.filter(Meeting.created_at >= datetime.fromisoformat(date_from))
        except ValueError:
            pass
    if date_to:
        try:
            q = q.filter(Meeting.created_at <= datetime.fromisoformat(date_to))
        except ValueError:
            pass
    if participant:
        part_meeting_ids = [
            row[0]
            for row in db.query(MeetingParticipant.meeting_id)
            .filter(MeetingParticipant.display_name.ilike(f"%{participant.strip()}%"))
            .all()
        ]
        q = q.filter(Meeting.id.in_(part_meeting_ids)) if part_meeting_ids else q.filter(Meeting.id == "none")

    return q.order_by(Meeting.created_at.desc()).offset(offset).limit(limit).all()


# --- Meeting Comparison Engine (Phase 5) ---
@router.post("/meetings/compare")
def compare_meetings(
    payload: MeetingCompareRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    meetings = (
        db.query(Meeting)
        .filter(Meeting.workspace_id == ws_id, Meeting.id.in_(payload.meeting_ids))
        .order_by(Meeting.created_at.asc())
        .all()
    )
    if len(meetings) < 2:
        raise HTTPException(status_code=404, detail="Select at least two valid workspace meetings to compare.")

    meeting_map = {m.id: m for m in meetings}
    ordered_ids = [m.id for m in meetings]
    baseline_id = ordered_ids[0]
    later_ids = set(ordered_ids[1:])

    all_decisions = (
        db.query(Decision)
        .filter(Decision.workspace_id == ws_id, Decision.meeting_id.in_(ordered_ids))
        .order_by(Decision.decision_date.asc())
        .all()
    )
    all_commitments = (
        db.query(Commitment)
        .filter(Commitment.workspace_id == ws_id, Commitment.meeting_id.in_(ordered_ids))
        .all()
    )
    all_tasks = (
        db.query(Task)
        .filter(Task.workspace_id == ws_id, Task.meeting_id.in_(ordered_ids))
        .all()
    )
    all_risks = (
        db.query(Risk)
        .filter(Risk.workspace_id == ws_id, Risk.meeting_id.in_(ordered_ids))
        .all()
    )
    all_questions = (
        db.query(UnresolvedQuestion)
        .filter(UnresolvedQuestion.workspace_id == ws_id, UnresolvedQuestion.meeting_id.in_(ordered_ids))
        .all()
    )

    by_topic: Dict[str, List[Decision]] = {}
    for d in all_decisions:
        key = (d.topic_key or d.title).lower().strip()
        by_topic.setdefault(key, []).append(d)

    new_decisions = []
    modified_decisions = []
    unchanged_decisions = []

    def _dec_ev(d: Decision) -> Dict[str, Any]:
        return {
            "id": d.id,
            "meeting_id": d.meeting_id,
            "meeting_title": meeting_map[d.meeting_id].title,
            "transcript_segment_id": d.transcript_segment_id,
            "speaker": d.speaker,
            "timestamp_seconds": d.timestamp_seconds,
            "title": d.title,
            "decision_value": d.decision_value,
            "status": d.status,
            "evidence_excerpt": d.evidence_excerpt,
            "confidence": d.confidence,
        }

    for _key, decs in by_topic.items():
        if len(decs) == 1:
            d = decs[0]
            if d.meeting_id in later_ids:
                new_decisions.append(_dec_ev(d))
            else:
                unchanged_decisions.append(_dec_ev(d))
        else:
            first, last = decs[0], decs[-1]
            if (first.decision_value or "").strip().lower() != (last.decision_value or "").strip().lower():
                modified_decisions.append({
                    "topic": last.title,
                    "previous": _dec_ev(first),
                    "current": _dec_ev(last),
                })
            else:
                unchanged_decisions.append(_dec_ev(last))

    completed_commitments = []
    pending_commitments = []
    for c in all_commitments:
        entry = {
            "id": c.id,
            "meeting_id": c.meeting_id,
            "meeting_title": meeting_map[c.meeting_id].title,
            "transcript_segment_id": c.transcript_segment_id,
            "owner_name": c.owner_name,
            "task_description": c.task_description,
            "deadline_label": c.deadline_label,
            "status": c.status,
            "timestamp_seconds": c.timestamp_seconds,
            "evidence_excerpt": c.evidence_excerpt,
        }
        if c.status == "Completed":
            completed_commitments.append(entry)
        else:
            pending_commitments.append(entry)

    overdue_tasks = [
        {
            "id": t.id,
            "meeting_id": t.meeting_id,
            "meeting_title": meeting_map[t.meeting_id].title if t.meeting_id in meeting_map else "",
            "title": t.title,
            "assigned_to": t.assigned_to,
            "due_label": t.due_label,
            "priority": t.priority,
            "status": t.status,
        }
        for t in all_tasks
        if t.status != "Done"
    ]

    new_risks = [
        {
            "id": r.id,
            "meeting_id": r.meeting_id,
            "meeting_title": meeting_map[r.meeting_id].title,
            "transcript_segment_id": r.transcript_segment_id,
            "title": r.title,
            "risk_level": r.risk_level,
            "explanation": r.explanation,
            "evidence_excerpt": r.evidence_excerpt,
            "timestamp_seconds": r.timestamp_seconds,
            "is_ai_prediction": r.is_ai_prediction,
        }
        for r in all_risks
        if r.meeting_id in later_ids or len(meetings) == 2 and r.meeting_id != baseline_id
    ]
    if not new_risks:
        new_risks = [
            {
                "id": r.id,
                "meeting_id": r.meeting_id,
                "meeting_title": meeting_map[r.meeting_id].title,
                "transcript_segment_id": r.transcript_segment_id,
                "title": r.title,
                "risk_level": r.risk_level,
                "explanation": r.explanation,
                "evidence_excerpt": r.evidence_excerpt,
                "timestamp_seconds": r.timestamp_seconds,
                "is_ai_prediction": r.is_ai_prediction,
            }
            for r in all_risks
        ]

    resolved_questions = [
        {
            "id": q.id,
            "meeting_id": q.meeting_id,
            "meeting_title": meeting_map[q.meeting_id].title,
            "question": q.question,
            "answer_text": q.answer_text,
            "status": q.status,
            "timestamp_seconds": q.timestamp_seconds,
        }
        for q in all_questions
        if q.status == "Resolved"
    ]
    unresolved_questions = [
        {
            "id": q.id,
            "meeting_id": q.meeting_id,
            "meeting_title": meeting_map[q.meeting_id].title,
            "question": q.question,
            "asked_by": q.asked_by,
            "status": q.status,
            "timestamp_seconds": q.timestamp_seconds,
        }
        for q in all_questions
        if q.status == "Unresolved"
    ]

    return {
        "meetings": [
            {"id": m.id, "title": m.title, "created_at": m.created_at, "is_demo": m.is_demo}
            for m in meetings
        ],
        "new_decisions": new_decisions,
        "modified_decisions": modified_decisions,
        "unchanged_decisions": unchanged_decisions,
        "completed_commitments": completed_commitments,
        "pending_commitments": pending_commitments,
        "overdue_tasks": overdue_tasks,
        "new_risks": new_risks,
        "resolved_questions": resolved_questions,
        "unresolved_questions": unresolved_questions,
    }


@router.get("/meetings/{meeting_id}")
def get_meeting_detail(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    participants = (
        db.query(MeetingParticipant)
        .filter(MeetingParticipant.meeting_id == meeting.id)
        .order_by(MeetingParticipant.speaker_label)
        .all()
    )
    segments = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.meeting_id == meeting.id)
        .order_by(TranscriptSegment.start_time_seconds, TranscriptSegment.created_at)
        .all()
    )
    highlights = (
        db.query(MeetingHighlight)
        .filter(MeetingHighlight.meeting_id == meeting.id)
        .order_by(MeetingHighlight.timestamp_seconds)
        .all()
    )
    decisions = db.query(Decision).filter(Decision.meeting_id == meeting.id).all()
    commitments = db.query(Commitment).filter(Commitment.meeting_id == meeting.id).all()
    risks = db.query(Risk).filter(Risk.meeting_id == meeting.id).all()
    questions = db.query(UnresolvedQuestion).filter(UnresolvedQuestion.meeting_id == meeting.id).all()

    return {
        "meeting": MeetingOut.model_validate(meeting),
        "participants": [ParticipantOut.model_validate(p) for p in participants],
        "segments": [TranscriptSegmentOut.model_validate(s) for s in segments],
        "highlights": [HighlightOut.model_validate(h) for h in highlights],
        "decisions_count": len(decisions),
        "commitments_count": len(commitments),
        "risks_count": len(risks),
        "questions_count": len(questions),
    }


@router.patch("/meetings/{meeting_id}", response_model=MeetingOut)
def update_meeting(
    meeting_id: str,
    payload: MeetingUpdate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    if payload.title is not None:
        meeting.title = payload.title.strip()
    if payload.description is not None:
        meeting.description = payload.description.strip()
    if payload.project_id is not None:
        meeting.project_id = payload.project_id or None
    if payload.status is not None:
        meeting.status = payload.status
    if payload.template_type is not None:
        meeting.template_type = payload.template_type
    if payload.language is not None:
        meeting.language = payload.language
    if payload.summary_language is not None:
        meeting.summary_language = payload.summary_language
    db.commit()
    db.refresh(meeting)
    return meeting


@router.delete("/meetings/{meeting_id}")
def delete_meeting(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    db.delete(meeting)
    db.commit()
    return {"deleted": True, "meeting_id": meeting_id}


# --- Audio Storage & AI Playback (Phase 6) ---
@router.post("/meetings/{meeting_id}/audio")
async def upload_meeting_audio(
    meeting_id: str,
    file: UploadFile = File(...),
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    ext = ".wav" if "wav" in (file.content_type or "") else ".webm"
    target = RECORDINGS_DIR / f"{meeting.id}{ext}"
    content = await file.read()
    target.write_bytes(content)
    meeting.audio_url = f"/api/meetings/{meeting.id}/audio"
    meeting.audio_mime_type = file.content_type or "audio/webm"
    db.commit()
    return {"audio_url": meeting.audio_url, "size_bytes": len(content)}


@router.get("/meetings/{meeting_id}/audio")
def get_meeting_audio(
    meeting_id: str,
    token: Optional[str] = Query(default=None),
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
):
    # Support token via query param (for HTML5 <audio src="...?token=...">) or Authorization header
    raw_token = token
    if not raw_token and authorization and authorization.lower().startswith("bearer "):
        raw_token = authorization.split(" ", 1)[1]
    if not raw_token:
        raise HTTPException(status_code=401, detail="Authentication required for audio playback.")
    payload = decode_token(raw_token)
    user_id = str(payload["sub"])
    meeting = _get_meeting_for_user(db, meeting_id, user_id)

    for ext, mime in ((".webm", "audio/webm"), (".wav", "audio/wav")):
        path = RECORDINGS_DIR / f"{meeting.id}{ext}"
        if path.exists():
            return FileResponse(path, media_type=meeting.audio_mime_type or mime)

    # Fallback synthesized WAV timeline for Demo / text-assisted meetings so playback seeking always works
    wav_bytes = _synthesize_demo_wav(meeting.duration_seconds or 150)
    return Response(content=wav_bytes, media_type="audio/wav")


# --- Recording lifecycle ---
@router.post("/meetings/{meeting_id}/recording/start", response_model=MeetingOut)
def start_recording(
    meeting_id: str,
    recording_source: Optional[str] = None,
    language: Optional[str] = None,
    consent_acknowledged: bool = True,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not consent_acknowledged:
        raise HTTPException(
            status_code=400,
            detail="Explicit recording consent notice acknowledgment is required before capturing audio.",
        )
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    meeting.status = "recording"
    meeting.consent_acknowledged = True
    if recording_source in ("microphone", "browser_tab", "demo"):
        meeting.recording_source = recording_source
    if language and language.strip():
        meeting.language = language.strip().lower()
    if not meeting.started_at:
        meeting.started_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(meeting)
    return meeting


@router.post("/meetings/{meeting_id}/recording/stop", response_model=MeetingOut)
def stop_recording(
    meeting_id: str,
    duration_seconds: Optional[int] = None,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    meeting.status = "completed"
    meeting.ended_at = datetime.now(timezone.utc)
    if duration_seconds is not None and duration_seconds >= 0:
        meeting.duration_seconds = duration_seconds
    elif meeting.started_at:
        started = meeting.started_at
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        meeting.duration_seconds = max(1, int((meeting.ended_at - started).total_seconds()))
    db.commit()
    db.refresh(meeting)
    return meeting


# --- Transcript Segments & Speaker Diarization ---
def _ensure_participant(db: Session, meeting_id: str, speaker_label: str, display_name: Optional[str] = None) -> MeetingParticipant:
    p = (
        db.query(MeetingParticipant)
        .filter(MeetingParticipant.meeting_id == meeting_id, MeetingParticipant.speaker_label == speaker_label)
        .first()
    )
    if not p:
        p = MeetingParticipant(
            meeting_id=meeting_id,
            speaker_label=speaker_label,
            display_name=display_name or speaker_label,
            is_verified=False,
        )
        db.add(p)
        db.flush()
    return p


@router.post("/meetings/{meeting_id}/segments", response_model=TranscriptSegmentOut, status_code=201)
async def add_transcript_segment(
    meeting_id: str,
    payload: TranscriptSegmentCreate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    participant = _ensure_participant(db, meeting.id, payload.speaker_label, payload.speaker_name)
    seg = TranscriptSegment(
        meeting_id=meeting.id,
        speaker_label=payload.speaker_label,
        speaker_name=payload.speaker_name or participant.display_name,
        text=payload.text.strip(),
        language=payload.language,
        start_time_seconds=payload.start_time_seconds,
        end_time_seconds=max(payload.start_time_seconds + 2.0, payload.end_time_seconds),
        is_final=payload.is_final,
        confidence=payload.confidence,
        provider=payload.provider,
    )
    db.add(seg)
    await index_segment_embedding(db, seg)
    participant.speaking_seconds += max(2, int(seg.end_time_seconds - seg.start_time_seconds))
    db.commit()
    db.refresh(seg)
    return seg


@router.patch("/meetings/{meeting_id}/speakers")
def rename_speaker(
    meeting_id: str,
    payload: SpeakerRenameRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    participant = _ensure_participant(db, meeting.id, payload.speaker_label, payload.display_name)
    participant.display_name = payload.display_name.strip()
    db.query(TranscriptSegment).filter(
        TranscriptSegment.meeting_id == meeting.id,
        TranscriptSegment.speaker_label == payload.speaker_label,
    ).update({"speaker_name": payload.display_name.strip()})
    db.commit()
    return {"speaker_label": payload.speaker_label, "display_name": participant.display_name, "is_verified": False}


# --- Smart Highlights ---
@router.post("/meetings/{meeting_id}/highlights", response_model=HighlightOut, status_code=201)
def create_highlight(
    meeting_id: str,
    payload: HighlightCreate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    hl = MeetingHighlight(
        meeting_id=meeting.id,
        created_by=current_user.id,
        speaker=payload.speaker,
        transcript_segment=payload.transcript_segment,
        category=payload.category,
        timestamp_seconds=payload.timestamp_seconds,
        note=payload.note,
    )
    db.add(hl)
    db.commit()
    db.refresh(hl)
    return hl


@router.delete("/meetings/{meeting_id}/highlights/{highlight_id}")
def delete_highlight(
    meeting_id: str,
    highlight_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    hl = db.query(MeetingHighlight).filter(MeetingHighlight.id == highlight_id, MeetingHighlight.meeting_id == meeting.id).first()
    if not hl:
        raise HTTPException(status_code=404, detail="Highlight not found.")
    db.delete(hl)
    db.commit()
    return {"deleted": True}


@router.post("/meetings/{meeting_id}/highlights/suggest")
def suggest_highlights(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    decisions = db.query(Decision).filter(Decision.meeting_id == meeting.id).all()
    commitments = db.query(Commitment).filter(Commitment.meeting_id == meeting.id).all()
    risks = db.query(Risk).filter(Risk.meeting_id == meeting.id).all()
    questions = db.query(UnresolvedQuestion).filter(UnresolvedQuestion.meeting_id == meeting.id).all()

    suggestions: List[Dict[str, Any]] = []
    for d in decisions[:4]:
        suggestions.append({
            "speaker": d.speaker,
            "transcript_segment": d.evidence_excerpt or f"{d.title}: {d.decision_value}",
            "category": "Important Decision",
            "timestamp_seconds": d.timestamp_seconds,
            "note": f"Decision ({d.status}): {d.title}",
        })
    for c in commitments[:4]:
        suggestions.append({
            "speaker": c.owner_name,
            "transcript_segment": c.evidence_excerpt or c.task_description,
            "category": "Action Item",
            "timestamp_seconds": c.timestamp_seconds,
            "note": f"Deadline: {c.deadline_label or 'TBD'}",
        })
    for r in risks[:3]:
        suggestions.append({
            "speaker": "AI Risk Radar",
            "transcript_segment": r.evidence_excerpt or r.explanation,
            "category": "Risk",
            "timestamp_seconds": r.timestamp_seconds,
            "note": f"[{r.risk_level}] {r.title}",
        })
    for q in questions[:3]:
        suggestions.append({
            "speaker": q.asked_by,
            "transcript_segment": q.question,
            "category": "Question",
            "timestamp_seconds": q.timestamp_seconds,
            "note": f"Status: {q.status}",
        })

    suggestions.sort(key=lambda item: float(item.get("timestamp_seconds", 0.0)))
    return {"suggestions": suggestions}


# --- AI Meeting Summary (10-Section Validated JSON + Evidence Grounding) ---
@router.post("/meetings/{meeting_id}/generate-summary")
async def generate_meeting_summary(
    meeting_id: str,
    summary_language: Optional[str] = None,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    segments = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.meeting_id == meeting.id, TranscriptSegment.is_final.is_(True))
        .order_by(TranscriptSegment.start_time_seconds)
        .all()
    )
    target_lang = summary_language or meeting.summary_language or "en"
    meeting.summary_language = target_lang
    meeting.summary_error = None

    llm = get_llm_provider()
    seg_dicts = [
        {
            "id": s.id,
            "speaker_label": s.speaker_label,
            "speaker_name": s.speaker_name,
            "text": s.text,
            "start_time_seconds": s.start_time_seconds,
        }
        for s in segments
    ]
    try:
        try:
            summary_payload = await llm.generate_meeting_summary(
                meeting_title=meeting.title,
                segments=seg_dicts,
                summary_language=target_lang,
                template_type=meeting.template_type or "Team Meeting",
            )
            used_fallback = False
        except Exception as llm_exc:
            import logging
            logging.getLogger("vinxa").warning(
                "Primary LLM (%s) summary generation failed (%s); falling back to DeterministicDemoAIProvider.",
                getattr(llm, "name", "unknown"),
                llm_exc,
            )
            from app.services.providers.llm_provider import DeterministicDemoAIProvider

            fallback_llm = DeterministicDemoAIProvider()
            summary_payload = await fallback_llm.generate_meeting_summary(
                meeting_title=meeting.title,
                segments=seg_dicts,
                summary_language=target_lang,
                template_type=meeting.template_type or "Team Meeting",
            )
            used_fallback = True
        summary_dict = summary_payload.model_dump()
        if used_fallback:
            summary_dict["provider_fallback"] = True
        meeting.summary_json = summary_dict
        meeting.status = "completed"

        db.query(Decision).filter(Decision.meeting_id == meeting.id, Decision.is_ai_extracted.is_(True)).delete()
        db.query(Commitment).filter(Commitment.meeting_id == meeting.id).delete()
        db.query(UnresolvedQuestion).filter(UnresolvedQuestion.meeting_id == meeting.id).delete()
        db.query(Risk).filter(Risk.meeting_id == meeting.id, Risk.is_ai_prediction.is_(True)).delete()
        db.flush()

        now_iso = datetime.now(timezone.utc).isoformat()
        new_decisions: List[Decision] = []
        for d in summary_payload.important_decisions:
            dec = Decision(
                workspace_id=meeting.workspace_id,
                project_id=meeting.project_id,
                meeting_id=meeting.id,
                title=d.title,
                description=d.description,
                topic_key=d.topic_key,
                decision_value=d.decision_value,
                speaker=d.speaker,
                speaker_id=d.speaker_id,
                transcript_segment_id=d.transcript_segment_id,
                timestamp_seconds=d.timestamp_seconds,
                status=d.status,
                evidence_excerpt=d.evidence_excerpt,
                is_ai_extracted=True,
                confidence=d.confidence,
                is_ambiguous=d.is_ambiguous,
                change_history_json=[
                    {
                        "timestamp": now_iso,
                        "actor": "VINXA AI Extraction",
                        "action": f"Extracted with status '{d.status}'"
                        + (" (Ambiguity flagged)" if d.is_ambiguous else ""),
                        "value": d.decision_value,
                    }
                ],
            )
            db.add(dec)
            db.flush()
            new_decisions.append(dec)
            detect_contradictions_for_decision(db, meeting.workspace_id, current_user.id, dec)

        for c in summary_payload.commitments:
            comm = Commitment(
                workspace_id=meeting.workspace_id,
                project_id=meeting.project_id,
                meeting_id=meeting.id,
                task_description=c.task_description,
                owner_name=c.owner_name,
                deadline_label=c.deadline_label,
                status="Pending",
                verified_by_user=False,
                evidence_excerpt=c.evidence_excerpt,
                timestamp_seconds=c.timestamp_seconds,
                transcript_segment_id=c.transcript_segment_id,
                speaker_id=c.speaker_id,
                confidence=c.confidence,
                history_json=[
                    {
                        "timestamp": now_iso,
                        "actor": "PromiseGuard AI",
                        "action": "Extracted commitment as Pending (unverified)",
                        "owner": c.owner_name,
                    }
                ],
            )
            db.add(comm)
            db.flush()
            db.add(
                Task(
                    workspace_id=meeting.workspace_id,
                    project_id=meeting.project_id,
                    meeting_id=meeting.id,
                    commitment_id=comm.id,
                    transcript_segment_id=c.transcript_segment_id,
                    speaker_id=c.speaker_id,
                    confidence=c.confidence,
                    title=c.task_description[:120],
                    description=f"Auto-extracted commitment from {meeting.title}",
                    assigned_to=c.owner_name,
                    due_label=c.deadline_label,
                    priority="High" if c.deadline_label != "TBD" else "Medium",
                    status="Todo",
                )
            )

        for q in summary_payload.unresolved_questions:
            db.add(
                UnresolvedQuestion(
                    workspace_id=meeting.workspace_id,
                    project_id=meeting.project_id,
                    meeting_id=meeting.id,
                    question=q.question,
                    asked_by=q.asked_by,
                    assigned_to=q.assigned_to,
                    status="Unresolved",
                    timestamp_seconds=q.timestamp_seconds,
                    transcript_segment_id=q.transcript_segment_id,
                    speaker_id=q.speaker_id,
                    confidence=q.confidence,
                )
            )

        for r in summary_payload.risks_and_blockers:
            db.add(
                Risk(
                    workspace_id=meeting.workspace_id,
                    project_id=meeting.project_id,
                    meeting_id=meeting.id,
                    title=r.title,
                    category=r.category,
                    risk_level=r.risk_level,
                    explanation=r.explanation,
                    evidence_excerpt=r.evidence_excerpt,
                    timestamp_seconds=r.timestamp_seconds,
                    suggested_mitigation=r.suggested_mitigation,
                    is_ai_prediction=True,
                    status="Open",
                    transcript_segment_id=r.transcript_segment_id,
                    speaker_id=r.speaker_id,
                    confidence=r.confidence,
                )
            )

        db.add(
            Notification(
                workspace_id=meeting.workspace_id,
                user_id=current_user.id,
                type="summary",
                title=f"AI Summary Ready: {meeting.title}",
                message=f"Extracted {len(new_decisions)} decisions and {len(summary_payload.commitments)} commitments.",
                link_url=f"/dashboard/meetings/{meeting.id}",
            )
        )
        db.commit()
        db.refresh(meeting)
        return {"meeting": MeetingOut.model_validate(meeting), "summary": summary_dict}
    except Exception as exc:
        meeting.summary_error = f"AI summary failed ({type(exc).__name__}): {exc}"
        db.commit()
        raise HTTPException(
            status_code=500,
            detail="AI summary processing failed, but your recording and transcript were preserved. You can retry.",
        )


# --- AI Follow-Up Generator (Phase 8) ---
@router.post("/meetings/{meeting_id}/generate-followup")
async def generate_meeting_followup(
    meeting_id: str,
    payload: FollowUpGenerateRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    decisions = db.query(Decision).filter(Decision.meeting_id == meeting.id).all()
    commitments = db.query(Commitment).filter(Commitment.meeting_id == meeting.id).all()
    risks = db.query(Risk).filter(Risk.meeting_id == meeting.id).all()
    segments = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.meeting_id == meeting.id)
        .order_by(TranscriptSegment.start_time_seconds)
        .all()
    )

    llm = get_llm_provider()
    content = await llm.generate_followup(
        followup_type=payload.followup_type,
        tone=payload.tone,
        meeting_title=meeting.title,
        template_type=meeting.template_type or "Team Meeting",
        decisions=[
            {
                "title": d.title,
                "decision_value": d.decision_value,
                "status": d.status,
                "timestamp_seconds": d.timestamp_seconds,
            }
            for d in decisions
        ],
        commitments=[
            {
                "owner_name": c.owner_name,
                "task_description": c.task_description,
                "deadline_label": c.deadline_label,
                "status": c.status,
            }
            for c in commitments
        ],
        risks=[
            {"risk_level": r.risk_level, "title": r.title, "suggested_mitigation": r.suggested_mitigation}
            for r in risks
        ],
        segments=[
            {"speaker_name": s.speaker_name, "text": s.text, "start_time_seconds": s.start_time_seconds}
            for s in segments
        ],
    )
    return {
        "followup_type": payload.followup_type,
        "tone": payload.tone,
        "content": content,
        "provider_used": llm.name,
    }


@router.post("/meetings/{meeting_id}/followup/send")
def send_meeting_followup(
    meeting_id: str,
    payload: FollowUpSendRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not payload.user_approved:
        raise HTTPException(
            status_code=400,
            detail="Explicit user approval is required before sending follow-up emails.",
        )

    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    from app.services.email_service import (
        EmailDeliveryError,
        EmailNotConfiguredError,
        send_followup_email,
    )

    sent_to: List[str] = []
    for recipient in payload.recipients:
        try:
            send_followup_email(str(recipient), payload.subject.strip(), payload.body, meeting.title)
            sent_to.append(str(recipient))
        except EmailNotConfiguredError as exc:
            raise HTTPException(status_code=503, detail=str(exc))
        except EmailDeliveryError as exc:
            raise HTTPException(status_code=502, detail=str(exc))

    db.add(
        Notification(
            workspace_id=meeting.workspace_id,
            user_id=current_user.id,
            type="followup_sent",
            title="Follow-Up Email Sent",
            message=f"Sent '{payload.subject.strip()}' to {', '.join(sent_to)}.",
            link_url=f"/dashboard/meetings/{meeting.id}",
        )
    )
    db.commit()
    return {"sent": True, "recipients": sent_to}


# --- Export Transcript (Markdown / JSON) ---
@router.get("/meetings/{meeting_id}/export")
def export_meeting_transcript(
    meeting_id: str,
    format: str = Query(default="markdown", pattern="^(markdown|json|txt)$"),
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    segments = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.meeting_id == meeting.id)
        .order_by(TranscriptSegment.start_time_seconds)
        .all()
    )
    if format == "json":
        return {
            "meeting": MeetingOut.model_validate(meeting).model_dump(),
            "transcript": [TranscriptSegmentOut.model_validate(s).model_dump() for s in segments],
        }
    lines = [f"# {meeting.title}", f"Template: {meeting.template_type} | Status: {meeting.status} | Language: {meeting.language}", ""]
    if meeting.summary_json:
        lines.append("## Executive Summary")
        lines.append(meeting.summary_json.get("executive_summary", ""))
        lines.append("")
    lines.append("## Transcript")
    for s in segments:
        mins = int(s.start_time_seconds // 60)
        secs = int(s.start_time_seconds % 60)
        lines.append(f"[{mins:02d}:{secs:02d}] {s.speaker_name}: {s.text}")
    return {"filename": f"{meeting.title[:40].replace(' ', '_')}.md", "content": "\n".join(lines)}


# --- Real-Time Transcription WebSocket with Performance Telemetry & Dedupe ---
@router.websocket("/ws/meetings/{meeting_id}/transcription")
async def meeting_transcription_ws(
    websocket: WebSocket,
    meeting_id: str,
    token: str = Query(...),
):
    try:
        payload = decode_token(token)
        user_id = str(payload["sub"])
    except Exception:
        await websocket.close(code=4401)
        return

    db = SessionLocal()
    try:
        ws_id = get_user_workspace_id(db, user_id)
        meeting = db.query(Meeting).filter(Meeting.id == meeting_id, Meeting.workspace_id == ws_id).first()
        if not meeting:
            await websocket.close(code=4404)
            return

        await websocket.accept()
        stt = get_stt_provider()
        await websocket.send_json({
            "type": "connected",
            "meeting_id": meeting_id,
            "stt_provider": stt.name,
            "is_demo_provider": stt.is_demo,
            "diarization_status": "active" if stt.name in ("deepgram", "demo-simulation") else "single-channel",
            "speaker_verification_note": "AI speaker labels are unverified estimates until renamed or confirmed.",
        })

        chunk_idx = 0
        elapsed = float(meeting.duration_seconds or 0)
        last_client_sent_at: Optional[int] = None
        latency_samples: List[int] = []

        def _record_latency(client_sent_ms: Optional[int], processing_ms: int) -> Dict[str, Any]:
            now_ms = int(time.time() * 1000)
            e2e = max(1, (now_ms - client_sent_ms) if client_sent_ms else processing_ms)
            latency_samples.append(e2e)
            if len(latency_samples) > 50:
                latency_samples.pop(0)
            avg_ms = int(sum(latency_samples) / len(latency_samples))
            sorted_s = sorted(latency_samples)
            p95_ms = sorted_s[min(len(sorted_s) - 1, int(len(sorted_s) * 0.95))]
            stats = {
                "last_ms": e2e,
                "avg_ms": avg_ms,
                "p95_ms": p95_ms,
                "stt_processing_ms": processing_ms,
                "samples": len(latency_samples),
                "under_2s_target": avg_ms < 2000,
                "client_sent_at": client_sent_ms,
                "server_processed_at": now_ms,
            }
            meeting.latency_stats_json = stats
            return stats

        dg_ws = None
        dg_task = None
        dg_keepalive_task = None

        async def _keepalive_deepgram():
            nonlocal dg_ws
            while dg_ws is not None:
                await asyncio.sleep(4.0)
                if dg_ws is None:
                    break
                try:
                    await dg_ws.send(json.dumps({"type": "KeepAlive"}))
                except Exception:
                    break

        async def _pump_deepgram_results():
            nonlocal elapsed, dg_ws
            if not dg_ws:
                return
            dg_db = SessionLocal()
            speaker_name_cache: Dict[str, str] = {}
            try:
                dg_meeting = dg_db.query(Meeting).filter(Meeting.id == meeting_id).first()
                for p_row in dg_db.query(MeetingParticipant).filter(MeetingParticipant.meeting_id == meeting_id).all():
                    speaker_name_cache[p_row.speaker_label] = p_row.display_name
                async for raw_msg in dg_ws:
                    try:
                        payload_dg = json.loads(raw_msg)
                    except Exception:
                        continue
                    if payload_dg.get("type") != "Results":
                        continue
                    is_final_dg = bool(payload_dg.get("is_final", False))
                    channel = payload_dg.get("channel") or {}
                    alt = (channel.get("alternatives") or [{}])[0]
                    transcript_txt = (alt.get("transcript") or "").strip()
                    if not transcript_txt:
                        continue

                    words = alt.get("words") or []
                    turns: List[Dict[str, Any]] = []
                    if words and any("speaker" in w for w in words):
                        curr_sp = int(words[0].get("speaker", 0))
                        curr_words: List[str] = []
                        curr_start = float(words[0].get("start", elapsed))
                        for w in words:
                            sp = int(w.get("speaker", curr_sp))
                            tok = (w.get("punctuated_word") or w.get("word") or "").strip()
                            if not tok:
                                continue
                            if sp != curr_sp and curr_words:
                                turns.append({
                                    "speaker_label": f"Speaker {curr_sp + 1}",
                                    "text": " ".join(curr_words),
                                    "start": curr_start,
                                })
                                curr_words = []
                                curr_sp = sp
                                curr_start = float(w.get("start", elapsed))
                            curr_words.append(tok)
                        if curr_words:
                            turns.append({
                                "speaker_label": f"Speaker {curr_sp + 1}",
                                "text": " ".join(curr_words),
                                "start": curr_start,
                            })
                    else:
                        turns = [{"speaker_label": "Speaker 1", "text": transcript_txt, "start": elapsed}]

                    telemetry = _record_latency(last_client_sent_at, 120)
                    for turn in turns:
                        sp_lbl = turn["speaker_label"]
                        t_text = turn["text"]
                        ts_val = float(turn.get("start", elapsed))
                        if not is_final_dg:
                            # Fast path: stream interim words immediately with zero DB round-trips
                            await websocket.send_json({
                                "type": "transcript",
                                "telemetry": telemetry,
                                "segment": {
                                    "id": f"interim-{sp_lbl}",
                                    "meeting_id": meeting_id,
                                    "speaker_label": sp_lbl,
                                    "speaker_name": speaker_name_cache.get(sp_lbl, sp_lbl),
                                    "text": t_text,
                                    "start_time_seconds": ts_val,
                                    "end_time_seconds": ts_val + 2.0,
                                    "is_final": False,
                                    "confidence": float(alt.get("confidence", 0.94)),
                                    "provider": "deepgram",
                                    "is_demo": False,
                                },
                            })
                            continue

                        participant = _ensure_participant(dg_db, meeting_id, sp_lbl)
                        speaker_name_cache[sp_lbl] = participant.display_name
                        if _is_duplicate_segment(dg_db, meeting_id, sp_lbl, t_text):
                            continue
                        elapsed = max(elapsed + 1.0, ts_val + 1.0)
                        seg_id = str(uuid.uuid4())
                        await websocket.send_json({
                            "type": "transcript",
                            "telemetry": telemetry,
                            "segment": {
                                "id": seg_id,
                                "meeting_id": meeting_id,
                                "speaker_label": sp_lbl,
                                "speaker_name": participant.display_name,
                                "text": t_text,
                                "start_time_seconds": ts_val,
                                "end_time_seconds": ts_val + 2.0,
                                "is_final": True,
                                "confidence": float(alt.get("confidence", 0.94)),
                                "provider": "deepgram",
                                "is_demo": False,
                            },
                        })

                        seg = TranscriptSegment(
                            id=seg_id,
                            meeting_id=meeting_id,
                            speaker_label=sp_lbl,
                            speaker_name=participant.display_name,
                            text=t_text,
                            language=dg_meeting.language if dg_meeting else "en",
                            start_time_seconds=ts_val,
                            end_time_seconds=ts_val + 2.0,
                            is_final=True,
                            confidence=float(alt.get("confidence", 0.94)),
                            provider="deepgram",
                        )
                        dg_db.add(seg)
                        await index_segment_embedding(dg_db, seg)
                        participant.speaking_seconds += 2
                        participant.utterance_count = (participant.utterance_count or 0) + 1
                        participant.last_active_at = datetime.now(timezone.utc)
                        if dg_meeting:
                            record_speaker_activity(dg_db, dg_meeting, sp_lbl, participant.display_name, duration_seconds=2, confidence=seg.confidence)
                        dg_db.commit()
            except Exception as exc:
                import logging
                logging.getLogger("vinxa").warning("Deepgram stream closed/error: %s", exc)
                try:
                    await websocket.send_json({"type": "provider_error", "detail": f"Deepgram stream error: {exc}"})
                except Exception:
                    pass
            finally:
                dg_ws = None
                dg_db.close()

        async def _open_deepgram_stream() -> bool:
            nonlocal dg_ws, dg_task, dg_keepalive_task
            if not (stt.name == "deepgram" and settings.DEEPGRAM_API_KEY):
                return False
            raw_lang = (meeting.language or "auto").lower()
            dg_lang = "multi" if raw_lang in ("auto", "hinglish", "multi") else raw_lang
            dg_model = "nova-3" if dg_lang in ("multi", "hi") else "nova-2"
            dg_url = (
                f"wss://api.deepgram.com/v1/listen?model={dg_model}&diarize=true"
                f"&punctuate=true&smart_format=true&interim_results=true&endpointing=150&language={dg_lang}"
            )
            try:
                if dg_task is not None and not dg_task.done():
                    dg_task.cancel()
                if dg_keepalive_task is not None and not dg_keepalive_task.done():
                    dg_keepalive_task.cancel()
                dg_ws = await websockets.connect(
                    dg_url,
                    additional_headers={"Authorization": f"Token {settings.DEEPGRAM_API_KEY}"},
                )
                dg_task = asyncio.create_task(_pump_deepgram_results())
                dg_keepalive_task = asyncio.create_task(_keepalive_deepgram())
                return True
            except Exception as exc:
                dg_ws = None
                await websocket.send_json({
                    "type": "provider_error",
                    "detail": f"Deepgram live stream connection failed: {exc}",
                })
                return False

        await _open_deepgram_stream()

        while True:
            msg = await websocket.receive()
            if msg["type"] == "websocket.disconnect":
                break

            if "bytes" in msg and msg["bytes"] is not None:
                chunk_idx += 1
                t0 = time.perf_counter()
                audio_bytes = msg["bytes"]
                if stt.name == "deepgram" and settings.DEEPGRAM_API_KEY:
                    if dg_ws is None:
                        await _open_deepgram_stream()
                    if dg_ws is not None:
                        try:
                            await dg_ws.send(audio_bytes)
                        except Exception:
                            dg_ws = None
                            if await _open_deepgram_stream() and dg_ws is not None:
                                try:
                                    await dg_ws.send(audio_bytes)
                                except Exception as exc:
                                    await websocket.send_json({
                                        "type": "provider_error",
                                        "detail": f"Deepgram stream send error: {exc}",
                                    })
                    continue
                try:
                    result = await stt.transcribe_chunk(
                        audio_bytes=audio_bytes,
                        language=meeting.language or "en",
                        chunk_index=chunk_idx,
                    )
                    proc_ms = max(1, int((time.perf_counter() - t0) * 1000))
                    if result:
                        turns = result.get("turns") or [
                            {"speaker_label": result["speaker_label"], "text": result["text"]}
                        ]
                        telemetry = _record_latency(last_client_sent_at, proc_ms)
                        for turn in turns:
                            sp_turn_label = turn["speaker_label"]
                            turn_text = turn["text"]
                            if result.get("is_final", True) and _is_duplicate_segment(db, meeting.id, sp_turn_label, turn_text):
                                await websocket.send_json({"type": "duplicate_skipped", "reason": "Duplicate segment prevented"})
                                continue
                            elapsed += 2.0
                            participant = _ensure_participant(db, meeting.id, sp_turn_label)
                            seg = TranscriptSegment(
                                meeting_id=meeting.id,
                                speaker_label=sp_turn_label,
                                speaker_name=participant.display_name,
                                text=turn_text,
                                language=result.get("language", meeting.language),
                                start_time_seconds=elapsed,
                                end_time_seconds=elapsed + 2.0,
                                is_final=result.get("is_final", True),
                                confidence=result.get("confidence", 0.9),
                                provider=result.get("provider", stt.name),
                            )
                            if seg.is_final and not result.get("is_demo"):
                                db.add(seg)
                                await index_segment_embedding(db, seg)
                                participant.speaking_seconds += 2
                                participant.utterance_count = (participant.utterance_count or 0) + 1
                                participant.last_active_at = datetime.now(timezone.utc)
                                record_speaker_activity(db, meeting, sp_turn_label, participant.display_name, duration_seconds=2, confidence=seg.confidence)
                                db.commit()
                                db.refresh(seg)
                            await websocket.send_json({
                                "type": "transcript",
                                "telemetry": telemetry,
                                "segment": {
                                    "id": seg.id or str(uuid.uuid4()),
                                    "meeting_id": meeting.id,
                                    "speaker_label": seg.speaker_label,
                                    "speaker_name": seg.speaker_name,
                                    "text": seg.text,
                                    "start_time_seconds": seg.start_time_seconds,
                                    "end_time_seconds": seg.end_time_seconds,
                                    "is_final": seg.is_final,
                                    "confidence": seg.confidence,
                                    "provider": seg.provider,
                                    "is_demo": bool(result.get("is_demo")),
                                },
                            })
                except Exception as exc:
                    await websocket.send_json({
                        "type": "provider_error",
                        "detail": f"STT provider error ({stt.name}): {exc}",
                    })

            elif "text" in msg and msg["text"]:
                try:
                    data = json.loads(msg["text"])
                except json.JSONDecodeError:
                    continue

                evt_type = data.get("type")
                if evt_type == "ping":
                    await websocket.send_json({"type": "pong", "client_sent_at": data.get("client_sent_at"), "server_ts": int(time.time() * 1000)})
                elif evt_type == "audio_meta":
                    last_client_sent_at = data.get("client_sent_at")
                elif evt_type == "transcript":
                    t0 = time.perf_counter()
                    text = (data.get("text") or "").strip()
                    if not text:
                        continue
                    sp_lbl = data.get("speaker_label") or "Speaker 1"
                    is_final = bool(data.get("is_final", True))
                    voice_emb = data.get("voice_embedding")
                    speaker_detection_event: Optional[Dict[str, Any]] = None

                    if is_final and isinstance(voice_emb, list) and len(voice_emb) >= 4 and not data.get("manual_override"):
                        sp_res = resolve_speaker_for_utterance(
                            db=db,
                            meeting=meeting,
                            embedding=voice_emb,
                            fallback_label=sp_lbl,
                            consent_granted=True,
                        )
                        sp_lbl = sp_res["speaker_label"]
                        if sp_res["needs_confirmation"] and sp_res["status"] in ("new_speaker", "uncertain"):
                            speaker_detection_event = {
                                "type": "speaker_detected",
                                "speaker_label": sp_res["speaker_label"],
                                "display_name": sp_res["display_name"],
                                "confidence": sp_res["confidence"],
                                "status": sp_res["status"],
                                "message": (
                                    f"New Speaker Detected ({sp_res['display_name']}). Who is speaking?"
                                    if sp_res["status"] == "new_speaker"
                                    else f"Uncertain voice match ({int(sp_res['confidence'] * 100)}%). Is {sp_res['display_name']} speaking?"
                                ),
                            }

                    if is_final and _is_duplicate_segment(db, meeting.id, sp_lbl, text):
                        await websocket.send_json({"type": "duplicate_skipped", "reason": "Duplicate segment prevented"})
                        continue

                    ts = float(data.get("start_time_seconds", elapsed))
                    if is_final:
                        elapsed = max(elapsed + 2.0, ts + 2.0)
                    participant = _ensure_participant(db, meeting.id, sp_lbl)
                    provider_tag = data.get("provider") or "web-speech-assist"

                    if is_final:
                        seg = TranscriptSegment(
                            meeting_id=meeting.id,
                            speaker_label=sp_lbl,
                            speaker_name=participant.display_name,
                            text=text,
                            language=data.get("language") or meeting.language,
                            start_time_seconds=ts,
                            end_time_seconds=ts + 3.0,
                            is_final=True,
                            confidence=float(data.get("confidence", 0.93)),
                            provider=provider_tag,
                        )
                        db.add(seg)
                        await index_segment_embedding(db, seg)
                        participant.speaking_seconds += 3
                        participant.utterance_count = (participant.utterance_count or 0) + 1
                        participant.last_active_at = datetime.now(timezone.utc)
                        record_speaker_activity(db, meeting, sp_lbl, participant.display_name, duration_seconds=3, confidence=float(data.get("confidence", 0.93)))
                        proc_ms = max(1, int((time.perf_counter() - t0) * 1000))
                        telemetry = _record_latency(data.get("client_sent_at"), proc_ms)
                        db.commit()
                        db.refresh(seg)
                        seg_id = seg.id
                    else:
                        seg_id = "interim"
                        proc_ms = max(1, int((time.perf_counter() - t0) * 1000))
                        telemetry = _record_latency(data.get("client_sent_at"), proc_ms)

                    await websocket.send_json({
                        "type": "transcript",
                        "telemetry": telemetry,
                        "segment": {
                            "id": seg_id,
                            "meeting_id": meeting.id,
                            "speaker_label": sp_lbl,
                            "speaker_name": participant.display_name,
                            "text": text,
                            "start_time_seconds": ts,
                            "end_time_seconds": ts + 3.0,
                            "is_final": is_final,
                            "confidence": 0.93,
                            "provider": provider_tag,
                            "is_demo": False,
                        },
                    })
                    if speaker_detection_event:
                        await websocket.send_json(speaker_detection_event)
                elif evt_type == "run_demo_stream":
                    scenario = data.get("scenario", "meeting1")
                    script = DemoSTTProvider.SAMPLE_SCRIPTS.get(scenario, DemoSTTProvider.SAMPLE_SCRIPTS["meeting1"])
                    for idx, line in enumerate(script):
                        t0 = time.perf_counter()
                        ts = elapsed + idx * 8.0 + 4.0
                        words = line["text"].split(" ")
                        half_text = " ".join(words[: max(3, len(words) // 2)]) + "..."
                        sp_lbl = line["speaker"]
                        participant = _ensure_participant(db, meeting.id, sp_lbl)
                        await websocket.send_json({
                            "type": "transcript",
                            "telemetry": _record_latency(None, 45),
                            "segment": {
                                "id": f"partial-{idx}",
                                "meeting_id": meeting.id,
                                "speaker_label": sp_lbl,
                                "speaker_name": participant.display_name,
                                "text": half_text,
                                "start_time_seconds": ts,
                                "end_time_seconds": ts + 2.0,
                                "is_final": False,
                                "confidence": 0.85,
                                "provider": "demo-simulation",
                                "is_demo": True,
                            },
                        })
                        await asyncio.sleep(0.3)
                        seg = TranscriptSegment(
                            meeting_id=meeting.id,
                            speaker_label=sp_lbl,
                            speaker_name=participant.display_name,
                            text=line["text"],
                            language=meeting.language,
                            start_time_seconds=ts,
                            end_time_seconds=ts + 6.0,
                            is_final=True,
                            confidence=0.97,
                            provider="demo-simulation",
                        )
                        db.add(seg)
                        await index_segment_embedding(db, seg)
                        participant.speaking_seconds += 6
                        participant.utterance_count = (participant.utterance_count or 0) + 1
                        participant.last_active_at = datetime.now(timezone.utc)
                        record_speaker_activity(db, meeting, line["speaker"], participant.display_name, duration_seconds=6, confidence=0.97)
                        proc_ms = max(1, int((time.perf_counter() - t0) * 1000))
                        telemetry = _record_latency(None, proc_ms)
                        db.commit()
                        db.refresh(seg)
                        await websocket.send_json({
                            "type": "transcript",
                            "telemetry": telemetry,
                            "segment": {
                                "id": seg.id,
                                "meeting_id": meeting.id,
                                "speaker_label": seg.speaker_label,
                                "speaker_name": seg.speaker_name,
                                "text": seg.text,
                                "start_time_seconds": seg.start_time_seconds,
                                "end_time_seconds": seg.end_time_seconds,
                                "is_final": True,
                                "confidence": seg.confidence,
                                "provider": "demo-simulation",
                                "is_demo": True,
                            },
                        })
                        await asyncio.sleep(0.3)
                    elapsed += len(script) * 8.0
                    await websocket.send_json({"type": "demo_stream_complete", "scenario": scenario})
    except WebSocketDisconnect:
        pass
    finally:
        if dg_ws is not None:
            try:
                await dg_ws.send(json.dumps({"type": "CloseStream"}))
                await dg_ws.close()
            except Exception:
                pass
        if dg_keepalive_task is not None:
            dg_keepalive_task.cancel()
        if dg_task is not None:
            dg_task.cancel()
        db.close()


# ============================================================================
# Multi-Person Live Meeting Invite & WebRTC/Transcript Room Signaling
# ============================================================================
# In-memory room registry: meeting_id -> { peer_id: {"ws": WebSocket, "name": str, "role": str} }
LIVE_ROOMS: Dict[str, Dict[str, Dict[str, Any]]] = {}


@router.post("/meetings/{meeting_id}/invite-link")
def create_or_get_live_invite_link(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    meeting = db.query(Meeting).filter(Meeting.id == meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found.")

    inv = (
        db.query(MeetingInvitation)
        .filter(MeetingInvitation.meeting_id == meeting.id, MeetingInvitation.is_active.is_(True))
        .order_by(MeetingInvitation.created_at.desc())
        .first()
    )
    if inv:
        token = inv.invite_token
    elif meeting.invite_token:
        token = meeting.invite_token
        try:
            db.add(
                MeetingInvitation(
                    meeting_id=meeting.id,
                    created_by=current_user.id,
                    invite_token=token,
                    is_active=True,
                )
            )
            db.commit()
        except Exception:
            db.rollback()
            existing_inv = (
                db.query(MeetingInvitation)
                .filter(MeetingInvitation.meeting_id == meeting.id, MeetingInvitation.is_active.is_(True))
                .order_by(MeetingInvitation.created_at.desc())
                .first()
            )
            if existing_inv:
                token = existing_inv.invite_token
    else:
        existing_share = (
            db.query(SharedMeeting)
            .filter(SharedMeeting.meeting_id == meeting.id, SharedMeeting.is_active.is_(True))
            .order_by(SharedMeeting.created_at.desc())
            .first()
        )
        token = existing_share.share_token if existing_share else secrets.token_urlsafe(12)
        meeting.invite_token = token
        try:
            db.add(
                MeetingInvitation(
                    meeting_id=meeting.id,
                    created_by=current_user.id,
                    invite_token=token,
                    is_active=True,
                )
            )
            if not existing_share:
                db.add(
                    SharedMeeting(
                        meeting_id=meeting.id,
                        created_by=current_user.id,
                        share_token=token,
                        is_active=True,
                        include_transcript=True,
                    )
                )
            db.commit()
        except Exception:
            db.rollback()
            existing_inv = (
                db.query(MeetingInvitation)
                .filter(MeetingInvitation.meeting_id == meeting.id, MeetingInvitation.is_active.is_(True))
                .order_by(MeetingInvitation.created_at.desc())
                .first()
            )
            if existing_inv:
                token = existing_inv.invite_token

    return {
        "join_token": token,
        "join_url": f"{settings.FRONTEND_URL.rstrip('/')}/meet/{token}",
        "meeting_id": meeting.id,
        "meeting_title": meeting.title,
        "is_locked": bool(meeting.is_locked),
        "require_approval": bool(meeting.require_approval),
    }


def _resolve_meeting_by_token(db: Session, token: str) -> Optional[Meeting]:
    """Resolve a meeting from MeetingInvitation, SharedMeeting, or Meeting.invite_token, enforcing expiry."""
    now = datetime.now(timezone.utc)
    inv = (
        db.query(MeetingInvitation)
        .filter(MeetingInvitation.invite_token == token, MeetingInvitation.is_active.is_(True))
        .first()
    )
    if inv:
        if inv.expires_at:
            exp = inv.expires_at if inv.expires_at.tzinfo else inv.expires_at.replace(tzinfo=timezone.utc)
            if now > exp:
                return None
        return db.query(Meeting).filter(Meeting.id == inv.meeting_id).first()

    share = (
        db.query(SharedMeeting)
        .filter(SharedMeeting.share_token == token, SharedMeeting.is_active.is_(True))
        .first()
    )
    if share:
        if share.expires_at:
            exp = share.expires_at if share.expires_at.tzinfo else share.expires_at.replace(tzinfo=timezone.utc)
            if now > exp:
                return None
        return db.query(Meeting).filter(Meeting.id == share.meeting_id).first()

    return db.query(Meeting).filter(Meeting.invite_token == token).first()


async def _broadcast_room(meeting_id: str, payload: Dict[str, Any], exclude_peer_id: Optional[str] = None) -> None:
    room = LIVE_ROOMS.get(meeting_id, {})
    for pid, info in list(room.items()):
        if exclude_peer_id and pid == exclude_peer_id:
            continue
        try:
            await info["ws"].send_json(payload)
        except Exception:
            pass


@router.post("/meetings/{meeting_id}/invite-email")
def send_meeting_invite_email(
    meeting_id: str,
    payload: InviteEmailRequest,
    request: Request,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    meeting = db.query(Meeting).filter(Meeting.id == meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found.")

    inv_data = create_or_get_live_invite_link(meeting_id, x_workspace_id, current_user, db)
    origin = request.headers.get("origin") or settings.FRONTEND_URL
    join_url = f"{origin.rstrip('/')}/meet/{inv_data['join_token']}"

    from app.services.email_service import EmailDeliveryError, EmailNotConfiguredError, send_followup_email

    subject = f"Invitation: Join '{meeting.title}' on VINXA AI"
    body = (
        f"Hi,\n\n"
        f"{current_user.full_name or current_user.email} invited you to join the live meeting '{meeting.title}'.\n\n"
        f"Join Link: {join_url}\n\n"
        f"{payload.message.strip() if payload.message else ''}\n"
    ).strip()

    sent_to: List[str] = []
    for rec in payload.recipients:
        try:
            send_followup_email(str(rec), subject, body, meeting.title)
            sent_to.append(str(rec))
        except EmailNotConfiguredError as exc:
            raise HTTPException(status_code=503, detail=str(exc))
        except EmailDeliveryError as exc:
            raise HTTPException(status_code=502, detail=str(exc))
    return {"sent": True, "recipients": sent_to, "join_url": join_url}


@router.patch("/meetings/{meeting_id}/lock")
async def update_meeting_lock(
    meeting_id: str,
    payload: MeetingLockRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    meeting.is_locked = payload.is_locked
    if payload.require_approval is not None:
        meeting.require_approval = payload.require_approval
    db.commit()
    await _broadcast_room(
        meeting.id,
        {
            "type": "meeting_lock_changed",
            "is_locked": bool(meeting.is_locked),
            "require_approval": bool(meeting.require_approval),
        },
    )
    return {"is_locked": bool(meeting.is_locked), "require_approval": bool(meeting.require_approval)}


@router.get("/meetings/{meeting_id}/room-state")
def get_meeting_room_state(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    requests = (
        db.query(JoinRequest)
        .filter(JoinRequest.meeting_id == meeting.id)
        .order_by(JoinRequest.created_at.desc())
        .limit(50)
        .all()
    )
    peers = [
        {"peer_id": pid, "name": info["name"], "role": info["role"], "hand_raised": info.get("hand_raised", False)}
        for pid, info in LIVE_ROOMS.get(meeting.id, {}).items()
    ]
    return {
        "is_locked": bool(meeting.is_locked),
        "require_approval": bool(meeting.require_approval),
        "active_peers": peers,
        "join_requests": [
            {
                "id": r.id,
                "peer_id": r.peer_id,
                "display_name": r.display_name,
                "email": r.email,
                "status": r.status,
                "created_at": r.created_at,
            }
            for r in requests
        ],
    }


@router.post("/meetings/{meeting_id}/join-requests/{request_id}/decision")
async def decide_join_request(
    meeting_id: str,
    request_id: str,
    payload: HostJoinDecisionRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    jr = db.query(JoinRequest).filter(JoinRequest.id == request_id, JoinRequest.meeting_id == meeting.id).first()
    if not jr:
        raise HTTPException(status_code=404, detail="Join request not found.")

    if payload.action in ("approve", "reject", "kick"):
        status_map = {"approve": "approved", "reject": "rejected", "kick": "kicked"}
        jr.status = status_map[payload.action]
        jr.decided_by = current_user.id
        jr.decided_at = datetime.now(timezone.utc)
        db.commit()

    room = LIVE_ROOMS.get(meeting.id, {})
    target_peer = next((info for pid, info in room.items() if pid == jr.peer_id or info.get("request_id") == jr.id), None)

    if payload.action == "kick" and target_peer:
        try:
            await target_peer["ws"].send_json({"type": "kicked", "detail": "You were removed by the host."})
            await target_peer["ws"].close(code=4403)
        except Exception:
            pass
    elif payload.action == "mute" and target_peer:
        try:
            await target_peer["ws"].send_json({"type": "force_mute", "detail": "The host muted your microphone."})
        except Exception:
            pass

    await _broadcast_room(
        meeting.id,
        {
            "type": "join_decision",
            "request_id": jr.id,
            "peer_id": jr.peer_id,
            "display_name": jr.display_name,
            "status": jr.status,
            "action": payload.action,
        },
    )
    return {"id": jr.id, "status": jr.status, "peer_id": jr.peer_id}


@router.post("/meetings/{meeting_id}/peers/{peer_id}/moderate")
async def moderate_active_peer(
    meeting_id: str,
    peer_id: str,
    payload: HostJoinDecisionRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    room = LIVE_ROOMS.get(meeting.id, {})
    peer_info = room.get(peer_id)
    if not peer_info:
        raise HTTPException(status_code=404, detail="Participant is not currently connected.")

    if payload.action == "mute":
        await peer_info["ws"].send_json({"type": "force_mute", "detail": "The host muted your microphone."})
        return {"ok": True, "action": "mute", "peer_id": peer_id}

    if payload.action == "kick":
        if peer_info.get("request_id"):
            jr = db.query(JoinRequest).filter(JoinRequest.id == peer_info["request_id"]).first()
            if jr:
                jr.status = "kicked"
                db.commit()
        try:
            await peer_info["ws"].send_json({"type": "kicked", "detail": "You were removed by the host."})
            await peer_info["ws"].close(code=4403)
        except Exception:
            pass
        return {"ok": True, "action": "kick", "peer_id": peer_id}

    raise HTTPException(status_code=400, detail="Unsupported moderation action.")


@router.post("/meet/{token}/request-join")
async def request_join_meeting(
    token: str,
    payload: GuestJoinRequestCreate,
    db: Session = Depends(get_db),
):
    meeting = _resolve_meeting_by_token(db, token)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting invite link is invalid or expired.")
    if meeting.is_locked:
        raise HTTPException(status_code=403, detail="This meeting is locked by the host.")

    peer_id = uuid.uuid4().hex[:10]
    initial_status = "pending" if meeting.require_approval else "approved"
    jr = JoinRequest(
        meeting_id=meeting.id,
        peer_id=peer_id,
        display_name=payload.display_name.strip()[:60],
        email=str(payload.email) if payload.email else None,
        status=initial_status,
    )
    db.add(jr)
    db.commit()
    db.refresh(jr)

    await _broadcast_room(
        meeting.id,
        {
            "type": "join_request_new",
            "request": {
                "id": jr.id,
                "peer_id": jr.peer_id,
                "display_name": jr.display_name,
                "email": jr.email,
                "status": jr.status,
                "created_at": jr.created_at.isoformat() if jr.created_at else None,
            },
        },
    )
    return {
        "request_id": jr.id,
        "peer_id": jr.peer_id,
        "status": jr.status,
        "meeting_id": meeting.id,
    }


@router.get("/meet/{token}/request-status/{request_id}")
def get_join_request_status(token: str, request_id: str, db: Session = Depends(get_db)):
    meeting = _resolve_meeting_by_token(db, token)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting invite link is invalid or expired.")
    jr = db.query(JoinRequest).filter(JoinRequest.id == request_id, JoinRequest.meeting_id == meeting.id).first()
    if not jr:
        raise HTTPException(status_code=404, detail="Join request not found.")
    return {
        "request_id": jr.id,
        "peer_id": jr.peer_id,
        "status": jr.status,
        "is_locked": bool(meeting.is_locked),
    }


@router.get("/meetings/{meeting_id}/speakers", response_model=List[SpeakerProfileOut])
def list_speaker_profiles(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    return (
        db.query(SpeakerProfile)
        .filter(SpeakerProfile.meeting_id == meeting.id)
        .order_by(SpeakerProfile.created_at)
        .all()
    )


@router.post("/meetings/{meeting_id}/speakers/identify")
def identify_speaker(
    meeting_id: str,
    payload: SpeakerIdentifyRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    res = identify_speaker_by_embedding(
        db=db,
        meeting=meeting,
        embedding=payload.embedding,
        sample_seconds=payload.sample_seconds,
        consent_granted=payload.consent_granted,
    )
    return {
        "status": res["status"],
        "confidence": res["confidence"],
        "needs_confirmation": res["needs_confirmation"],
        "message": res["message"],
        "speaker_profile": SpeakerProfileOut.model_validate(res["speaker_profile"]),
    }


@router.post("/meetings/{meeting_id}/speakers/confirm", response_model=SpeakerProfileOut)
def confirm_speaker(
    meeting_id: str,
    payload: SpeakerConfirmRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    return confirm_or_rename_speaker(
        db=db,
        meeting=meeting,
        speaker_label=payload.speaker_label,
        new_name=payload.display_name,
        confirm=payload.confirm,
        merge_into_label=payload.merge_into_label,
    )


@router.delete("/meetings/{meeting_id}/speakers/{speaker_label}/embeddings")
def remove_speaker_voiceprints(
    meeting_id: str,
    speaker_label: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    meeting = _get_meeting_for_user(db, meeting_id, current_user.id, x_workspace_id)
    deleted = delete_speaker_embeddings(db, meeting, speaker_label)
    return {"deleted_embeddings": deleted, "speaker_label": speaker_label}


@router.get("/meet/{token}")
def get_live_meet_info(token: str, db: Session = Depends(get_db)):
    meeting = _resolve_meeting_by_token(db, token)
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting invite link is invalid or expired.")

    segments = (
        db.query(TranscriptSegment)
        .filter(TranscriptSegment.meeting_id == meeting.id, TranscriptSegment.is_final.is_(True))
        .order_by(TranscriptSegment.start_time_seconds)
        .limit(40)
        .all()
    )
    decisions = (
        db.query(Decision)
        .filter(Decision.meeting_id == meeting.id)
        .order_by(Decision.created_at.desc())
        .limit(10)
        .all()
    )
    commitments = (
        db.query(Commitment)
        .filter(Commitment.meeting_id == meeting.id)
        .order_by(Commitment.created_at.desc())
        .limit(10)
        .all()
    )
    risks_count = db.query(Risk).filter(Risk.meeting_id == meeting.id).count()
    room_peers = [
        {"peer_id": pid, "name": info["name"], "role": info["role"], "hand_raised": info.get("hand_raised", False)}
        for pid, info in LIVE_ROOMS.get(meeting.id, {}).items()
    ]
    return {
        "meeting_id": meeting.id,
        "title": meeting.title,
        "description": meeting.description,
        "template_type": meeting.template_type,
        "status": meeting.status,
        "is_locked": bool(meeting.is_locked),
        "require_approval": bool(meeting.require_approval),
        "active_peers": room_peers,
        "decisions_count": len(decisions),
        "commitments_count": len(commitments),
        "risks_count": risks_count,
        "recent_decisions": [
            {"id": d.id, "title": d.title, "status": d.status, "speaker": d.speaker}
            for d in decisions
        ],
        "recent_commitments": [
            {"id": c.id, "task_description": c.task_description, "owner_name": c.owner_name, "deadline_label": c.deadline_label}
            for c in commitments
        ],
        "recent_segments": [
            {
                "id": s.id,
                "meeting_id": s.meeting_id,
                "speaker_label": s.speaker_label,
                "speaker_name": s.speaker_name,
                "text": s.text,
                "start_time_seconds": s.start_time_seconds,
                "is_final": s.is_final,
                "confidence": s.confidence,
            }
            for s in segments
        ],
    }


@router.websocket("/ws/meet/{token}/room")
async def live_meet_room_websocket(
    websocket: WebSocket,
    token: str,
    name: str = Query(default="Guest"),
    role: str = Query(default="guest"),
    request_id: Optional[str] = Query(default=None),
):
    await websocket.accept()
    db = SessionLocal()
    peer_id = uuid.uuid4().hex[:10]
    meeting_id = None
    try:
        meeting = _resolve_meeting_by_token(db, token)
        if not meeting:
            await websocket.send_json({"type": "error", "detail": "Invalid or revoked invite link."})
            await websocket.close(code=1008)
            return
        meeting_id = meeting.id
        display_name = (name or "Guest").strip()[:60] or "Guest"

        if role != "host":
            if meeting.is_locked:
                await websocket.send_json({"type": "error", "detail": "This meeting is locked by the host."})
                await websocket.close(code=4403)
                return
            if meeting.require_approval:
                if not request_id:
                    await websocket.send_json({"type": "error", "detail": "Host approval required to join this meeting."})
                    await websocket.close(code=4403)
                    return
                jr = (
                    db.query(JoinRequest)
                    .filter(JoinRequest.id == request_id, JoinRequest.meeting_id == meeting_id)
                    .first()
                )
                if not jr or jr.status != "approved":
                    await websocket.send_json({"type": "error", "detail": "Your join request has not been approved by the host."})
                    await websocket.close(code=4403)
                    return
                peer_id = jr.peer_id or peer_id

        room = LIVE_ROOMS.setdefault(meeting_id, {})
        existing_peers = [
            {"peer_id": pid, "name": info["name"], "role": info["role"], "hand_raised": info.get("hand_raised", False)}
            for pid, info in room.items()
        ]
        room[peer_id] = {
            "ws": websocket,
            "name": display_name,
            "role": role,
            "hand_raised": False,
            "request_id": request_id,
        }

        await websocket.send_json({
            "type": "room_joined",
            "peer_id": peer_id,
            "meeting_id": meeting_id,
            "peers": existing_peers,
        })

        # Notify existing peers of the newcomer
        for pid, info in list(room.items()):
            if pid != peer_id:
                try:
                    await info["ws"].send_json({
                        "type": "peer_joined",
                        "peer": {"peer_id": peer_id, "name": display_name, "role": role},
                    })
                except Exception:
                    pass

        while True:
            raw = await websocket.receive_text()
            data = json.loads(raw)
            evt = data.get("type")

            if evt in ("offer", "answer", "ice-candidate", "media-state"):
                target_id = data.get("target_peer_id")
                payload_out = {**data, "from_peer_id": peer_id, "from_name": display_name}
                if target_id and target_id in room:
                    try:
                        await room[target_id]["ws"].send_json(payload_out)
                    except Exception:
                        pass
                elif not target_id:
                    for pid, info in list(room.items()):
                        if pid != peer_id:
                            try:
                                await info["ws"].send_json(payload_out)
                            except Exception:
                                pass

            elif evt == "reaction":
                emoji = (data.get("emoji") or "👍")[:8]
                payload_out = {
                    "type": "reaction",
                    "peer_id": peer_id,
                    "name": display_name,
                    "emoji": emoji,
                }
                for pid, info in list(room.items()):
                    try:
                        await info["ws"].send_json(payload_out)
                    except Exception:
                        pass

            elif evt == "hand_raise":
                raised = bool(data.get("raised", False))
                if peer_id in room:
                    room[peer_id]["hand_raised"] = raised
                payload_out = {
                    "type": "hand_raise",
                    "peer_id": peer_id,
                    "name": display_name,
                    "raised": raised,
                }
                for pid, info in list(room.items()):
                    try:
                        await info["ws"].send_json(payload_out)
                    except Exception:
                        pass

            elif evt == "chat":
                message_text = (data.get("text") or "").strip()[:1000]
                if not message_text:
                    continue
                payload_out = {
                    "type": "chat",
                    "id": uuid.uuid4().hex[:10],
                    "peer_id": peer_id,
                    "name": display_name,
                    "role": role,
                    "text": message_text,
                    "timestamp_seconds": float(data.get("timestamp_seconds", 0.0)),
                }
                for pid, info in list(room.items()):
                    try:
                        await info["ws"].send_json(payload_out)
                    except Exception:
                        pass

            elif evt == "transcript":
                text = (data.get("text") or "").strip()
                if not text:
                    continue
                is_final = bool(data.get("is_final", True))
                ts = float(data.get("start_time_seconds", 0.0))
                sp_lbl = display_name

                if is_final:
                    if _is_duplicate_segment(db, meeting_id, sp_lbl, text):
                        continue
                    participant = _ensure_participant(db, meeting_id, sp_lbl)
                    participant.display_name = display_name
                    seg = TranscriptSegment(
                        meeting_id=meeting_id,
                        speaker_label=sp_lbl,
                        speaker_name=display_name,
                        text=text,
                        language=meeting.language,
                        start_time_seconds=ts,
                        end_time_seconds=ts + 3.0,
                        is_final=True,
                        confidence=0.94,
                        provider=data.get("provider") or "webrtc-room",
                        participant_id=peer_id,
                    )
                    db.add(seg)
                    await index_segment_embedding(db, seg)
                    participant.speaking_seconds += 3
                    participant.utterance_count = (participant.utterance_count or 0) + 1
                    participant.last_active_at = datetime.now(timezone.utc)
                    sp_prof = record_speaker_activity(db, meeting, sp_lbl, display_name, duration_seconds=3, confidence=0.98)
                    sp_prof.identification_status = "stream_identified"
                    sp_prof.is_confirmed = True
                    db.commit()
                    db.refresh(seg)
                    seg_payload = {
                        "id": seg.id,
                        "meeting_id": meeting_id,
                        "speaker_label": seg.speaker_label,
                        "speaker_name": seg.speaker_name,
                        "text": seg.text,
                        "start_time_seconds": seg.start_time_seconds,
                        "end_time_seconds": seg.end_time_seconds,
                        "is_final": True,
                        "confidence": seg.confidence,
                        "provider": seg.provider,
                    }
                else:
                    seg_payload = {
                        "id": f"interim-{peer_id}",
                        "meeting_id": meeting_id,
                        "speaker_label": sp_lbl,
                        "speaker_name": display_name,
                        "text": text,
                        "start_time_seconds": ts,
                        "end_time_seconds": ts + 2.0,
                        "is_final": False,
                        "confidence": 0.9,
                        "provider": "webrtc-room",
                    }

                for pid, info in list(room.items()):
                    try:
                        await info["ws"].send_json({"type": "transcript", "segment": seg_payload})
                    except Exception:
                        pass
    except WebSocketDisconnect:
        pass
    finally:
        if meeting_id and meeting_id in LIVE_ROOMS:
            room = LIVE_ROOMS[meeting_id]
            room.pop(peer_id, None)
            for pid, info in list(room.items()):
                try:
                    await info["ws"].send_json({"type": "peer_left", "peer_id": peer_id})
                except Exception:
                    pass
            if not room:
                LIVE_ROOMS.pop(meeting_id, None)
        db.close()
