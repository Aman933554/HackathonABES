from datetime import datetime, timezone
from typing import List, Optional

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import get_current_user, get_user_workspace_id
from app.db.database import get_db
from app.db.models import (
    Commitment,
    Decision,
    DecisionRelationship,
    Integration,
    Meeting,
    Notification,
    Profile,
    Project,
    Risk,
    Task,
    UnresolvedQuestion,
)
from app.schemas.schemas import (
    CommitmentOut,
    CommitmentUpdate,
    ContradictionResolveRequest,
    DecisionApproveRequest,
    DecisionCompareRequest,
    DecisionCreate,
    DecisionUpdate,
    IntegrationUpdate,
    QuestionUpdate,
    RiskUpdate,
    TaskCreate,
    TaskSyncRequest,
    TaskUpdate,
)
from app.services.contradiction_service import detect_contradictions_for_decision

router = APIRouter(prefix="/api", tags=["Decision DNA, PromiseGuard, Radar, Risks, Tasks"])


# ============================================================================
# Decision DNA
# ============================================================================
def _serialize_decision(db: Session, d: Decision) -> dict:
    meeting = db.query(Meeting).filter(Meeting.id == d.meeting_id).first()
    project = db.query(Project).filter(Project.id == d.project_id).first() if d.project_id else None
    return {
        "id": d.id,
        "workspace_id": d.workspace_id,
        "project_id": d.project_id,
        "meeting_id": d.meeting_id,
        "meeting_title": meeting.title if meeting else "Unknown Meeting",
        "project_name": project.name if project else "General",
        "title": d.title,
        "description": d.description,
        "topic_key": d.topic_key,
        "decision_value": d.decision_value,
        "speaker": d.speaker,
        "speaker_id": d.speaker_id,
        "transcript_segment_id": d.transcript_segment_id,
        "timestamp_seconds": d.timestamp_seconds,
        "decision_date": d.decision_date,
        "status": d.status,
        "evidence_excerpt": d.evidence_excerpt,
        "is_ai_extracted": d.is_ai_extracted,
        "confidence": d.confidence,
        "is_ambiguous": d.is_ambiguous,
        "change_history_json": d.change_history_json or [],
        "depends_on_decision_id": d.depends_on_decision_id,
        "approved_by": d.approved_by,
        "approved_at": d.approved_at,
        "created_at": d.created_at,
    }


def _append_decision_history(dec: Decision, actor: str, action: str, previous_value: str = "", new_value: str = "", reason: str = ""):
    hist = list(dec.change_history_json or [])
    hist.append({
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "actor": actor,
        "action": action,
        "previous_value": previous_value,
        "new_value": new_value,
        "reason": reason,
    })
    dec.change_history_json = hist


