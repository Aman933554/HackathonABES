import math
from typing import List, Optional

from sqlalchemy.orm import Session

from app.db.models import Meeting, TranscriptSegment
from app.schemas.schemas import CopilotCitation
from app.services.providers.llm_provider import get_llm_provider


def cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return dot / (na * nb)


async def index_segment_embedding(db: Session, segment: TranscriptSegment) -> None:
    llm = get_llm_provider()
    segment.embedding_json = await llm.embed_text(segment.text)
    db.add(segment)


async def semantic_search_segments(
    db: Session,
    workspace_id: str,
    query: str,
    meeting_id: Optional[str] = None,
    top_k: int = 6,
) -> List[CopilotCitation]:
    llm = get_llm_provider()
    query_vec = await llm.embed_text(query)

    q = (
        db.query(TranscriptSegment, Meeting.title)
        .join(Meeting, Meeting.id == TranscriptSegment.meeting_id)
        .filter(Meeting.workspace_id == workspace_id)
    )
    if meeting_id:
        q = q.filter(TranscriptSegment.meeting_id == meeting_id)

    rows = q.all()
    if not rows:
        return []

    query_terms = {t for t in query.lower().split() if len(t) > 2}
    scored = []
    for seg, meeting_title in rows:
        vec = seg.embedding_json
        if not vec:
            vec = await llm.embed_text(seg.text)
            seg.embedding_json = vec
            db.add(seg)
        sim = cosine_similarity(query_vec, vec)
        # Boost slightly for exact keyword overlap so short queries match reliably
        seg_low = seg.text.lower()
        overlap = sum(1 for t in query_terms if t in seg_low)
        combined = sim + min(0.35, overlap * 0.12)
        if combined > 0.12:
            scored.append(
                (
                    combined,
                    CopilotCitation(
                        segment_id=seg.id,
                        meeting_id=seg.meeting_id,
                        meeting_title=meeting_title,
                        speaker_name=seg.speaker_name,
                        timestamp_seconds=seg.start_time_seconds,
                        excerpt=seg.text,
                        similarity=round(min(1.0, combined), 3),
                    ),
                )
            )

    db.commit()
    scored.sort(key=lambda item: item[0], reverse=True)
    return [item[1] for item in scored[:top_k]]
