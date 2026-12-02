from collections import defaultdict
from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Header, Query
from sqlalchemy.orm import Session

from app.core.security import get_current_user, get_user_workspace_id
from app.db.database import get_db
from app.db.models import (
    AIChatMessage,
    Commitment,
    Decision,
    DecisionRelationship,
    Meeting,
    MeetingParticipant,
    Profile,
    Project,
    Risk,
    Task,
    TranscriptSegment,
    UnresolvedQuestion,
)
from app.schemas.schemas import CopilotChatRequest, CopilotChatResponse
from app.services.providers.llm_provider import get_llm_provider
from app.services.rag_service import semantic_search_segments

router = APIRouter(prefix="/api", tags=["Copilot, Knowledge Graph, Analytics & Dashboard"])


@router.get("/dashboard/overview")
def dashboard_overview(
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    project_id: Optional[str] = None,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)

    m_q = db.query(Meeting).filter(Meeting.workspace_id == ws_id, Meeting.status != "archived")
    if project_id:
        m_q = m_q.filter(Meeting.project_id == project_id)
    if date_from:
        try:
            m_q = m_q.filter(Meeting.created_at >= datetime.fromisoformat(date_from))
        except ValueError:
            pass
    if date_to:
        try:
            m_q = m_q.filter(Meeting.created_at <= datetime.fromisoformat(date_to))
        except ValueError:
            pass

    meetings = m_q.order_by(Meeting.created_at.desc()).all()
    decisions = db.query(Decision).filter(Decision.workspace_id == ws_id).order_by(Decision.decision_date.desc()).all()
    commitments = db.query(Commitment).filter(Commitment.workspace_id == ws_id).order_by(Commitment.created_at.desc()).all()
    tasks = db.query(Task).filter(Task.workspace_id == ws_id).order_by(Task.created_at.desc()).all()
    questions = db.query(UnresolvedQuestion).filter(UnresolvedQuestion.workspace_id == ws_id).all()
    risks = db.query(Risk).filter(Risk.workspace_id == ws_id).all()
    conflicts = db.query(DecisionRelationship).filter(
        DecisionRelationship.workspace_id == ws_id,
        DecisionRelationship.resolution_status == "Open",
    ).count()

    total_seconds = sum(m.duration_seconds for m in meetings)
    pending_commitments = [c for c in commitments if c.status in ("Pending", "In Progress", "Delayed", "Overdue", "Not Verified")]
    overdue_commitments = [c for c in commitments if c.status == "Overdue"]
    completed_tasks = [t for t in tasks if t.status == "Done"]
    unresolved_q = [q for q in questions if q.status == "Unresolved"]

    activity_map: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"date": "", "meetings": 0, "decisions": 0, "minutes": 0})
    for m in meetings:
        day = m.created_at.strftime("%b %d")
        activity_map[day]["date"] = day
        activity_map[day]["meetings"] += 1
        activity_map[day]["minutes"] += round(m.duration_seconds / 60, 1)
    for d in decisions:
        day = d.decision_date.strftime("%b %d")
        activity_map[day]["date"] = day
        activity_map[day]["decisions"] += 1

    meeting_lookup = {m.id: m.title for m in db.query(Meeting).filter(Meeting.workspace_id == ws_id).all()}

    return {
        "stats": {
            "total_meetings": len(meetings),
            "total_recording_hours": round(total_seconds / 3600.0, 2),
            "decisions_made": len(decisions),
            "pending_commitments": len(pending_commitments),
            "completed_tasks": len(completed_tasks),
            "unresolved_questions": len(unresolved_q),
            "open_conflicts": conflicts,
        },
        "recent_meetings": [
            {
                "id": m.id,
                "title": m.title,
                "status": m.status,
                "duration_seconds": m.duration_seconds,
                "recording_source": m.recording_source,
                "template_type": m.template_type,
                "is_demo": m.is_demo,
                "created_at": m.created_at,
            }
            for m in meetings[:6]
        ],
        "upcoming_tasks": [
            {
                "id": t.id,
                "title": t.title,
                "assigned_to": t.assigned_to,
                "due_label": t.due_label,
                "priority": t.priority,
                "status": t.status,
            }
            for t in tasks if t.status != "Done"
        ][:6],
        "overdue_commitments": [
            {
                "id": c.id,
                "task_description": c.task_description,
                "owner_name": c.owner_name,
                "deadline_label": c.deadline_label,
                "meeting_id": c.meeting_id,
                "meeting_title": meeting_lookup.get(c.meeting_id, "Meeting"),
            }
            for c in overdue_commitments
        ][:6],
        "risk_overview": {
            "high": sum(1 for r in risks if r.risk_level == "High" and r.status != "Dismissed"),
            "medium": sum(1 for r in risks if r.risk_level == "Medium" and r.status != "Dismissed"),
            "low": sum(1 for r in risks if r.risk_level == "Low" and r.status != "Dismissed"),
            "items": [
                {
                    "id": r.id,
                    "title": r.title,
                    "risk_level": r.risk_level,
                    "is_ai_prediction": r.is_ai_prediction,
                    "meeting_id": r.meeting_id,
                    "meeting_title": meeting_lookup.get(r.meeting_id, "Meeting"),
                }
                for r in risks[:5]
            ],
        },
        "activity_chart": list(activity_map.values())[-10:],
        "decision_timeline": [
            {
                "id": d.id,
                "title": d.title,
                "decision_value": d.decision_value,
                "status": d.status,
                "speaker": d.speaker,
                "meeting_id": d.meeting_id,
                "meeting_title": meeting_lookup.get(d.meeting_id, "Meeting"),
                "decision_date": d.decision_date,
                "timestamp_seconds": d.timestamp_seconds,
            }
            for d in decisions[:8]
        ],
    }


