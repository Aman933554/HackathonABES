import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Dict

from sqlalchemy.orm import Session

from app.core.security import ensure_user_profile_and_workspace, hash_password
from app.db.models import (
    Commitment,
    Decision,
    DecisionRelationship,
    Integration,
    Meeting,
    MeetingHighlight,
    MeetingParticipant,
    Notification,
    Profile,
    Project,
    Risk,
    SharedMeeting,
    Task,
    TranscriptSegment,
    UnresolvedQuestion,
)
from app.services.providers.llm_provider import _deterministic_embedding

DEMO_EMAIL = "demo@vinxa.ai"
DEMO_PASSWORD = "VinxaDemo2026!"


def seed_hackathon_demo_data(db: Session, user_id: str, workspace_id: str, reset_demo: bool = False) -> Dict:
    """
    Seeds the complete Hackathon Demo Scenario into the given workspace:
    - Meeting 1: Approves December 10 deadline, ₹50,000 budget, Rahul commits to frontend by December 5.
    - Meeting 2: Proposes changing deadline to December 15 and budget to ₹75,000 -> Contradiction Radar!
    """
    existing_demo = (
        db.query(Meeting)
        .filter(Meeting.workspace_id == workspace_id, Meeting.is_demo.is_(True))
        .all()
    )
    if existing_demo and not reset_demo:
        return {"seeded": False, "message": "Demo data already present in workspace.", "meetings": len(existing_demo)}

    if existing_demo and reset_demo:
        for m in existing_demo:
            db.delete(m)
        db.query(Project).filter(Project.workspace_id == workspace_id, Project.name == "VINXA Core Launch").delete()
        db.commit()

    now = datetime.now(timezone.utc)

    # Project
    project = Project(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        name="VINXA Core Launch",
        description="Flagship Q4 autonomous meeting intelligence platform release.",
        status="active",
        color="#3B82F6",
        created_by=user_id,
    )
    db.add(project)
    db.flush()

    # -------------------- MEETING 1 --------------------
    m1_id = str(uuid.uuid4())
    m1 = Meeting(
        id=m1_id,
        workspace_id=workspace_id,
        project_id=project.id,
        owner_id=user_id,
        title="Meeting 1: Sprint 1 Kickoff & Budget Approval",
        description="[DEMO DATA] Initial alignment on launch deadline, frontend milestones, and Q4 budget.",
        status="completed",
        recording_source="demo",
        language="en",
        summary_language="en",
        started_at=now - timedelta(days=3, hours=2),
        ended_at=now - timedelta(days=3, hours=1, minutes=32),
        duration_seconds=1680,
        is_demo=True,
        consent_acknowledged=True,
        summary_json={
            "executive_summary": (
                "[Demo AI Summary] The team approved a December 10 project deadline and a ₹50,000 Q4 tooling budget. "
                "Rahul committed to completing the frontend by December 5. Backend staging readiness remains an open question."
            ),
            "meeting_overview": "Participants: Ananya (PM), Rahul (Frontend). Duration: 28 minutes.",
            "key_discussion_points": [
                "Confirmed Q4 launch scope and Live Meeting Studio milestones.",
                "Rahul committed to delivering frontend login page and studio UI by December 5.",
                "Approved December 10 launch deadline and ₹50,000 infrastructure budget.",
                "Flagged dependency on backend API staging server timeline.",
            ],
            "important_decisions": [
                {
                    "title": "Project Delivery Deadline",
                    "description": "Team approved the project launch deadline of December 10.",
                    "topic_key": "project_deadline",
                    "decision_value": "December 10",
                    "speaker": "Ananya (PM)",
                    "status": "Approved",
                    "evidence_excerpt": "Let's officially approve the project deadline as December 10.",
                    "timestamp_seconds": 48.0,
                },
                {
                    "title": "Project Cloud & Tooling Budget",
                    "description": "Approved ₹50,000 budget for speech and LLM APIs.",
                    "topic_key": "budget",
                    "decision_value": "₹50,000",
                    "speaker": "Ananya (PM)",
                    "status": "Approved",
                    "evidence_excerpt": "We are approving the Q4 cloud and speech budget at ₹50,000.",
                    "timestamp_seconds": 72.0,
                },
            ],
            "action_items": [
                {"title": "Complete frontend login page and studio UI", "assigned_to": "Rahul", "deadline": "December 5", "priority": "High"}
            ],
            "assigned_responsibilities": [
                {"person": "Rahul", "responsibility": "Frontend login page & Live Meeting Studio UI"},
                {"person": "Ananya", "responsibility": "Backend staging coordination & stakeholder sign-off"},
            ],
            "deadlines": [
                {"item": "Frontend UI completion", "deadline": "December 5", "owner": "Rahul"},
                {"item": "Project Launch", "deadline": "December 10", "owner": "Team"},
            ],
            "unresolved_questions": [
                {"question": "When will the backend API staging server be ready?", "asked_by": "Rahul", "timestamp_seconds": 95.0}
            ],
            "risks_and_blockers": [
                {
                    "title": "Backend Staging Dependency Delay",
                    "category": "Dependencies",
                    "risk_level": "Medium",
                    "explanation": "AI-Predicted Risk: Backend API staging timeline is unconfirmed and could block Rahul's Dec 5 integration.",
                    "evidence_excerpt": "When will the backend API staging server be ready?",
                    "timestamp_seconds": 95.0,
                    "suggested_mitigation": "Confirm staging deployment date with backend lead within 24 hours.",
                }
            ],
            "recommended_next_steps": [
                "Track Rahul's December 5 frontend commitment in PromiseGuard AI.",
                "Resolve backend staging readiness question before integration testing.",
            ],
            "summary_language": "en",
            "provider_used": "demo-local-intelligence",
            "is_demo_ai": True,
        },
    )
    db.add(m1)
    db.flush()

    m1_participants = [
        MeetingParticipant(meeting_id=m1_id, speaker_label="Speaker 1", display_name="Ananya (PM)", is_verified=False, speaking_seconds=940),
        MeetingParticipant(meeting_id=m1_id, speaker_label="Speaker 2", display_name="Rahul (Frontend)", is_verified=False, speaking_seconds=740),
    ]
    db.add_all(m1_participants)

    m1_segments = [
        ("Speaker 1", "Ananya (PM)", "Welcome everyone to Sprint 1 Kickoff. Let's lock down our release timeline and budget.", 5.0, 18.0),
        ("Speaker 2", "Rahul (Frontend)", "I have scoped the UI components. I will complete the frontend by December 5.", 22.0, 39.0),
        ("Speaker 1", "Ananya (PM)", "Awesome. Let's officially approve the project deadline as December 10.", 44.0, 62.0),
        ("Speaker 1", "Ananya (PM)", "Also, we are approving the Q4 cloud and speech API budget at ₹50,000.", 66.0, 84.0),
        ("Speaker 2", "Rahul (Frontend)", "When will the backend API staging server be ready for frontend integration?", 89.0, 108.0),
        ("Speaker 1", "Ananya (PM)", "If backend staging slips past December 3, integration testing could be delayed.", 112.0, 130.0),
    ]
    m1_seg_ids = []
    for sp_lbl, sp_name, txt, s_t, e_t in m1_segments:
        seg_id = str(uuid.uuid4())
        m1_seg_ids.append(seg_id)
        db.add(
            TranscriptSegment(
                id=seg_id,
                meeting_id=m1_id,
                speaker_label=sp_lbl,
                speaker_name=sp_name,
                text=txt,
                language="en",
                start_time_seconds=s_t,
                end_time_seconds=e_t,
                is_final=True,
                confidence=0.97,
                provider="demo-sample",
                embedding_json=_deterministic_embedding(txt),
            )
        )
    db.flush()

    d1_deadline = Decision(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m1_id,
        title="Project Delivery Deadline",
        description="Team approved the project launch deadline of December 10.",
        topic_key="project_deadline",
        decision_value="December 10",
        speaker="Ananya (PM)",
        speaker_id="Speaker 1",
        transcript_segment_id=m1_seg_ids[2],
        timestamp_seconds=44.0,
        decision_date=now - timedelta(days=3),
        status="Approved",
        evidence_excerpt="Let's officially approve the project deadline as December 10.",
        is_ai_extracted=True,
        confidence=0.97,
        approved_by="Ananya (PM)",
        approved_at=now - timedelta(days=3),
        change_history_json=[
            {"timestamp": (now - timedelta(days=3)).isoformat(), "actor": "Ananya (PM)", "action": "Approved baseline deadline", "new_value": "December 10"}
        ],
    )
    d1_budget = Decision(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m1_id,
        title="Q4 Infrastructure & AI Budget",
        description="Approved budget of ₹50,000 for speech & LLM providers.",
        topic_key="budget",
        decision_value="₹50,000",
        speaker="Ananya (PM)",
        speaker_id="Speaker 1",
        transcript_segment_id=m1_seg_ids[3],
        timestamp_seconds=66.0,
        decision_date=now - timedelta(days=3),
        status="Approved",
        evidence_excerpt="Also, we are approving the Q4 cloud and speech API budget at ₹50,000.",
        is_ai_extracted=True,
        confidence=0.96,
        approved_by="Ananya (PM)",
        approved_at=now - timedelta(days=3),
        change_history_json=[
            {"timestamp": (now - timedelta(days=3)).isoformat(), "actor": "Ananya (PM)", "action": "Approved baseline budget", "new_value": "₹50,000"}
        ],
    )
    db.add_all([d1_deadline, d1_budget])

    c1 = Commitment(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m1_id,
        task_description="Complete the frontend login page and Live Meeting Studio UI",
        owner_name="Rahul",
        deadline=now + timedelta(days=6),
        deadline_label="December 5",
        status="Pending",
        verified_by_user=False,
        evidence_excerpt="I will complete the frontend by December 5.",
        timestamp_seconds=22.0,
        transcript_segment_id=m1_seg_ids[1],
        speaker_id="Speaker 2",
        confidence=0.95,
        history_json=[{"timestamp": (now - timedelta(days=3)).isoformat(), "actor": "PromiseGuard AI", "action": "Extracted commitment as Pending"}],
    )
    c_overdue = Commitment(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m1_id,
        task_description="Publish API authentication contract & Swagger schema",
        owner_name="Vikram",
        deadline=now - timedelta(days=1),
        deadline_label="Yesterday",
        status="Overdue",
        verified_by_user=False,
        evidence_excerpt="Follow-up action from Sprint 0 planning.",
        timestamp_seconds=112.0,
    )
    db.add_all([c1, c_overdue])
    db.flush()

    t1 = Task(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m1_id,
        commitment_id=c1.id,
        title="Complete frontend login page & studio UI",
        description="Extracted from Rahul's commitment in Meeting 1.",
        assigned_to="Rahul",
        due_date=now + timedelta(days=6),
        due_label="December 5",
        priority="High",
        status="In Progress",
    )
    db.add(t1)

    q1 = UnresolvedQuestion(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m1_id,
        question="When will the backend API staging server be ready?",
        asked_by="Rahul (Frontend)",
        assigned_to="Backend Lead",
        status="Unresolved",
        timestamp_seconds=89.0,
    )
    db.add(q1)

    r1 = Risk(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m1_id,
        title="Backend Staging Dependency Risk",
        category="Missing Dependencies",
        risk_level="Medium",
        explanation="AI-Predicted Risk: Backend API staging server readiness is unconfirmed and may block frontend integration.",
        evidence_excerpt="If backend staging slips past December 3, integration testing could be delayed.",
        timestamp_seconds=112.0,
        suggested_mitigation="Confirm staging deployment ETA with backend team and provide mock endpoints.",
        is_ai_prediction=True,
        status="Open",
    )
    db.add(r1)

    db.add(
        MeetingHighlight(
            meeting_id=m1_id,
            created_by=user_id,
            speaker="Ananya (PM)",
            transcript_segment="Let's officially approve the project deadline as December 10.",
            category="Important Decision",
            timestamp_seconds=44.0,
            note="Baseline launch date approved.",
        )
    )

    # -------------------- MEETING 2 --------------------
    m2_id = str(uuid.uuid4())
    m2 = Meeting(
        id=m2_id,
        workspace_id=workspace_id,
        project_id=project.id,
        owner_id=user_id,
        title="Meeting 2: Mid-Sprint Scope & Budget Review",
        description="[DEMO DATA] Proposes moving deadline to December 15 and raising budget to ₹75,000.",
        status="completed",
        recording_source="demo",
        language="en",
        summary_language="en",
        started_at=now - timedelta(days=1, hours=3),
        ended_at=now - timedelta(days=1, hours=2, minutes=25),
        duration_seconds=2100,
        is_demo=True,
        consent_acknowledged=True,
        summary_json={
            "executive_summary": (
                "[Demo AI Summary] The team discussed new WebSocket diarization scope and proposed shifting the "
                "project deadline to December 15 and increasing the budget to ₹75,000. Contradiction Radar flagged "
                "conflicts with Meeting 1's approved baselines."
            ),
            "meeting_overview": "Participants: Ananya (PM), Rahul (Frontend). Duration: 35 minutes.",
            "key_discussion_points": [
                "Reviewed real-time speaker diarization & multilingual Hinglish support.",
                "Proposed shifting launch deadline from December 10 to December 15.",
                "Proposed budget increase from ₹50,000 to ₹75,000.",
                "Rahul committed to completing integration tests by Friday.",
            ],
            "important_decisions": [
                {
                    "title": "Project Delivery Deadline",
                    "description": "Proposed moving the launch deadline to December 15.",
                    "topic_key": "project_deadline",
                    "decision_value": "December 15",
                    "speaker": "Rahul (Frontend)",
                    "status": "Proposed",
                    "evidence_excerpt": "I propose changing the project deadline to December 15.",
                    "timestamp_seconds": 36.0,
                },
                {
                    "title": "Q4 Infrastructure & AI Budget",
                    "description": "New budget proposal of ₹75,000 for Deepgram & GPU compute.",
                    "topic_key": "budget",
                    "decision_value": "₹75,000",
                    "speaker": "Ananya (PM)",
                    "status": "Proposed",
                    "evidence_excerpt": "That brings our new budget proposal to ₹75,000.",
                    "timestamp_seconds": 64.0,
                },
            ],
            "action_items": [
                {"title": "Complete API integration tests & docs", "assigned_to": "Rahul", "deadline": "Friday", "priority": "High"}
            ],
            "assigned_responsibilities": [
                {"person": "Rahul", "responsibility": "Integration tests & API docs"},
                {"person": "Ananya", "responsibility": "Stakeholder sign-off on ₹75,000 budget delta"},
            ],
            "deadlines": [
                {"item": "Integration tests", "deadline": "Friday", "owner": "Rahul"}
            ],
            "unresolved_questions": [
                {"question": "Who approves the extra ₹25,000 cloud budget variance?", "asked_by": "Ananya (PM)", "timestamp_seconds": 92.0}
            ],
            "risks_and_blockers": [
                {
                    "title": "Budget Overrun & Schedule Slippage Risk",
                    "category": "Budget & Timeline",
                    "risk_level": "High",
                    "explanation": "AI-Predicted Risk: Proposed +5 day delay and +₹25,000 cost variance conflict with approved baseline.",
                    "evidence_excerpt": "I propose changing the project deadline to December 15.",
                    "timestamp_seconds": 36.0,
                    "suggested_mitigation": "Review scope trade-offs in Contradiction Radar before approving changes.",
                }
            ],
            "recommended_next_steps": [
                "Resolve both detected conflicts in Contradiction Radar.",
                "Confirm stakeholder budget approval.",
            ],
            "summary_language": "en",
            "provider_used": "demo-local-intelligence",
            "is_demo_ai": True,
        },
    )
    db.add(m2)
    db.flush()

    db.add_all([
        MeetingParticipant(meeting_id=m2_id, speaker_label="Speaker 1", display_name="Ananya (PM)", is_verified=False, speaking_seconds=1100),
        MeetingParticipant(meeting_id=m2_id, speaker_label="Speaker 2", display_name="Rahul (Frontend)", is_verified=False, speaking_seconds=1000),
    ])

    m2_segments = [
        ("Speaker 1", "Ananya (PM)", "Thanks for joining the Mid-Sprint Review. Let's inspect our diarization scope and costs.", 6.0, 22.0),
        ("Speaker 2", "Rahul (Frontend)", "With multilingual Hinglish transcription added, I propose changing the project deadline to December 15.", 36.0, 56.0),
        ("Speaker 1", "Ananya (PM)", "With Deepgram streaming enabled, that brings our new budget proposal to ₹75,000.", 64.0, 84.0),
        ("Speaker 2", "Rahul (Frontend)", "Who approves the extra ₹25,000 cloud budget variance before Friday?", 92.0, 108.0),
        ("Speaker 1", "Ananya (PM)", "Good question. Also Rahul, can you wrap up the integration tests?", 112.0, 125.0),
        ("Speaker 2", "Rahul (Frontend)", "Yes, I will complete the integration tests and documentation by Friday.", 129.0, 146.0),
    ]
    m2_seg_ids = []
    for sp_lbl, sp_name, txt, s_t, e_t in m2_segments:
        seg_id = str(uuid.uuid4())
        m2_seg_ids.append(seg_id)
        db.add(
            TranscriptSegment(
                id=seg_id,
                meeting_id=m2_id,
                speaker_label=sp_lbl,
                speaker_name=sp_name,
                text=txt,
                language="en",
                start_time_seconds=s_t,
                end_time_seconds=e_t,
                is_final=True,
                confidence=0.96,
                provider="demo-sample",
                embedding_json=_deterministic_embedding(txt),
            )
        )
    db.flush()

    d2_deadline = Decision(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m2_id,
        title="Project Delivery Deadline",
        description="Proposed moving launch deadline to December 15 due to multilingual scope.",
        topic_key="project_deadline",
        decision_value="December 15",
        speaker="Rahul (Frontend)",
        speaker_id="Speaker 2",
        transcript_segment_id=m2_seg_ids[1],
        timestamp_seconds=36.0,
        decision_date=now - timedelta(days=1),
        status="Proposed",
        evidence_excerpt="I propose changing the project deadline to December 15.",
        is_ai_extracted=True,
        confidence=0.92,
        change_history_json=[
            {"timestamp": (now - timedelta(days=1)).isoformat(), "actor": "VINXA AI Extraction", "action": "Proposed change from December 10", "new_value": "December 15"}
        ],
    )
    d2_budget = Decision(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m2_id,
        title="Q4 Infrastructure & AI Budget",
        description="Proposed raising Q4 speech/compute budget to ₹75,000.",
        topic_key="budget",
        decision_value="₹75,000",
        speaker="Ananya (PM)",
        speaker_id="Speaker 1",
        transcript_segment_id=m2_seg_ids[2],
        timestamp_seconds=64.0,
        decision_date=now - timedelta(days=1),
        status="Proposed",
        evidence_excerpt="With Deepgram streaming enabled, that brings our new budget proposal to ₹75,000.",
        is_ai_extracted=True,
        confidence=0.91,
        change_history_json=[
            {"timestamp": (now - timedelta(days=1)).isoformat(), "actor": "VINXA AI Extraction", "action": "Proposed increase from ₹50,000", "new_value": "₹75,000"}
        ],
    )
    db.add_all([d2_deadline, d2_budget])
    db.flush()

    # Decision Relationships (Contradiction Radar!)
    rel_deadline = DecisionRelationship(
        workspace_id=workspace_id,
        source_decision_id=d1_deadline.id,
        target_decision_id=d2_deadline.id,
        relationship_type="contradicts",
        previous_value="December 10",
        proposed_value="December 15",
        difference_summary="+5 days",
        explanation=(
            "Meeting 1 approved the project deadline as December 10. "
            "Meeting 2 proposed shifting the deadline to December 15 (+5 days)."
        ),
        resolution_status="Open",
    )
    rel_budget = DecisionRelationship(
        workspace_id=workspace_id,
        source_decision_id=d1_budget.id,
        target_decision_id=d2_budget.id,
        relationship_type="contradicts",
        previous_value="₹50,000",
        proposed_value="₹75,000",
        difference_summary="₹25,000",
        explanation=(
            "Meeting 1 approved a ₹50,000 budget. Meeting 2 proposed ₹75,000 (+₹25,000 increase). "
            "Approved baseline remains ₹50,000 until explicitly accepted."
        ),
        resolution_status="Open",
    )
    db.add_all([rel_deadline, rel_budget])

    c2 = Commitment(
        id=str(uuid.uuid4()),
        workspace_id=workspace_id,
        project_id=project.id,
        meeting_id=m2_id,
        task_description="Complete API integration tests and documentation",
        owner_name="Rahul",
        deadline=now + timedelta(days=4),
        deadline_label="Friday",
        status="Pending",
        verified_by_user=False,
        evidence_excerpt="I will complete the integration tests and documentation by Friday.",
        timestamp_seconds=129.0,
    )
    db.add(c2)
    db.flush()

    db.add(
        Task(
            id=str(uuid.uuid4()),
            workspace_id=workspace_id,
            project_id=project.id,
            meeting_id=m2_id,
            commitment_id=c2.id,
            title="Write integration tests & API docs",
            description="Follow-up task from Meeting 2.",
            assigned_to="Rahul",
            due_date=now + timedelta(days=4),
            due_label="Friday",
            priority="Medium",
            status="Todo",
        )
    )

    db.add(
        UnresolvedQuestion(
            id=str(uuid.uuid4()),
            workspace_id=workspace_id,
            project_id=project.id,
            meeting_id=m2_id,
            question="Who approves the extra ₹25,000 cloud budget variance?",
            asked_by="Rahul (Frontend)",
            assigned_to="Finance / Sponsor",
            status="Unresolved",
            timestamp_seconds=92.0,
        )
    )

    db.add(
        Risk(
            id=str(uuid.uuid4()),
            workspace_id=workspace_id,
            project_id=project.id,
            meeting_id=m2_id,
            title="Schedule & Budget Baseline Conflict",
            category="Scope Creep",
            risk_level="High",
            explanation="AI-Predicted Risk: Both delivery deadline (+5 days) and budget (+₹25,000) diverge from approved Sprint 1 baselines.",
            evidence_excerpt="I propose changing the project deadline to December 15.",
            timestamp_seconds=36.0,
            suggested_mitigation="Convene quick decision review in Contradiction Radar and lock final baseline.",
            is_ai_prediction=True,
            status="Open",
        )
    )

    db.add(
        MeetingHighlight(
            meeting_id=m2_id,
            created_by=user_id,
            speaker="Rahul (Frontend)",
            transcript_segment="With multilingual Hinglish transcription added, I propose changing the project deadline to December 15.",
            category="Risk",
            timestamp_seconds=36.0,
            note="Potential timeline contradiction flagged.",
        )
    )

    # Shareable link for Meeting 1
    db.add(
        SharedMeeting(
            meeting_id=m1_id,
            created_by=user_id,
            share_token=f"demo-{secrets.token_urlsafe(6)}",
            is_active=True,
            include_transcript=True,
            expires_at=now + timedelta(days=30),
        )
    )

    # Notifications
    db.add_all([
        Notification(
            workspace_id=workspace_id,
            user_id=user_id,
            type="conflict",
            title="Contradiction Detected: Budget ₹50,000 vs ₹75,000",
            message="Meeting 2 proposed ₹75,000 (+₹25,000) against Meeting 1 approved ₹50,000.",
            link_url="/dashboard/decisions",
        ),
        Notification(
            workspace_id=workspace_id,
            user_id=user_id,
            type="conflict",
            title="Timeline Conflict: December 10 vs December 15",
            message="Meeting 2 proposed moving the project deadline by +5 days.",
            link_url="/dashboard/decisions",
        ),
        Notification(
            workspace_id=workspace_id,
            user_id=user_id,
            type="overdue",
            title="Overdue Commitment: API Auth Contract",
            message="Vikram's commitment from Sprint planning is marked overdue.",
            link_url="/dashboard/commitments",
        ),
        Notification(
            workspace_id=workspace_id,
            user_id=user_id,
            type="question",
            title="Unresolved Question: Backend Staging Server",
            message="Rahul asked when the backend API staging server will be ready.",
            link_url="/dashboard/intelligence",
        ),
    ])

    # Default Integration placeholders (unconfigured until user adds credentials)
    for prov in ("jira", "azure_devops", "notion", "slack"):
        exists = (
            db.query(Integration)
            .filter(Integration.workspace_id == workspace_id, Integration.provider == prov)
            .first()
        )
        if not exists:
            db.add(
                Integration(
                    workspace_id=workspace_id,
                    user_id=user_id,
                    provider=prov,
                    is_enabled=False,
                    config_json={},
                )
            )

    db.commit()
    return {"seeded": True, "message": "Hackathon Demo Workspace seeded successfully.", "meetings": 2}


def ensure_demo_account(db: Session) -> Profile:
    demo = db.query(Profile).filter(Profile.email == DEMO_EMAIL).first()
    if not demo:
        demo = Profile(
            id=str(uuid.uuid4()),
            email=DEMO_EMAIL,
            full_name="Ananya Sharma (Demo)",
            password_hash=hash_password(DEMO_PASSWORD),
            role="owner",
            preferred_language="en",
            email_verified=True,
        )
        db.add(demo)
        db.commit()
        db.refresh(demo)
    demo = ensure_user_profile_and_workspace(
        db, user_id=demo.id, email=demo.email, full_name=demo.full_name, role="owner"
    )
    from app.core.security import get_user_workspace_id
    ws_id = get_user_workspace_id(db, demo.id)
    seed_hackathon_demo_data(db, user_id=demo.id, workspace_id=ws_id, reset_demo=False)
    return demo
