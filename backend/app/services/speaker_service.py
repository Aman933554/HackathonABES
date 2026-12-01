import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.db.models import Meeting, MeetingParticipant, SpeakerEmbedding, SpeakerProfile, TranscriptSegment

SPEAKER_COLORS = [
    "#3B82F6",  # Blue
    "#8B5CF6",  # Violet
    "#10B981",  # Emerald
    "#F59E0B",  # Amber
    "#EC4899",  # Pink
    "#06B6D4",  # Cyan
]

SPEAKER_MATCH_THRESHOLD = 0.89
SPEAKER_UNCERTAIN_THRESHOLD = 0.78


def _cosine_similarity(a: List[float], b: List[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return max(0.0, min(1.0, dot / (na * nb)))


def _normalize(vec: List[float]) -> List[float]:
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def get_or_create_speaker_profile(
    db: Session,
    meeting: Meeting,
    speaker_label: str,
    display_name: Optional[str] = None,
    confidence: float = 0.9,
) -> SpeakerProfile:
    prof = (
        db.query(SpeakerProfile)
        .filter(
            SpeakerProfile.meeting_id == meeting.id,
            SpeakerProfile.speaker_label == speaker_label,
        )
        .first()
    )
    if prof:
        return prof

    existing_count = db.query(SpeakerProfile).filter(SpeakerProfile.meeting_id == meeting.id).count()
    color = SPEAKER_COLORS[existing_count % len(SPEAKER_COLORS)]
    prof = SpeakerProfile(
        workspace_id=meeting.workspace_id,
        meeting_id=meeting.id,
        speaker_label=speaker_label,
        display_name=display_name or speaker_label,
        color=color,
        confidence=confidence,
        is_confirmed=False,
        last_active_at=datetime.now(timezone.utc),
    )
    db.add(prof)
    db.flush()
    return prof


def identify_speaker_by_embedding(
    db: Session,
    meeting: Meeting,
    embedding: List[float],
    sample_seconds: float = 2.0,
    consent_granted: bool = True,
    match_threshold: float = SPEAKER_MATCH_THRESHOLD,
    uncertain_threshold: float = SPEAKER_UNCERTAIN_THRESHOLD,
) -> Dict[str, Any]:
    """
    Compare a live voice embedding against stored speaker embeddings for the meeting.
    Never assumes microphone channel == identity and never claims voice match == verified real identity.
    """
    norm_vec = _normalize(embedding)
    profiles = (
        db.query(SpeakerProfile)
        .filter(SpeakerProfile.meeting_id == meeting.id)
        .order_by(SpeakerProfile.created_at)
        .all()
    )

    best_profile: Optional[SpeakerProfile] = None
    best_sim: float = 0.0

    for prof in profiles:
        embs = (
            db.query(SpeakerEmbedding)
            .filter(SpeakerEmbedding.speaker_profile_id == prof.id)
            .all()
        )
        valid_vecs = [e.embedding_json for e in embs if e.embedding_json and len(e.embedding_json) == len(norm_vec)]
        if not valid_vecs:
            continue
        centroid = _normalize([sum(v[i] for v in valid_vecs) / len(valid_vecs) for i in range(len(norm_vec))])
        sim = _cosine_similarity(norm_vec, centroid)
        if sim > best_sim:
            best_sim = sim
            best_profile = prof

    # Case 1: High-confidence match to an existing speaker profile
    if best_profile and best_sim >= match_threshold:
        best_profile.confidence = round(best_sim, 3)
        best_profile.last_active_at = datetime.now(timezone.utc)
        if not best_profile.is_confirmed:
            best_profile.identification_status = "voice_matched"
        if consent_granted:
            db.add(
                SpeakerEmbedding(
                    speaker_profile_id=best_profile.id,
                    meeting_id=meeting.id,
                    embedding_json=norm_vec,
                    sample_seconds=sample_seconds,
                    consent_granted=True,
                )
            )
        db.commit()
        return {
            "status": "matched",
            "speaker_profile": best_profile,
            "confidence": round(best_sim, 3),
            "needs_confirmation": not best_profile.is_confirmed,
            "message": f"Matched {best_profile.display_name} ({int(best_sim * 100)}% voice similarity, unverified).",
        }

    # Case 2: Uncertain match (between uncertain_threshold and match_threshold) -> Ask confirmation
    if best_profile and best_sim >= uncertain_threshold:
        best_profile.confidence = round(best_sim, 3)
        best_profile.last_active_at = datetime.now(timezone.utc)
        db.commit()
        return {
            "status": "uncertain",
            "speaker_profile": best_profile,
            "confidence": round(best_sim, 3),
            "needs_confirmation": True,
            "message": f"Uncertain speaker match ({int(best_sim * 100)}%). Is {best_profile.display_name} speaking?",
        }

    # Case 3: New speaker detected -> create new Speaker N profile & ask who is speaking
    next_num = len(profiles) + 1
    new_label = f"Speaker {next_num}"
    while any(p.speaker_label == new_label for p in profiles):
        next_num += 1
        new_label = f"Speaker {next_num}"

    new_prof = get_or_create_speaker_profile(
        db,
        meeting,
        speaker_label=new_label,
        display_name=new_label,
        confidence=round(1.0 - best_sim if best_sim > 0 else 0.92, 3),
    )
    if consent_granted:
        db.add(
            SpeakerEmbedding(
                speaker_profile_id=new_prof.id,
                meeting_id=meeting.id,
                embedding_json=norm_vec,
                sample_seconds=sample_seconds,
                consent_granted=True,
            )
        )
    db.commit()
    db.refresh(new_prof)
    return {
        "status": "new_speaker",
        "speaker_profile": new_prof,
        "confidence": new_prof.confidence,
        "needs_confirmation": True,
        "message": f"New Speaker Detected ({new_label}). Who is speaking?",
    }


def record_speaker_activity(
    db: Session,
    meeting: Meeting,
    speaker_label: str,
    display_name: Optional[str] = None,
    duration_seconds: int = 3,
    confidence: float = 0.9,
) -> SpeakerProfile:
    prof = get_or_create_speaker_profile(db, meeting, speaker_label, display_name, confidence)
    prof.utterance_count = (prof.utterance_count or 0) + 1
    prof.speaking_seconds = (prof.speaking_seconds or 0) + max(1, duration_seconds)
    prof.last_active_at = datetime.now(timezone.utc)
    if display_name and not prof.is_confirmed and prof.display_name == prof.speaker_label:
        prof.display_name = display_name
    return prof


def confirm_or_rename_speaker(
    db: Session,
    meeting: Meeting,
    speaker_label: str,
    new_name: str,
    confirm: bool = True,
    merge_into_label: Optional[str] = None,
) -> SpeakerProfile:
    if merge_into_label and merge_into_label != speaker_label:
        target = get_or_create_speaker_profile(db, meeting, merge_into_label, new_name)
        src = (
            db.query(SpeakerProfile)
            .filter(SpeakerProfile.meeting_id == meeting.id, SpeakerProfile.speaker_label == speaker_label)
            .first()
        )
        if src:
            target.speaking_seconds = (target.speaking_seconds or 0) + (src.speaking_seconds or 0)
            target.utterance_count = (target.utterance_count or 0) + (src.utterance_count or 0)
            target.last_active_at = datetime.now(timezone.utc)
            db.query(SpeakerEmbedding).filter(SpeakerEmbedding.speaker_profile_id == src.id).update(
                {"speaker_profile_id": target.id}
            )
            db.query(TranscriptSegment).filter(
                TranscriptSegment.meeting_id == meeting.id,
                TranscriptSegment.speaker_label == speaker_label,
            ).update({"speaker_label": target.speaker_label, "speaker_name": target.display_name})
            db.delete(src)
        if confirm:
            target.is_confirmed = True
            target.identification_status = "confirmed"
        db.commit()
        db.refresh(target)
        return target

    prof = get_or_create_speaker_profile(db, meeting, speaker_label, new_name)
    prof.display_name = new_name.strip()
    prof.is_confirmed = confirm
    if confirm:
        prof.identification_status = "confirmed"

    # Sync MeetingParticipant and existing TranscriptSegments
    part = (
        db.query(MeetingParticipant)
        .filter(MeetingParticipant.meeting_id == meeting.id, MeetingParticipant.speaker_label == speaker_label)
        .first()
    )
    if part:
        part.display_name = prof.display_name
        part.is_verified = confirm

    db.query(TranscriptSegment).filter(
        TranscriptSegment.meeting_id == meeting.id,
        TranscriptSegment.speaker_label == speaker_label,
    ).update({"speaker_name": prof.display_name})

    db.commit()
    db.refresh(prof)
    return prof


def delete_speaker_embeddings(db: Session, meeting: Meeting, speaker_label: str) -> int:
    prof = (
        db.query(SpeakerProfile)
        .filter(SpeakerProfile.meeting_id == meeting.id, SpeakerProfile.speaker_label == speaker_label)
        .first()
    )
    if not prof:
        return 0
    deleted = db.query(SpeakerEmbedding).filter(SpeakerEmbedding.speaker_profile_id == prof.id).delete()
    db.commit()
    return int(deleted)


def resolve_speaker_for_utterance(
    db: Session,
    meeting: Meeting,
    embedding: Optional[List[float]],
    fallback_label: str = "Speaker 1",
    consent_granted: bool = True,
) -> Dict[str, Any]:
    """
    Automatically identify or create a speaker profile for a live utterance using its voice embedding.
    Returns {speaker_label, display_name, confidence, status, needs_confirmation}.
    """
    if not embedding or len(embedding) < 4:
        prof = get_or_create_speaker_profile(db, meeting, fallback_label)
        return {
            "speaker_label": prof.speaker_label,
            "display_name": prof.display_name,
            "confidence": prof.confidence,
            "status": "fallback",
            "needs_confirmation": False,
        }

    res = identify_speaker_by_embedding(
        db=db,
        meeting=meeting,
        embedding=embedding,
        sample_seconds=2.0,
        consent_granted=consent_granted,
    )
    prof: SpeakerProfile = res["speaker_profile"]
    return {
        "speaker_label": prof.speaker_label,
        "display_name": prof.display_name,
        "confidence": res["confidence"],
        "status": res["status"],
        "needs_confirmation": res["needs_confirmation"],
    }