@router.get("/search")
def global_search(
    q: str = Query(min_length=1),
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    like = f"%{q.strip()}%"
    meetings = db.query(Meeting).filter(Meeting.workspace_id == ws_id, Meeting.title.ilike(like)).limit(8).all()
    decisions = db.query(Decision).filter(Decision.workspace_id == ws_id, (Decision.title.ilike(like) | Decision.description.ilike(like))).limit(8).all()
    commitments = db.query(Commitment).filter(Commitment.workspace_id == ws_id, Commitment.task_description.ilike(like)).limit(8).all()
    questions = db.query(UnresolvedQuestion).filter(UnresolvedQuestion.workspace_id == ws_id, UnresolvedQuestion.question.ilike(like)).limit(8).all()
    ws_meetings = {m.id: m.title for m in db.query(Meeting.id, Meeting.title).filter(Meeting.workspace_id == ws_id).all()}
    transcript_rows = (
        db.query(TranscriptSegment)
        .filter(
            TranscriptSegment.meeting_id.in_(list(ws_meetings.keys()) or ["none"]),
            TranscriptSegment.is_final.is_(True),
            TranscriptSegment.text.ilike(like),
        )
        .order_by(TranscriptSegment.start_time_seconds.asc())
        .limit(10)
        .all()
    )

    return {
        "meetings": [{"id": m.id, "title": m.title, "status": m.status} for m in meetings],
        "decisions": [{"id": d.id, "title": d.title, "value": d.decision_value, "status": d.status, "meeting_id": d.meeting_id} for d in decisions],
        "commitments": [{"id": c.id, "task": c.task_description, "owner": c.owner_name, "status": c.status} for c in commitments],
        "questions": [{"id": uq.id, "question": uq.question, "status": uq.status} for uq in questions],
        "transcript_matches": [
            {
                "id": s.id,
                "meeting_id": s.meeting_id,
                "meeting_title": ws_meetings.get(s.meeting_id, "Meeting"),
                "speaker_name": s.speaker_name,
                "text": s.text,
                "start_time_seconds": s.start_time_seconds,
            }
            for s in transcript_rows
        ],
    }


# ============================================================================
# AI Meeting Copilot (Scoped RAG)
# ============================================================================
@router.post("/copilot/chat", response_model=CopilotChatResponse)
async def copilot_chat(
    payload: CopilotChatRequest,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)

    db.add(
        AIChatMessage(
            workspace_id=ws_id,
            user_id=current_user.id,
            meeting_id=payload.meeting_id,
            role="user",
            content=payload.message.strip(),
            citations_json=[],
        )
    )

    # Determine meeting scope
    scoped_meeting_ids: Optional[List[str]] = None
    if payload.compare_meeting_ids:
        scoped_meeting_ids = payload.compare_meeting_ids
    elif payload.meeting_id:
        scoped_meeting_ids = [payload.meeting_id]
    elif payload.project_id:
        scoped_meeting_ids = [
            m.id for m in db.query(Meeting.id).filter(Meeting.workspace_id == ws_id, Meeting.project_id == payload.project_id).all()
        ]

    citations = await semantic_search_segments(
        db=db,
        workspace_id=ws_id,
        query=payload.message,
        meeting_id=payload.meeting_id,
        top_k=8,
    )
    if scoped_meeting_ids is not None:
        allowed_set = set(scoped_meeting_ids)
        citations = [c for c in citations if c.meeting_id in allowed_set]

    meetings = {m.id: m.title for m in db.query(Meeting).filter(Meeting.workspace_id == ws_id).all()}

    dec_q = db.query(Decision).filter(Decision.workspace_id == ws_id)
    comm_q = db.query(Commitment).filter(Commitment.workspace_id == ws_id)
    uq_q = db.query(UnresolvedQuestion).filter(UnresolvedQuestion.workspace_id == ws_id)
    risk_q = db.query(Risk).filter(Risk.workspace_id == ws_id)

    if scoped_meeting_ids is not None:
        if not scoped_meeting_ids:
            dec_q = dec_q.filter(Decision.id == "none")
            comm_q = comm_q.filter(Commitment.id == "none")
            uq_q = uq_q.filter(UnresolvedQuestion.id == "none")
            risk_q = risk_q.filter(Risk.id == "none")
        else:
            dec_q = dec_q.filter(Decision.meeting_id.in_(scoped_meeting_ids))
            comm_q = comm_q.filter(Commitment.meeting_id.in_(scoped_meeting_ids))
            uq_q = uq_q.filter(UnresolvedQuestion.meeting_id.in_(scoped_meeting_ids))
            risk_q = risk_q.filter(Risk.meeting_id.in_(scoped_meeting_ids))

    decisions = [
        {
            "title": d.title,
            "description": d.description,
            "decision_value": d.decision_value,
            "status": d.status,
            "meeting_title": meetings.get(d.meeting_id, "Meeting"),
            "timestamp_seconds": d.timestamp_seconds,
        }
        for d in dec_q.order_by(Decision.decision_date.asc()).all()
    ]
    commitments = [
        {
            "owner_name": c.owner_name,
            "task_description": c.task_description,
            "deadline_label": c.deadline_label,
            "status": c.status,
            "meeting_title": meetings.get(c.meeting_id, "Meeting"),
            "timestamp_seconds": c.timestamp_seconds,
        }
        for c in comm_q.all()
    ]
    unresolved = [
        {
            "question": uq.question,
            "asked_by": uq.asked_by,
            "status": uq.status,
            "meeting_title": meetings.get(uq.meeting_id, "Meeting"),
            "timestamp_seconds": uq.timestamp_seconds,
        }
        for uq in uq_q.all()
    ]
    risks = [
        {
            "title": r.title,
            "risk_level": r.risk_level,
            "status": r.status,
            "explanation": r.explanation,
            "meeting_title": meetings.get(r.meeting_id, "Meeting"),
            "timestamp_seconds": r.timestamp_seconds,
        }
        for r in risk_q.all()
    ]

    llm = get_llm_provider()
    answer = await llm.answer_copilot(
        question=payload.message,
        retrieved_segments=citations,
        decisions=decisions,
        commitments=commitments,
        unresolved_questions=unresolved,
        risks=risks,
        focus=payload.focus,
    )
    has_evidence = bool(citations or decisions or commitments or unresolved or risks) and (
        "no supporting evidence exists" not in answer.lower()
    )

    db.add(
        AIChatMessage(
            workspace_id=ws_id,
            user_id=current_user.id,
            meeting_id=payload.meeting_id,
            role="assistant",
            content=answer,
            citations_json=[c.model_dump() for c in citations],
        )
    )
    db.commit()

    return CopilotChatResponse(
        answer=answer,
        citations=citations,
        has_evidence=has_evidence,
        provider_used=llm.name,
    )


@router.get("/copilot/history")
def copilot_history(
    meeting_id: Optional[str] = None,
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    q = db.query(AIChatMessage).filter(AIChatMessage.workspace_id == ws_id, AIChatMessage.user_id == current_user.id)
    if meeting_id:
        q = q.filter(AIChatMessage.meeting_id == meeting_id)
    return q.order_by(AIChatMessage.created_at.asc()).limit(50).all()


# ============================================================================
# Decision Knowledge Graph
# ============================================================================
@router.get("/graph")
def get_knowledge_graph(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)

    projects = db.query(Project).filter(Project.workspace_id == ws_id).all()
    meetings = db.query(Meeting).filter(Meeting.workspace_id == ws_id, Meeting.status != "archived").all()
    decisions = db.query(Decision).filter(Decision.workspace_id == ws_id).all()
    commitments = db.query(Commitment).filter(Commitment.workspace_id == ws_id).all()
    tasks = db.query(Task).filter(Task.workspace_id == ws_id).all()
    risks = db.query(Risk).filter(Risk.workspace_id == ws_id).all()
    rels = db.query(DecisionRelationship).filter(DecisionRelationship.workspace_id == ws_id).all()
    participants = (
        db.query(MeetingParticipant)
        .join(Meeting, Meeting.id == MeetingParticipant.meeting_id)
        .filter(Meeting.workspace_id == ws_id)
        .all()
    )

    nodes: List[Dict[str, Any]] = []
    edges: List[Dict[str, Any]] = []
    people_seen = set()

    def add_person(name: str) -> str:
        clean = (name or "Unknown").split("(")[0].strip()
        pid = f"person-{clean.lower().replace(' ', '_')}"
        if pid not in people_seen:
            people_seen.add(pid)
            nodes.append({"id": pid, "type": "person", "label": clean, "meta": {"entity": "Person"}})
        return pid

    for p in projects:
        nodes.append({"id": f"project-{p.id}", "type": "project", "label": p.name, "meta": {"status": p.status}})

    for m in meetings:
        mid = f"meeting-{m.id}"
        nodes.append({"id": mid, "type": "meeting", "label": m.title, "meta": {"status": m.status, "meeting_id": m.id}})
        if m.project_id:
            edges.append({"id": f"e-{mid}-proj", "source": mid, "target": f"project-{m.project_id}", "label": "discussed project"})

    for part in participants:
        pid = add_person(part.display_name)
        edges.append({"id": f"e-{pid}-m-{part.meeting_id}", "source": pid, "target": f"meeting-{part.meeting_id}", "label": "attended"})

    for d in decisions:
        did = f"decision-{d.id}"
        nodes.append({
            "id": did,
            "type": "decision",
            "label": f"{d.title}: {d.decision_value}" if d.decision_value else d.title,
            "meta": {"status": d.status, "meeting_id": d.meeting_id, "confidence": d.confidence},
        })
        pid = add_person(d.speaker)
        edges.append({"id": f"e-{pid}-{did}", "source": pid, "target": did, "label": "made decision"})
        edges.append({"id": f"e-m-{did}", "source": f"meeting-{d.meeting_id}", "target": did, "label": "produced"})
        if d.depends_on_decision_id:
            edges.append({"id": f"e-dep-{d.id}", "source": f"decision-{d.depends_on_decision_id}", "target": did, "label": "depends on"})

    for rel in rels:
        edges.append({
            "id": f"e-rel-{rel.id}",
            "source": f"decision-{rel.source_decision_id}",
            "target": f"decision-{rel.target_decision_id}",
            "label": f"{rel.relationship_type} ({rel.difference_summary})",
        })

    for c in commitments:
        cid = f"commitment-{c.id}"
        nodes.append({
            "id": cid,
            "type": "commitment",
            "label": c.task_description[:48],
            "meta": {"status": c.status, "deadline": c.deadline_label},
        })
        pid = add_person(c.owner_name)
        edges.append({"id": f"e-{pid}-{cid}", "source": pid, "target": cid, "label": "owns commitment"})

    for t in tasks:
        tid = f"task-{t.id}"
        nodes.append({"id": tid, "type": "task", "label": t.title[:48], "meta": {"status": t.status, "priority": t.priority}})
        if t.project_id:
            edges.append({"id": f"e-{tid}-proj", "source": tid, "target": f"project-{t.project_id}", "label": "belongs to project"})

    for r in risks:
        rid = f"risk-{r.id}"
        nodes.append({"id": rid, "type": "risk", "label": r.title, "meta": {"risk_level": r.risk_level, "ai_predicted": r.is_ai_prediction}})
        if r.project_id:
            edges.append({"id": f"e-{rid}-proj", "source": rid, "target": f"project-{r.project_id}", "label": "affects project"})

    return {"nodes": nodes, "edges": edges}


# ============================================================================
# Meeting Analytics
# ============================================================================
@router.get("/analytics")
def get_analytics(
    x_workspace_id: Optional[str] = Header(default=None),
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ws_id = get_user_workspace_id(db, current_user.id, x_workspace_id)
    meetings = db.query(Meeting).filter(Meeting.workspace_id == ws_id, Meeting.status != "archived").all()
    participants = (
        db.query(MeetingParticipant)
        .join(Meeting, Meeting.id == MeetingParticipant.meeting_id)
        .filter(Meeting.workspace_id == ws_id)
        .all()
    )
    decisions = db.query(Decision).filter(Decision.workspace_id == ws_id).all()
    commitments = db.query(Commitment).filter(Commitment.workspace_id == ws_id).all()
    tasks = db.query(Task).filter(Task.workspace_id == ws_id).all()
    questions = db.query(UnresolvedQuestion).filter(UnresolvedQuestion.workspace_id == ws_id).all()
    risks = db.query(Risk).filter(Risk.workspace_id == ws_id).all()

    weekly = defaultdict(lambda: {"week": "", "meetings": 0, "duration_minutes": 0})
    for m in meetings:
        wk = m.created_at.strftime("Week %W")
        weekly[wk]["week"] = wk
        weekly[wk]["meetings"] += 1
        weekly[wk]["duration_minutes"] += round(m.duration_seconds / 60.0, 1)

    speaker_totals = defaultdict(int)
    for p in participants:
        speaker_totals[p.display_name] += p.speaking_seconds

    decisions_by_status = defaultdict(int)
    for d in decisions:
        decisions_by_status[d.status] += 1

    risks_by_level = {"Low": 0, "Medium": 0, "High": 0}
    for r in risks:
        if r.risk_level in risks_by_level:
            risks_by_level[r.risk_level] += 1

    total_tasks = len(tasks)
    done_tasks = sum(1 for t in tasks if t.status == "Done")
    completion_rate = round((done_tasks / total_tasks) * 100, 1) if total_tasks else 0.0

    return {
        "meetings_per_week": list(weekly.values()),
        "speaker_participation": [
            {"speaker": name, "minutes": round(sec / 60.0, 1)}
            for name, sec in sorted(speaker_totals.items(), key=lambda x: x[1], reverse=True)
        ],
        "decisions_by_status": [{"status": k, "count": v} for k, v in decisions_by_status.items()],
        "task_completion_rate": completion_rate,
        "tasks_summary": {"total": total_tasks, "done": done_tasks},
        "commitments_summary": {
            "total": len(commitments),
            "pending": sum(1 for c in commitments if c.status in ("Pending", "In Progress", "Delayed", "Not Verified")),
            "completed": sum(1 for c in commitments if c.status == "Completed"),
            "overdue": sum(1 for c in commitments if c.status == "Overdue"),
        },
        "unresolved_questions_count": sum(1 for q in questions if q.status == "Unresolved"),
        "resolved_questions_count": sum(1 for q in questions if q.status == "Resolved"),
        "risk_trends": [{"level": k, "count": v} for k, v in risks_by_level.items()],
    }
