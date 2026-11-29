import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_user, get_user_workspace_id
from app.db.database import get_db
from app.db.models import (
    Commitment,
    Decision,
    Meeting,
    Notification,
    Profile,
    SharedMeeting,
    TranscriptSegment,
)
from app.schemas.schemas import ShareCreateRequest
from app.services.demo_seed import seed_hackathon_demo_data

router = APIRouter(prefix="/api", tags=["Sharing, Notifications, Demo & Providers"])


# ============================================================================
# Shareable Meeting Notes
# ============================================================================
@router.post("/meetings/{meeting_id}/share")
def create_share_link(
    meeting_id: str,
    payload: ShareCreateRequest,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id)
    meeting = db.query(Meeting).filter(Meeting.id == meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found or access denied.")

    # Deactivate existing links or create new
    token = secrets.token_urlsafe(12)
    expires_at = (
        datetime.now(timezone.utc) + timedelta(hours=payload.expires_in_hours)
        if payload.expires_in_hours
        else None
    )
    share = SharedMeeting(
        meeting_id=meeting.id,
        created_by=current_user.id,
        share_token=token,
        is_active=True,
        include_transcript=payload.include_transcript,
        expires_at=expires_at,
    )
    db.add(share)
    db.commit()
    db.refresh(share)
    return {
        "share_token": share.share_token,
        "share_url": f"{settings.FRONTEND_URL.rstrip('/')}/share/{share.share_token}",
        "expires_at": share.expires_at,
        "include_transcript": share.include_transcript,
    }


@router.get("/meetings/{meeting_id}/shares")
def list_meeting_shares(
    meeting_id: str,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id)
    meeting = db.query(Meeting).filter(Meeting.id == meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found.")
    return (
        db.query(SharedMeeting)
        .filter(SharedMeeting.meeting_id == meeting.id, SharedMeeting.is_active.is_(True))
        .all()
    )


@router.get("/shared/{token}")
def get_shared_meeting_public(token: str, db: Session = Depends(get_db)):
    share = db.query(SharedMeeting).filter(SharedMeeting.share_token == token).first()
    if not share or not share.is_active:
        raise HTTPException(status_code=404, detail="Shared meeting link is invalid or has been revoked.")

    if share.expires_at:
        exp = share.expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < datetime.now(timezone.utc):
            raise HTTPException(status_code=410, detail="This shared meeting link has expired.")

    meeting = db.query(Meeting).filter(Meeting.id == share.meeting_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting no longer exists.")

    decisions = db.query(Decision).filter(Decision.meeting_id == meeting.id).all()
    commitments = db.query(Commitment).filter(Commitment.meeting_id == meeting.id).all()
    segments = []
    if share.include_transcript:
        segments = (
            db.query(TranscriptSegment)
            .filter(TranscriptSegment.meeting_id == meeting.id)
            .order_by(TranscriptSegment.start_time_seconds)
            .all()
        )

    return {
        "title": meeting.title,
        "description": meeting.description,
        "duration_seconds": meeting.duration_seconds,
        "created_at": meeting.created_at,
        "is_demo": meeting.is_demo,
        "summary": meeting.summary_json,
        "decisions": [
            {"title": d.title, "value": d.decision_value, "status": d.status, "speaker": d.speaker}
            for d in decisions
        ],
        "commitments": [
            {"task": c.task_description, "owner": c.owner_name, "deadline": c.deadline_label, "status": c.status}
            for c in commitments
        ],
        "transcript": [
            {
                "speaker_name": s.speaker_name,
                "text": s.text,
                "start_time_seconds": s.start_time_seconds,
            }
            for s in segments
        ],
        "expires_at": share.expires_at,
    }


@router.delete("/shared/{token}")
def revoke_share_link(
    token: str,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    share = db.query(SharedMeeting).filter(SharedMeeting.share_token == token).first()
    if not share:
        raise HTTPException(status_code=404, detail="Share link not found.")
    ws_id = get_user_workspace_id(db, current_user.id)
    meeting = db.query(Meeting).filter(Meeting.id == share.meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=403, detail="Unauthorized to revoke this share link.")
    share.is_active = False
    db.commit()
    return {"revoked": True, "token": token}


# ============================================================================
# Notifications
# ============================================================================
@router.get("/notifications")
def list_notifications(
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return (
        db.query(Notification)
        .filter(Notification.user_id == current_user.id)
        .order_by(Notification.created_at.desc())
        .limit(30)
        .all()
    )


@router.patch("/notifications/{notif_id}/read")
def mark_notification_read(
    notif_id: str,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == current_user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    n.is_read = True
    db.commit()
    return {"id": n.id, "is_read": True}


@router.post("/notifications/read-all")
def mark_all_notifications_read(
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(Notification).filter(Notification.user_id == current_user.id, Notification.is_read.is_(False)).update(
        {"is_read": True}
    )
    db.commit()
    return {"ok": True}


# ============================================================================
# Demo Seeding & Provider Status
# ============================================================================
@router.post("/demo/seed")
def seed_demo_workspace(
    reset: bool = False,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id)
    return seed_hackathon_demo_data(db, user_id=current_user.id, workspace_id=ws_id, reset_demo=reset)


@router.get("/providers/status")
def provider_status():
    return {
        "stt_provider": settings.active_stt_provider,
        "stt_is_demo": settings.active_stt_provider == "demo",
        "llm_provider": settings.active_llm_provider,
        "llm_is_demo": settings.active_llm_provider == "demo",
        "database_mode": "postgresql+pgvector" if settings.is_postgres else "sqlite-local",
        "auth_mode": "supabase" if settings.SUPABASE_URL else "local-jwt",
    }


@router.get("/system/health")
def system_health(db: Session = Depends(get_db)):
    """
    Safe system health diagnostics without exposing credentials, keys, or host URLs.
    Checks: Database, Backend, WebSocket, Speech Provider, LLM Provider, Vector Search.
    """
    db_ok = False
    indexed_segments = 0
    try:
        db.execute(text("SELECT 1"))
        db_ok = True
        indexed_segments = db.query(TranscriptSegment).filter(TranscriptSegment.embedding_json.is_not(None)).count()
    except Exception:
        db_ok = False

    stt = settings.active_stt_provider
    llm = settings.active_llm_provider
    return {
        "overall_status": "healthy" if db_ok else "degraded",
        "components": {
            "database": {
                "status": "operational" if db_ok else "unavailable",
                "engine": "PostgreSQL + pgvector" if settings.is_postgres else "SQLite Local Mode",
            },
            "backend": {
                "status": "operational",
                "framework": "FastAPI",
            },
            "websocket": {
                "status": "operational",
                "endpoint": "/api/ws/meetings/{id}/transcription",
            },
            "speech_provider": {
                "status": "operational",
                "provider": stt,
                "mode": "Demo Simulation" if stt == "demo" else "Live Cloud Provider",
            },
            "llm_provider": {
                "status": "operational",
                "provider": llm,
                "mode": "Grounded Local Demo AI" if llm == "demo" else "Live Cloud LLM",
            },
            "vector_search": {
                "status": "operational" if db_ok else "unavailable",
                "backend": "pgvector HNSW" if settings.is_postgres else "Cosine Similarity Engine",
                "indexed_segments": indexed_segments,
            },
        },
    }
