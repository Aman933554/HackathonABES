import re
from datetime import datetime
from typing import List, Optional, Tuple

from sqlalchemy.orm import Session

from app.db.models import Decision, DecisionRelationship, Meeting, Notification


def _parse_money(val: str) -> Optional[Tuple[str, int]]:
    m = re.search(r"([₹$])\s*([\d,]+)", val or "")
    if not m:
        return None
    return m.group(1), int(m.group(2).replace(",", ""))


def _parse_month_day(val: str) -> Optional[datetime]:
    for fmt in ("%Y %B %d", "%Y %b %d"):
        try:
            return datetime.strptime(f"2026 {val.strip()}", fmt)
        except ValueError:
            continue
    return None


def detect_contradictions_for_decision(
    db: Session,
    workspace_id: str,
    user_id: str,
    new_decision: Decision,
) -> List[DecisionRelationship]:
    """
    Compares a newly added/extracted decision against prior decisions in the same workspace.
    Never automatically overwrites prior approved decisions.
    """
    prior_decisions = (
        db.query(Decision)
        .filter(
            Decision.workspace_id == workspace_id,
            Decision.id != new_decision.id,
            Decision.meeting_id != new_decision.meeting_id,
        )
        .order_by(Decision.decision_date.desc())
        .all()
    )

    created: List[DecisionRelationship] = []
    new_topic = (new_decision.topic_key or "").lower().strip()
    new_val = (new_decision.decision_value or "").strip()

    for prev in prior_decisions:
        prev_topic = (prev.topic_key or "").lower().strip()
        prev_val = (prev.decision_value or "").strip()

        same_topic = bool(new_topic and prev_topic and new_topic == prev_topic)
        if not same_topic:
            # Check title keyword similarity
            a_words = set(re.findall(r"[a-z]{4,}", new_decision.title.lower()))
            b_words = set(re.findall(r"[a-z]{4,}", prev.title.lower()))
            same_topic = len(a_words & b_words) >= 2

        if not same_topic or not prev_val or not new_val or prev_val.lower() == new_val.lower():
            continue

        # Avoid duplicate link
        existing = (
            db.query(DecisionRelationship)
            .filter(
                DecisionRelationship.source_decision_id == prev.id,
                DecisionRelationship.target_decision_id == new_decision.id,
            )
            .first()
        )
        if existing:
            continue

        # Compute meaningful difference
        diff_summary = f"Changed from '{prev_val}' to '{new_val}'"
        m_prev = _parse_money(prev_val)
        m_new = _parse_money(new_val)
        if m_prev and m_new and m_prev[0] == m_new[0]:
            delta = abs(m_new[1] - m_prev[1])
            diff_summary = f"{m_prev[0]}{delta:,}"

        d_prev = _parse_month_day(prev_val)
        d_new = _parse_month_day(new_val)
        if d_prev and d_new:
            days_delta = (d_new - d_prev).days
            sign = "+" if days_delta > 0 else ""
            diff_summary = f"{sign}{days_delta} days"

        prev_meeting = db.query(Meeting).filter(Meeting.id == prev.meeting_id).first()
        new_meeting = db.query(Meeting).filter(Meeting.id == new_decision.meeting_id).first()
        prev_title = prev_meeting.title if prev_meeting else "Previous Meeting"
        new_title = new_meeting.title if new_meeting else "Current Meeting"

        rel = DecisionRelationship(
            workspace_id=workspace_id,
            source_decision_id=prev.id,
            target_decision_id=new_decision.id,
            relationship_type="contradicts",
            previous_value=prev_val,
            proposed_value=new_val,
            difference_summary=diff_summary,
            explanation=(
                f"CONFLICT DETECTED on '{new_decision.title}': '{prev_title}' had status "
                f"'{prev.status}' with value '{prev_val}', whereas '{new_title}' proposed '{new_val}' "
                f"(Difference: {diff_summary}). Prior approved decision remains intact until reviewed."
            ),
            resolution_status="Open",
        )
        db.add(rel)
        created.append(rel)

        db.add(
            Notification(
                workspace_id=workspace_id,
                user_id=user_id,
                type="conflict",
                title=f"Decision Conflict Detected: {new_decision.title}",
                message=f"Previous: {prev_val} vs Proposed: {new_val} (Difference: {diff_summary})",
                link_url="/dashboard/decisions",
            )
        )

    return created