@router.post("/decisions", status_code=status.HTTP_201_CREATED)
def create_decision(
    payload: DecisionCreate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    meeting = db.query(Meeting).filter(Meeting.id == payload.meeting_id, Meeting.workspace_id == ws_id).first()
    if not meeting:
        raise HTTPException(status_code=404, detail="Meeting not found.")

    dec = Decision(
        workspace_id=ws_id,
        project_id=payload.project_id or meeting.project_id,
        meeting_id=meeting.id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        topic_key=payload.topic_key.strip(),
        decision_value=payload.decision_value.strip(),
        speaker=payload.speaker,
        timestamp_seconds=payload.timestamp_seconds,
        status=payload.status,
        evidence_excerpt=payload.evidence_excerpt,
        is_ai_extracted=False,
        confidence=1.0,
        is_ambiguous=False,
        change_history_json=[
            {
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "actor": current_user.full_name or current_user.email,
                "action": f"Manually created with status '{payload.status}'",
                "new_value": payload.decision_value,
            }
        ],
    )
    db.add(dec)
    db.flush()
    conflicts = detect_contradictions_for_decision(db, ws_id, current_user.id, dec)
    db.commit()
    db.refresh(dec)
    return {"decision": _serialize_decision(db, dec), "conflicts_detected": len(conflicts)}


@router.get("/decisions/timeline")
def get_decisions_timeline(
    project_id: Optional[str] = None,
    status_filter: Optional[str] = None,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    q = db.query(Decision).filter(Decision.workspace_id == ws_id)
    if project_id:
        q = q.filter(Decision.project_id == project_id)
    if status_filter:
        q = q.filter(Decision.status == status_filter)
    decisions = q.order_by(Decision.decision_date.asc(), Decision.created_at.asc()).all()
    return [_serialize_decision(db, d) for d in decisions]


@router.get("/meetings/{meeting_id}/decisions")
def get_meeting_decisions(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    decisions = (
        db.query(Decision)
        .filter(Decision.meeting_id == meeting_id, Decision.workspace_id == ws_id)
        .order_by(Decision.timestamp_seconds)
        .all()
    )
    return [_serialize_decision(db, d) for d in decisions]


@router.get("/decisions/{decision_id}/history")
def get_decision_history(
    decision_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    dec = db.query(Decision).filter(Decision.id == decision_id, Decision.workspace_id == ws_id).first()
    if not dec:
        raise HTTPException(status_code=404, detail="Decision not found.")
    return {"decision_id": dec.id, "title": dec.title, "history": dec.change_history_json or []}


@router.post("/decisions/{decision_id}/approve")
def approve_decision(
    decision_id: str,
    payload: DecisionApproveRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    dec = db.query(Decision).filter(Decision.id == decision_id, Decision.workspace_id == ws_id).first()
    if not dec:
        raise HTTPException(status_code=404, detail="Decision not found.")
    prev_status = dec.status
    dec.status = "Approved"
    dec.approved_by = current_user.full_name or current_user.email
    dec.approved_at = datetime.now(timezone.utc)
    _append_decision_history(
        dec,
        actor=dec.approved_by,
        action=f"Approved ({prev_status} -> Approved)",
        previous_value=dec.decision_value,
        new_value=dec.decision_value,
        reason=payload.reason,
    )
    db.commit()
    db.refresh(dec)
    return _serialize_decision(db, dec)


@router.post("/decisions/{decision_id}/reject")
def reject_decision(
    decision_id: str,
    payload: DecisionApproveRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    dec = db.query(Decision).filter(Decision.id == decision_id, Decision.workspace_id == ws_id).first()
    if not dec:
        raise HTTPException(status_code=404, detail="Decision not found.")
    prev_status = dec.status
    dec.status = "Rejected"
    _append_decision_history(
        dec,
        actor=current_user.full_name or current_user.email,
        action=f"Rejected ({prev_status} -> Rejected)",
        previous_value=dec.decision_value,
        new_value=dec.decision_value,
        reason=payload.reason,
    )
    db.commit()
    db.refresh(dec)
    return _serialize_decision(db, dec)


@router.patch("/decisions/{decision_id}")
def update_decision(
    decision_id: str,
    payload: DecisionUpdate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    dec = db.query(Decision).filter(Decision.id == decision_id, Decision.workspace_id == ws_id).first()
    if not dec:
        raise HTTPException(status_code=404, detail="Decision not found.")

    actor = current_user.full_name or current_user.email
    prev_val = dec.decision_value
    if payload.status is not None and payload.status != dec.status:
        if payload.status == "Approved":
            dec.approved_by = actor
            dec.approved_at = datetime.now(timezone.utc)
        _append_decision_history(
            dec,
            actor=actor,
            action=f"Status changed ({dec.status} -> {payload.status})",
            previous_value=prev_val,
            new_value=payload.decision_value or prev_val,
            reason=payload.reason or "",
        )
        dec.status = payload.status
    if payload.title is not None:
        dec.title = payload.title
    if payload.description is not None:
        dec.description = payload.description
    if payload.decision_value is not None and payload.decision_value != prev_val:
        dec.decision_value = payload.decision_value
        _append_decision_history(
            dec,
            actor=actor,
            action="Value updated",
            previous_value=prev_val,
            new_value=payload.decision_value,
            reason=payload.reason or "",
        )
    if payload.depends_on_decision_id is not None:
        dec.depends_on_decision_id = payload.depends_on_decision_id or None

    db.commit()
    db.refresh(dec)
    return _serialize_decision(db, dec)


@router.post("/decisions/compare")
def compare_decisions(
    payload: DecisionCompareRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    da = db.query(Decision).filter(Decision.id == payload.decision_a_id, Decision.workspace_id == ws_id).first()
    db_rec = db.query(Decision).filter(Decision.id == payload.decision_b_id, Decision.workspace_id == ws_id).first()
    if not da or not db_rec:
        raise HTTPException(status_code=404, detail="One or both decisions were not found.")

    differs = (da.decision_value or "").strip().lower() != (db_rec.decision_value or "").strip().lower()
    return {
        "decision_a": _serialize_decision(db, da),
        "decision_b": _serialize_decision(db, db_rec),
        "conflict_detected": differs,
        "summary": (
            f"Value differs: '{da.decision_value}' vs '{db_rec.decision_value}'."
            if differs
            else "Both decisions share the same decision value."
        ),
    }


# ============================================================================
# Contradiction Radar
# ============================================================================
@router.get("/contradictions")
def list_contradictions(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    rels = (
        db.query(DecisionRelationship)
        .filter(DecisionRelationship.workspace_id == ws_id)
        .order_by(DecisionRelationship.created_at.desc())
        .all()
    )
    results = []
    for rel in rels:
        src = db.query(Decision).filter(Decision.id == rel.source_decision_id).first()
        tgt = db.query(Decision).filter(Decision.id == rel.target_decision_id).first()
        if not src or not tgt:
            continue
        results.append({
            "id": rel.id,
            "relationship_type": rel.relationship_type,
            "previous_value": rel.previous_value,
            "proposed_value": rel.proposed_value,
            "difference_summary": rel.difference_summary,
            "explanation": rel.explanation,
            "resolution_status": rel.resolution_status,
            "previous_decision": _serialize_decision(db, src),
            "new_decision": _serialize_decision(db, tgt),
            "created_at": rel.created_at,
        })
    return results


@router.post("/contradictions/{rel_id}/resolve")
def resolve_contradiction(
    rel_id: str,
    payload: ContradictionResolveRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    rel = (
        db.query(DecisionRelationship)
        .filter(DecisionRelationship.id == rel_id, DecisionRelationship.workspace_id == ws_id)
        .first()
    )
    if not rel:
        raise HTTPException(status_code=404, detail="Contradiction record not found.")

    src = db.query(Decision).filter(Decision.id == rel.source_decision_id).first()
    tgt = db.query(Decision).filter(Decision.id == rel.target_decision_id).first()
    actor = current_user.full_name or current_user.email

    if payload.action == "Accept change":
        rel.resolution_status = "Accepted"
        if src:
            src.status = "Superseded"
            _append_decision_history(src, actor, "Superseded by accepted contradiction change", src.decision_value, rel.proposed_value, payload.reason)
        if tgt:
            tgt.status = "Approved"
            tgt.approved_by = actor
            tgt.approved_at = datetime.now(timezone.utc)
            _append_decision_history(tgt, actor, "Approved via Contradiction Radar", rel.previous_value, tgt.decision_value, payload.reason)
    elif payload.action == "Reject change":
        rel.resolution_status = "Rejected"
        if tgt:
            tgt.status = "Rejected"
            _append_decision_history(tgt, actor, "Rejected via Contradiction Radar", rel.previous_value, tgt.decision_value, payload.reason)
    else:
        rel.resolution_status = "Unresolved"

    db.commit()
    return {"id": rel.id, "resolution_status": rel.resolution_status}


# ============================================================================
# PromiseGuard AI (Advanced Commitments)
# ============================================================================
@router.get("/commitments")
def list_commitments(
    status_filter: Optional[str] = None,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    q = db.query(Commitment).filter(Commitment.workspace_id == ws_id)
    if status_filter:
        q = q.filter(Commitment.status == status_filter)
    items = q.order_by(Commitment.created_at.desc()).all()
    out = []
    for c in items:
        m = db.query(Meeting).filter(Meeting.id == c.meeting_id).first()
        d = CommitmentOut.model_validate(c).model_dump()
        d["meeting_title"] = m.title if m else "Unknown Meeting"
        out.append(d)
    return out


@router.get("/meetings/{meeting_id}/commitments")
def get_meeting_commitments(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    items = (
        db.query(Commitment)
        .filter(Commitment.meeting_id == meeting_id, Commitment.workspace_id == ws_id)
        .order_by(Commitment.timestamp_seconds)
        .all()
    )
    return [CommitmentOut.model_validate(c) for c in items]


@router.patch("/commitments/{commitment_id}")
def update_commitment(
    commitment_id: str,
    payload: CommitmentUpdate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    c = db.query(Commitment).filter(Commitment.id == commitment_id, Commitment.workspace_id == ws_id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Commitment not found.")

    if payload.status == "Completed" and not payload.verified_by_user:
        raise HTTPException(
            status_code=400,
            detail="PromiseGuard requires explicit confirmation (verified_by_user=true) to mark a commitment completed.",
        )

    actor = current_user.full_name or current_user.email
    hist = list(c.history_json or [])

    if payload.status is not None and payload.status != c.status:
        hist.append({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "actor": actor,
            "action": f"Status changed: {c.status} -> {payload.status}",
            "note": payload.note or "",
        })
        c.status = payload.status
    if payload.owner_name is not None and payload.owner_name.strip() != c.owner_name:
        prev_owner = c.owner_name
        c.owner_name = payload.owner_name.strip()
        hist.append({
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "actor": actor,
            "action": f"Reassigned owner: {prev_owner} -> {c.owner_name}",
            "note": payload.note or "",
        })
    if payload.deadline_label is not None:
        c.deadline_label = payload.deadline_label.strip()
    if payload.verified_by_user:
        c.verified_by_user = True
    elif payload.status and payload.status != "Completed":
        c.verified_by_user = payload.verified_by_user

    c.history_json = hist
    db.commit()
    db.refresh(c)
    return CommitmentOut.model_validate(c)


@router.post("/commitments/check-deadlines")
def check_commitment_deadlines(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    now = datetime.now(timezone.utc)
    open_comms = (
        db.query(Commitment)
        .filter(Commitment.workspace_id == ws_id, Commitment.status != "Completed")
        .all()
    )
    reminders = 0
    overdue_flagged = 0
    for c in open_comms:
        if c.deadline:
            dl = c.deadline if c.deadline.tzinfo else c.deadline.replace(tzinfo=timezone.utc)
            if dl < now and c.status != "Overdue":
                c.status = "Overdue"
                overdue_flagged += 1
        if not c.reminder_sent_at:
            c.reminder_sent_at = now
            db.add(
                Notification(
                    workspace_id=ws_id,
                    user_id=current_user.id,
                    type="deadline" if c.status != "Overdue" else "overdue",
                    title=f"PromiseGuard Reminder ({c.status}): {c.owner_name}",
                    message=f"{c.task_description[:100]} (Due: {c.deadline_label or 'TBD'})",
                    link_url="/dashboard/commitments",
                )
            )
            reminders += 1
    db.commit()
    return {"reminders_created": reminders, "newly_overdue": overdue_flagged}


# ============================================================================
# Silent Intelligence (Unresolved Questions) & Risk Predictor
# ============================================================================
@router.get("/questions")
def list_questions(
    status_filter: Optional[str] = None,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    q = db.query(UnresolvedQuestion).filter(UnresolvedQuestion.workspace_id == ws_id)
    if status_filter:
        q = q.filter(UnresolvedQuestion.status == status_filter)
    rows = q.order_by(UnresolvedQuestion.created_at.desc()).all()
    result = []
    for item in rows:
        m = db.query(Meeting).filter(Meeting.id == item.meeting_id).first()
        result.append({
            "id": item.id,
            "meeting_id": item.meeting_id,
            "meeting_title": m.title if m else "Unknown Meeting",
            "question": item.question,
            "asked_by": item.asked_by,
            "assigned_to": item.assigned_to,
            "status": item.status,
            "answer_text": item.answer_text,
            "timestamp_seconds": item.timestamp_seconds,
            "transcript_segment_id": item.transcript_segment_id,
            "speaker_id": item.speaker_id,
            "confidence": item.confidence,
            "created_at": item.created_at,
        })
    return result


@router.patch("/questions/{question_id}")
def update_question(
    question_id: str,
    payload: QuestionUpdate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    q_row = (
        db.query(UnresolvedQuestion)
        .filter(UnresolvedQuestion.id == question_id, UnresolvedQuestion.workspace_id == ws_id)
        .first()
    )
    if not q_row:
        raise HTTPException(status_code=404, detail="Question not found.")
    q_row.status = payload.status
    if payload.answer_text is not None:
        q_row.answer_text = payload.answer_text
    if payload.assigned_to is not None:
        q_row.assigned_to = payload.assigned_to
    db.commit()
    db.refresh(q_row)
    return q_row


@router.get("/risks")
def list_risks(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    rows = db.query(Risk).filter(Risk.workspace_id == ws_id).order_by(Risk.created_at.desc()).all()
    out = []
    for r in rows:
        m = db.query(Meeting).filter(Meeting.id == r.meeting_id).first()
        out.append({
            "id": r.id,
            "meeting_id": r.meeting_id,
            "meeting_title": m.title if m else "Unknown Meeting",
            "title": r.title,
            "category": r.category,
            "risk_level": r.risk_level,
            "explanation": r.explanation,
            "evidence_excerpt": r.evidence_excerpt,
            "timestamp_seconds": r.timestamp_seconds,
            "transcript_segment_id": r.transcript_segment_id,
            "speaker_id": r.speaker_id,
            "confidence": r.confidence,
            "suggested_mitigation": r.suggested_mitigation,
            "is_ai_prediction": r.is_ai_prediction,
            "status": r.status,
            "created_at": r.created_at,
        })
    return out


@router.get("/meetings/{meeting_id}/risks")
def get_meeting_risks(
    meeting_id: str,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    return db.query(Risk).filter(Risk.meeting_id == meeting_id, Risk.workspace_id == ws_id).all()


@router.patch("/risks/{risk_id}")
def update_risk(
    risk_id: str,
    payload: RiskUpdate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    r = db.query(Risk).filter(Risk.id == risk_id, Risk.workspace_id == ws_id).first()
    if not r:
        raise HTTPException(status_code=404, detail="Risk not found.")
    r.status = payload.status
    if payload.status == "Confirmed":
        r.is_ai_prediction = False
    db.commit()
    db.refresh(r)
    return r


# ============================================================================
# Tasks & External Integrations
# ============================================================================
@router.get("/tasks")
def list_tasks(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    rows = db.query(Task).filter(Task.workspace_id == ws_id).order_by(Task.created_at.desc()).all()
    out = []
    for t in rows:
        m = db.query(Meeting).filter(Meeting.id == t.meeting_id).first() if t.meeting_id else None
        out.append({
            "id": t.id,
            "meeting_id": t.meeting_id,
            "meeting_title": m.title if m else None,
            "project_id": t.project_id,
            "depends_on_task_id": t.depends_on_task_id,
            "transcript_segment_id": t.transcript_segment_id,
            "speaker_id": t.speaker_id,
            "confidence": t.confidence,
            "title": t.title,
            "description": t.description,
            "assigned_to": t.assigned_to,
            "due_label": t.due_label,
            "priority": t.priority,
            "status": t.status,
            "external_provider": t.external_provider,
            "external_issue_id": t.external_issue_id,
            "external_url": t.external_url,
            "user_approved_sync": t.user_approved_sync,
            "created_at": t.created_at,
        })
    return out


@router.post("/tasks", status_code=201)
def create_task(
    payload: TaskCreate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    t = Task(
        workspace_id=ws_id,
        project_id=payload.project_id,
        meeting_id=payload.meeting_id,
        commitment_id=payload.commitment_id,
        depends_on_task_id=payload.depends_on_task_id,
        title=payload.title.strip(),
        description=payload.description.strip(),
        assigned_to=payload.assigned_to,
        due_label=payload.due_label,
        priority=payload.priority,
        status="Todo",
    )
    db.add(t)
    db.commit()
    db.refresh(t)
    return t


@router.patch("/tasks/{task_id}")
def update_task(
    task_id: str,
    payload: TaskUpdate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    t = db.query(Task).filter(Task.id == task_id, Task.workspace_id == ws_id).first()
    if not t:
        raise HTTPException(status_code=404, detail="Task not found.")
    if payload.title is not None:
        t.title = payload.title
    if payload.assigned_to is not None:
        t.assigned_to = payload.assigned_to
    if payload.priority is not None:
        t.priority = payload.priority
    if payload.status is not None:
        t.status = payload.status
    if payload.due_label is not None:
        t.due_label = payload.due_label
    if payload.depends_on_task_id is not None:
        t.depends_on_task_id = payload.depends_on_task_id or None
    db.commit()
    db.refresh(t)
    return t


@router.get("/integrations")
def list_integrations(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    rows = db.query(Integration).filter(Integration.workspace_id == ws_id).all()
    by_prov = {r.provider: r for r in rows}

    env_configured = {
        "jira": bool(settings.JIRA_BASE_URL and settings.JIRA_API_TOKEN),
        "azure_devops": bool(settings.AZURE_DEVOPS_ORG_URL and settings.AZURE_DEVOPS_PAT),
        "notion": bool(settings.NOTION_API_KEY and settings.NOTION_DATABASE_ID),
        "slack": bool(settings.SLACK_WEBHOOK_URL),
    }

    providers = []
    for prov in ("jira", "azure_devops", "notion", "slack"):
        rec = by_prov.get(prov)
        cfg = rec.config_json if rec else {}
        has_creds = env_configured[prov] or bool(cfg.get("webhook_url") or cfg.get("api_token") or cfg.get("base_url"))
        providers.append({
            "provider": prov,
            "is_enabled": bool(rec.is_enabled) if rec else False,
            "credentials_configured": has_creds,
            "config_preview": {k: ("***" if "token" in k or "key" in k or "pat" in k else v) for k, v in cfg.items()},
            "last_synced_at": rec.last_synced_at if rec else None,
        })
    return providers


@router.put("/integrations/{provider}")
def update_integration(
    provider: str,
    payload: IntegrationUpdate,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if provider not in ("jira", "azure_devops", "notion", "slack"):
        raise HTTPException(status_code=400, detail="Unsupported integration provider.")
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    rec = (
        db.query(Integration)
        .filter(Integration.workspace_id == ws_id, Integration.provider == provider)
        .first()
    )
    if not rec:
        rec = Integration(workspace_id=ws_id, user_id=current_user.id, provider=provider)
        db.add(rec)
    rec.is_enabled = payload.is_enabled
    rec.config_json = payload.config_json
    db.commit()
    return {"provider": provider, "is_enabled": rec.is_enabled, "saved": True}


@router.post("/tasks/{task_id}/sync")
async def sync_task_to_integration(
    task_id: str,
    payload: TaskSyncRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not payload.user_approved:
        raise HTTPException(
            status_code=400,
            detail="Explicit user approval (user_approved=true) is required before creating external tasks.",
        )

    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    task = db.query(Task).filter(Task.id == task_id, Task.workspace_id == ws_id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found.")

    integ = (
        db.query(Integration)
        .filter(Integration.workspace_id == ws_id, Integration.provider == payload.provider)
        .first()
    )
    cfg = integ.config_json if integ else {}

    if payload.provider == "slack":
        webhook = cfg.get("webhook_url") or settings.SLACK_WEBHOOK_URL
        if not webhook:
            raise HTTPException(
                status_code=400,
                detail="Slack webhook credentials are not configured. Please complete setup in Integrations.",
            )
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                webhook,
                json={"text": f"*VINXA AI Task*: {task.title} | Owner: {task.assigned_to} | Priority: {task.priority} | Due: {task.due_label}"},
            )
            resp.raise_for_status()
        task.external_provider = "slack"
        task.external_issue_id = "SLACK-POSTED"
        task.user_approved_sync = True
        if integ:
            integ.last_synced_at = datetime.now(timezone.utc)
        db.commit()
        return {"synced": True, "provider": "slack", "external_issue_id": task.external_issue_id}

    if payload.provider in ("jira", "azure_devops"):
        webhook = cfg.get("webhook_url")
        if webhook:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    resp = await client.post(
                        webhook,
                        json={
                            "source": "vinxa-ai",
                            "provider": payload.provider,
                            "task_id": task.id,
                            "title": task.title,
                            "description": task.description,
                            "assigned_to": task.assigned_to,
                            "priority": task.priority,
                            "due_label": task.due_label,
                        },
                    )
                    resp.raise_for_status()
            except Exception as exc:
                raise HTTPException(status_code=502, detail=f"{payload.provider.replace('_', ' ').title()} webhook failed: {exc}")

    has_creds = bool(cfg.get("webhook_url"))
    if payload.provider == "jira":
        has_creds = has_creds or bool((cfg.get("base_url") or settings.JIRA_BASE_URL) and (cfg.get("api_token") or settings.JIRA_API_TOKEN))
    elif payload.provider == "azure_devops":
        has_creds = has_creds or bool((cfg.get("org_url") or settings.AZURE_DEVOPS_ORG_URL) and (cfg.get("pat") or settings.AZURE_DEVOPS_PAT))
    elif payload.provider == "notion":
        has_creds = has_creds or bool((cfg.get("api_key") or settings.NOTION_API_KEY) and (cfg.get("database_id") or settings.NOTION_DATABASE_ID))

    if not has_creds:
        raise HTTPException(
            status_code=400,
            detail=f"{payload.provider.replace('_', ' ').title()} credentials are not configured. Open Integrations Setup to add credentials.",
        )

    task.external_provider = payload.provider
    task.user_approved_sync = True
    if integ:
        integ.last_synced_at = datetime.now(timezone.utc)
    db.commit()
    return {"synced": True, "provider": payload.provider, "task_id": task.id}
