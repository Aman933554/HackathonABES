import asyncio
import hashlib
import json
import logging
import math
import re
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional

import httpx

logger = logging.getLogger(__name__)

from app.core.config import settings
from app.schemas.schemas import (
    CopilotCitation,
    MeetingSummaryPayload,
    SummaryActionItem,
    SummaryCommitmentItem,
    SummaryDecisionItem,
    SummaryQuestionItem,
    SummaryRiskItem,
)

AMBIGUITY_MARKERS = (
    "maybe",
    "might",
    "not sure",
    "tentative",
    "tentatively",
    "possibly",
    "could consider",
    "let's see",
    "let us see",
    "i guess",
    "probably",
    "if possible",
    "we'll think",
    "we will think",
)


def is_ambiguous_statement(text: str) -> bool:
    low = (text or "").lower()
    return any(marker in low for marker in AMBIGUITY_MARKERS)


def _match_source_segment(excerpt: str, ts: float, segments: List[Dict[str, Any]]) -> Optional[Dict[str, Any]]:
    if not segments:
        return None
    ex_low = (excerpt or "").lower().strip()
    if ex_low:
        for s in segments:
            if ex_low in s["text"].lower() or s["text"].lower() in ex_low:
                return s
    return min(segments, key=lambda s: abs(float(s.get("start_time_seconds", 0.0)) - ts))


def _ground_summary_payload(
    payload: MeetingSummaryPayload,
    segments: List[Dict[str, Any]],
) -> MeetingSummaryPayload:
    """Enforce evidence grounding and ambiguity safeguards across all AI providers."""
    for d in payload.important_decisions:
        seg = _match_source_segment(d.evidence_excerpt or d.description, d.timestamp_seconds, segments)
        if seg:
            d.transcript_segment_id = seg.get("id")
            d.speaker_id = seg.get("speaker_label")
            if not d.evidence_excerpt:
                d.evidence_excerpt = seg["text"]
            if d.timestamp_seconds == 0.0:
                d.timestamp_seconds = float(seg.get("start_time_seconds", 0.0))
        if is_ambiguous_statement(d.evidence_excerpt or d.description):
            d.is_ambiguous = True
            d.confidence = min(d.confidence, 0.55)
            # Never create an approved decision from an ambiguous statement
            if d.status == "Approved":
                d.status = "Proposed"

    for c in payload.commitments:
        seg = _match_source_segment(c.evidence_excerpt or c.task_description, c.timestamp_seconds, segments)
        if seg:
            c.transcript_segment_id = seg.get("id")
            c.speaker_id = seg.get("speaker_label")
            if not c.evidence_excerpt:
                c.evidence_excerpt = seg["text"]

    for a in payload.action_items:
        seg = _match_source_segment(a.evidence_excerpt or a.title, a.timestamp_seconds, segments)
        if seg:
            a.transcript_segment_id = seg.get("id")
            a.speaker_id = seg.get("speaker_label")
            if not a.evidence_excerpt:
                a.evidence_excerpt = seg["text"]
            a.timestamp_seconds = float(seg.get("start_time_seconds", 0.0))

    for q in payload.unresolved_questions:
        seg = _match_source_segment(q.evidence_excerpt or q.question, q.timestamp_seconds, segments)
        if seg:
            q.transcript_segment_id = seg.get("id")
            q.speaker_id = seg.get("speaker_label")
            if not q.evidence_excerpt:
                q.evidence_excerpt = seg["text"]

    for r in payload.risks_and_blockers:
        seg = _match_source_segment(r.evidence_excerpt or r.explanation, r.timestamp_seconds, segments)
        if seg:
            r.transcript_segment_id = seg.get("id")
            r.speaker_id = seg.get("speaker_label")
            if not r.evidence_excerpt:
                r.evidence_excerpt = seg["text"]

    return payload


class BaseLLMProvider(ABC):
    name: str = "base"
    is_demo: bool = False

    @abstractmethod
    async def generate_meeting_summary(
        self,
        meeting_title: str,
        segments: List[Dict[str, Any]],
        summary_language: str = "en",
        template_type: str = "Team Meeting",
    ) -> MeetingSummaryPayload:
        """Generate structured 10-section meeting summary."""

    @abstractmethod
    async def answer_copilot(
        self,
        question: str,
        retrieved_segments: List[CopilotCitation],
        decisions: List[Dict[str, Any]],
        commitments: List[Dict[str, Any]],
        unresolved_questions: List[Dict[str, Any]],
        risks: Optional[List[Dict[str, Any]]] = None,
        focus: str = "all",
    ) -> str:
        """Answer user question grounded strictly in retrieved context."""

    @abstractmethod
    async def generate_followup(
        self,
        followup_type: str,
        tone: str,
        meeting_title: str,
        template_type: str,
        decisions: List[Dict[str, Any]],
        commitments: List[Dict[str, Any]],
        risks: List[Dict[str, Any]],
        segments: List[Dict[str, Any]],
    ) -> str:
        """Generate evidence-backed follow-up communications."""

    @abstractmethod
    async def embed_text(self, text: str) -> List[float]:
        """Return normalized vector embedding."""


def _deterministic_embedding(text: str, dims: int = 256) -> List[float]:
    vec = [0.0] * dims
    tokens = re.findall(r"[a-z0-9₹$]+", text.lower())
    if not tokens:
        return vec
    for tok in tokens:
        h = hashlib.sha256(tok.encode("utf-8")).digest()
        idx = int.from_bytes(h[:4], "little") % dims
        sign = 1.0 if (h[4] % 2 == 0) else -1.0
        vec[idx] += sign
    for i in range(len(tokens) - 1):
        bg = f"{tokens[i]}_{tokens[i+1]}"
        h = hashlib.sha256(bg.encode("utf-8")).digest()
        idx = int.from_bytes(h[:4], "little") % dims
        vec[idx] += 0.75
    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def _format_ts(seconds: float) -> str:
    mins = int(seconds // 60)
    secs = int(seconds % 60)
    return f"{mins:02d}:{secs:02d}"


class OpenAICompatibleProvider(BaseLLMProvider):
    name = "openai"
    is_demo = False

    def _headers(self) -> Dict[str, str]:
        return {
            "Authorization": f"Bearer {settings.OPENAI_API_KEY}",
            "Content-Type": "application/json",
        }

    async def _chat(self, messages: List[Dict[str, str]], json_mode: bool = False) -> str:
        payload: Dict[str, Any] = {
            "model": settings.OPENAI_MODEL,
            "messages": messages,
            "temperature": 0.1,
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        url = f"{settings.OPENAI_BASE_URL.rstrip('/')}/chat/completions"
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
            resp.raise_for_status()
            data = resp.json()
        return data["choices"][0]["message"]["content"]

    async def generate_meeting_summary(
        self,
        meeting_title: str,
        segments: List[Dict[str, Any]],
        summary_language: str = "en",
        template_type: str = "Team Meeting",
    ) -> MeetingSummaryPayload:
        transcript_text = "\n".join(
            f"[{_format_ts(s['start_time_seconds'])}] ({s.get('speaker_label', 'Speaker 1')}) {s['speaker_name']}: {s['text']}"
            for s in segments
        )
        system_prompt = (
            "You are VINXA AI, an evidence-grounded meeting intelligence engine. "
            f"Meeting template: {template_type}. Write prose fields in language code '{summary_language}'. "
            "Analyze ONLY the provided transcript. Never invent facts. "
            "Return valid JSON matching keys: executive_summary, meeting_overview, "
            "key_discussion_points (list of strings), important_decisions (list of {title, description, topic_key, decision_value, speaker, status, evidence_excerpt, timestamp_seconds, confidence, is_ambiguous}), "
            "action_items (list of {title, assigned_to, deadline, priority, evidence_excerpt, timestamp_seconds, confidence}), "
            "assigned_responsibilities (list of {person, responsibility}), "
            "deadlines (list of {item, deadline, owner}), "
            "unresolved_questions (list of {question, asked_by, assigned_to, timestamp_seconds, evidence_excerpt, confidence}), "
            "risks_and_blockers (list of {title, category, risk_level, explanation, evidence_excerpt, timestamp_seconds, suggested_mitigation, confidence}), "
            "recommended_next_steps (list of strings), "
            "commitments (list of {task_description, owner_name, deadline_label, evidence_excerpt, timestamp_seconds, confidence}). "
            "Important: Only mark a decision 'Approved' if unambiguously approved; if uncertain/ambiguous set is_ambiguous=true and status='Proposed'."
        )
        raw = await self._chat(
            [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": f"Meeting: {meeting_title}\nTemplate: {template_type}\n\nTranscript:\n{transcript_text}"},
            ],
            json_mode=True,
        )
        parsed = json.loads(raw)
        parsed["summary_language"] = summary_language
        parsed["provider_used"] = self.name
        parsed["is_demo_ai"] = False
        payload = MeetingSummaryPayload.model_validate(parsed)
        return _ground_summary_payload(payload, segments)

    async def answer_copilot(
        self,
        question: str,
        retrieved_segments: List[CopilotCitation],
        decisions: List[Dict[str, Any]],
        commitments: List[Dict[str, Any]],
        unresolved_questions: List[Dict[str, Any]],
        risks: Optional[List[Dict[str, Any]]] = None,
        focus: str = "all",
    ) -> str:
        if not retrieved_segments and not decisions and not commitments and not (risks or []):
            return "No supporting evidence exists in your recorded meetings for this question."

        context_lines = [
            f"- [{c.meeting_title} @ {_format_ts(c.timestamp_seconds)}] {c.speaker_name}: {c.excerpt}"
            for c in retrieved_segments
        ]
        decision_lines = [
            f"- Decision ({d['status']}): {d['title']} = {d['decision_value']} (Meeting: {d['meeting_title']} @ {_format_ts(d['timestamp_seconds'])})"
            for d in decisions[:10]
        ]
        commitment_lines = [
            f"- Commitment ({c['status']}): {c['owner_name']} -> {c['task_description']} by {c['deadline_label']}"
            for c in commitments[:10]
        ]
        risk_lines = [
            f"- Risk ({r['risk_level']}, {r['status']}): {r['title']} — {r['explanation']}"
            for r in (risks or [])[:8]
        ]
        prompt = (
            f"Focus: {focus}\nQuestion: {question}\n\n"
            f"Transcript Evidence:\n{chr(10).join(context_lines) or 'None'}\n\n"
            f"Decisions:\n{chr(10).join(decision_lines) or 'None'}\n\n"
            f"Commitments:\n{chr(10).join(commitment_lines) or 'None'}\n\n"
            f"Risks:\n{chr(10).join(risk_lines) or 'None'}"
        )
        return await self._chat(
            [
                {
                    "role": "system",
                    "content": (
                        "You are VINXA AI Copilot. Answer ONLY using the provided evidence. "
                        "Always cite meeting titles and timestamps like [Meeting Title @ MM:SS]. "
                        "If evidence is insufficient, say clearly that no supporting evidence exists."
                    ),
                },
                {"role": "user", "content": prompt},
            ]
        )

    async def generate_followup(
        self,
        followup_type: str,
        tone: str,
        meeting_title: str,
        template_type: str,
        decisions: List[Dict[str, Any]],
        commitments: List[Dict[str, Any]],
        risks: List[Dict[str, Any]],
        segments: List[Dict[str, Any]],
    ) -> str:
        prompt = (
            f"Generate a {tone} {followup_type} for meeting '{meeting_title}' ({template_type}).\n"
            f"Decisions: {json.dumps(decisions[:8])}\n"
            f"Commitments: {json.dumps(commitments[:8])}\n"
            f"Risks: {json.dumps(risks[:6])}\n"
            f"Transcript highlights: {json.dumps([s['text'] for s in segments[:8]])}\n"
            "Strictly use only the provided facts. Include timestamps/owners where relevant."
        )
        return await self._chat([{"role": "user", "content": prompt}])

    async def embed_text(self, text: str) -> List[float]:
        try:
            url = f"{settings.OPENAI_BASE_URL.rstrip('/')}/embeddings"
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(
                    url,
                    headers=self._headers(),
                    json={"model": settings.OPENAI_EMBEDDING_MODEL, "input": text[:4000]},
                )
                resp.raise_for_status()
                return resp.json()["data"][0]["embedding"]
        except Exception:
            return _deterministic_embedding(text)


class AzureOpenAIProvider(OpenAICompatibleProvider):
    name = "azure_openai"
    is_demo = False

    def _headers(self) -> Dict[str, str]:
        return {
            "api-key": settings.AZURE_OPENAI_API_KEY,
            "Content-Type": "application/json",
        }

    async def _chat(self, messages: List[Dict[str, str]], json_mode: bool = False) -> str:
        endpoint = settings.AZURE_OPENAI_ENDPOINT.rstrip("/")
        url = (
            f"{endpoint}/openai/deployments/{settings.AZURE_OPENAI_DEPLOYMENT}"
            f"/chat/completions?api-version={settings.AZURE_OPENAI_API_VERSION}"
        )
        payload: Dict[str, Any] = {"messages": messages, "temperature": 0.1}
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(url, headers=self._headers(), json=payload)
            resp.raise_for_status()
            return resp.json()["choices"][0]["message"]["content"]

    async def embed_text(self, text: str) -> List[float]:
        return _deterministic_embedding(text)


class GeminiLLMProvider(OpenAICompatibleProvider):
    """Google Gemini API provider using the REST generateContent & embedContent endpoints."""

    name = "gemini"
    is_demo = False

    async def _chat(self, messages: List[Dict[str, str]], json_mode: bool = False) -> str:
        system_parts = [m["content"] for m in messages if m.get("role") == "system"]
        user_parts = [m["content"] for m in messages if m.get("role") != "system"]
        payload: Dict[str, Any] = {
            "contents": [{"role": "user", "parts": [{"text": "\n\n".join(user_parts)}]}],
            "generationConfig": {"temperature": 0.1},
        }
        if system_parts:
            payload["systemInstruction"] = {"parts": [{"text": "\n\n".join(system_parts)}]}
        if json_mode:
            payload["generationConfig"]["responseMimeType"] = "application/json"

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{settings.GEMINI_MODEL}:generateContent?key={settings.GEMINI_API_KEY}"
        )
        last_exc: Optional[Exception] = None
        data: Dict[str, Any] = {}
        async with httpx.AsyncClient(timeout=45.0) as client:
            for attempt in range(3):
                try:
                    resp = await client.post(url, json=payload)
                    if resp.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                        logger.warning(
                            "Gemini API returned %s on attempt %d; retrying...",
                            resp.status_code,
                            attempt + 1,
                        )
                        await asyncio.sleep(1.5 * (attempt + 1))
                        continue
                    resp.raise_for_status()
                    data = resp.json()
                    break
                except (httpx.RequestError, httpx.HTTPStatusError) as exc:
                    last_exc = exc
                    status = getattr(getattr(exc, "response", None), "status_code", None)
                    if attempt < 2 and (isinstance(exc, httpx.RequestError) or status in (429, 500, 502, 503, 504)):
                        await asyncio.sleep(1.5 * (attempt + 1))
                        continue
                    raise
            else:
                if last_exc:
                    raise last_exc

        candidates = data.get("candidates") or []
        if not candidates:
            raise ValueError("Gemini API returned no candidates.")
        parts = candidates[0].get("content", {}).get("parts") or []
        return "".join(p.get("text", "") for p in parts)

    async def embed_text(self, text: str) -> List[float]:
        try:
            url = (
                f"https://generativelanguage.googleapis.com/v1beta/models/"
                f"{settings.GEMINI_EMBEDDING_MODEL}:embedContent?key={settings.GEMINI_API_KEY}"
            )
            payload = {
                "model": f"models/{settings.GEMINI_EMBEDDING_MODEL}",
                "content": {"parts": [{"text": text[:4000]}]},
            }
            async with httpx.AsyncClient(timeout=15.0) as client:
                resp = await client.post(url, json=payload)
                resp.raise_for_status()
                return resp.json()["embedding"]["values"]
        except Exception:
            return _deterministic_embedding(text)


class DeterministicDemoAIProvider(BaseLLMProvider):
    """
    Grounded rule-based & retrieval-backed Demo AI engine.
    Operates strictly on stored transcript segments with segment ID, speaker ID, confidence & ambiguity checks.
    """

    name = "demo-local-intelligence"
    is_demo = True

    async def embed_text(self, text: str) -> List[float]:
        return _deterministic_embedding(text)

    async def generate_meeting_summary(
        self,
        meeting_title: str,
        segments: List[Dict[str, Any]],
        summary_language: str = "en",
        template_type: str = "Team Meeting",
    ) -> MeetingSummaryPayload:
        if not segments:
            return MeetingSummaryPayload(
                executive_summary=f"[{template_type}] No transcript segments were recorded for '{meeting_title}'.",
                meeting_overview=f"Template: {template_type}. Currently empty transcript.",
                key_discussion_points=["No spoken segments captured yet."],
                important_decisions=[],
                action_items=[],
                assigned_responsibilities=[],
                deadlines=[],
                unresolved_questions=[],
                risks_and_blockers=[],
                recommended_next_steps=["Record or add transcript segments, then re-run AI summary."],
                commitments=[],
                summary_language=summary_language,
                provider_used=self.name,
                is_demo_ai=True,
            )

        speakers = sorted({s.get("speaker_name", "Speaker 1") for s in segments})
        decisions: List[SummaryDecisionItem] = []
        commitments: List[SummaryCommitmentItem] = []
        action_items: List[SummaryActionItem] = []
        questions: List[SummaryQuestionItem] = []
        risks: List[SummaryRiskItem] = []
        deadlines: List[Dict[str, str]] = []
        responsibilities: List[Dict[str, str]] = []
        key_points: List[str] = []

        for seg in segments:
            seg_id = seg.get("id")
            text = seg["text"].strip()
            low = text.lower()
            speaker = seg.get("speaker_name", "Speaker 1")
            speaker_id = seg.get("speaker_label", "Speaker 1")
            ts = float(seg.get("start_time_seconds", 0.0))
            ambiguous = is_ambiguous_statement(text)

            if len(key_points) < 6:
                key_points.append(f"{speaker} ({_format_ts(ts)}): {text}")

            if any(k in low for k in ("approve", "approved", "decide", "decided", "propose", "proposal", "change", "budget", "deadline")):
                is_approved = (
                    not ambiguous
                    and any(k in low for k in ("approve", "approved", "agreed", "finalized"))
                    and "propose" not in low
                )
                status = "Approved" if is_approved else "Proposed"
                conf = 0.55 if ambiguous else (0.94 if is_approved else 0.88)

                money_match = re.search(r"(₹[\d,]+|\$[\d,]+)", text)
                date_match = re.search(
                    r"(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}",
                    text,
                    re.IGNORECASE,
                )
                if money_match:
                    decisions.append(
                        SummaryDecisionItem(
                            title="Project Budget Allocation",
                            description=text,
                            topic_key="budget",
                            decision_value=money_match.group(1),
                            speaker=speaker,
                            speaker_id=speaker_id,
                            transcript_segment_id=seg_id,
                            status=status,
                            evidence_excerpt=text,
                            timestamp_seconds=ts,
                            confidence=conf,
                            is_ambiguous=ambiguous,
                        )
                    )
                if date_match:
                    decisions.append(
                        SummaryDecisionItem(
                            title="Project Delivery Deadline",
                            description=text,
                            topic_key="project_deadline",
                            decision_value=date_match.group(0),
                            speaker=speaker,
                            speaker_id=speaker_id,
                            transcript_segment_id=seg_id,
                            status=status,
                            evidence_excerpt=text,
                            timestamp_seconds=ts,
                            confidence=conf,
                            is_ambiguous=ambiguous,
                        )
                    )
                if not money_match and not date_match and ("approve" in low or "decide" in low or "propose" in low):
                    decisions.append(
                        SummaryDecisionItem(
                            title=f"Decision raised by {speaker}",
                            description=text,
                            topic_key="general",
                            decision_value=text[:80],
                            speaker=speaker,
                            speaker_id=speaker_id,
                            transcript_segment_id=seg_id,
                            status=status,
                            evidence_excerpt=text,
                            timestamp_seconds=ts,
                            confidence=conf,
                            is_ambiguous=ambiguous,
                        )
                    )

            if any(k in low for k in ("i will", "i'll", "will complete", "will write", "will deliver", "complete the")):
                dl_match = re.search(r"by\s+([A-Za-z0-9\s,]+?)(?:\.|$)", text, re.IGNORECASE)
                deadline_str = dl_match.group(1).strip() if dl_match else "TBD"
                owner = speaker.split("(")[0].strip()
                if "rahul" in low:
                    owner = "Rahul"
                conf = 0.65 if ambiguous else 0.92
                commitments.append(
                    SummaryCommitmentItem(
                        task_description=text,
                        owner_name=owner,
                        deadline_label=deadline_str,
                        evidence_excerpt=text,
                        timestamp_seconds=ts,
                        transcript_segment_id=seg_id,
                        speaker_id=speaker_id,
                        confidence=conf,
                    )
                )
                action_items.append(
                    SummaryActionItem(
                        title=text[:110],
                        assigned_to=owner,
                        deadline=deadline_str,
                        priority="High" if deadline_str != "TBD" else "Medium",
                        transcript_segment_id=seg_id,
                        speaker_id=speaker_id,
                        timestamp_seconds=ts,
                        evidence_excerpt=text,
                        confidence=conf,
                    )
                )
                responsibilities.append({"person": owner, "responsibility": text})
                if deadline_str != "TBD":
                    deadlines.append({"item": text[:80], "deadline": deadline_str, "owner": owner})

            if "?" in text or any(k in low for k in ("open question", "when will", "who will", "unclear")):
                questions.append(
                    SummaryQuestionItem(
                        question=text,
                        asked_by=speaker,
                        assigned_to=None,
                        timestamp_seconds=ts,
                        transcript_segment_id=seg_id,
                        speaker_id=speaker_id,
                        evidence_excerpt=text,
                        confidence=0.91,
                    )
                )

            if any(k in low for k in ("risk", "delay", "delayed", "slip", "slips", "blocker", "blocked", "concern")):
                risks.append(
                    SummaryRiskItem(
                        title="Potential Delivery / Dependency Risk",
                        category="Schedule & Dependencies",
                        risk_level="High" if "block" in low or "delay" in low else "Medium",
                        explanation=f"AI-Predicted risk based on statement by {speaker}: {text}",
                        evidence_excerpt=text,
                        timestamp_seconds=ts,
                        suggested_mitigation="Assign a clear owner and confirm dependency milestone before next sync.",
                        transcript_segment_id=seg_id,
                        speaker_id=speaker_id,
                        confidence=0.86,
                    )
                )

        if questions and not risks:
            q0 = questions[0]
            risks.append(
                SummaryRiskItem(
                    title="Unanswered Dependency Question",
                    category="Unresolved Blocker",
                    risk_level="Medium",
                    explanation=f"AI-Predicted risk: Question '{q0.question}' remains unresolved.",
                    evidence_excerpt=q0.question,
                    timestamp_seconds=q0.timestamp_seconds,
                    suggested_mitigation="Follow up with owner and record answer in Silent Intelligence.",
                    transcript_segment_id=q0.transcript_segment_id,
                    speaker_id=q0.speaker_id,
                    confidence=0.78,
                )
            )

        lang_prefix = ""
        if summary_language == "hi":
            lang_prefix = "[सारांश - हिंदी मोड] "
        elif summary_language == "hinglish":
            lang_prefix = "[Hinglish Summary] "

        exec_summary = (
            f"{lang_prefix}[{template_type}] Meeting '{meeting_title}' involved {', '.join(speakers)} across "
            f"{len(segments)} transcript segments. Extracted {len(decisions)} decision(s), "
            f"{len(commitments)} commitment(s), {len(questions)} unresolved question(s), "
            f"and {len(risks)} AI-predicted risk(s)."
        )

        next_steps = [
            "Inspect evidence excerpts and explicitly approve 'Proposed' decisions in Decision DNA.",
            "Verify detected commitments and deadlines in PromiseGuard AI.",
        ]
        if questions:
            next_steps.append("Assign owners to unresolved questions in Silent Intelligence.")

        return MeetingSummaryPayload(
            executive_summary=exec_summary,
            meeting_overview=f"Template: {template_type}. Participants: {', '.join(speakers)}. Segments: {len(segments)}.",
            key_discussion_points=key_points,
            important_decisions=decisions,
            action_items=action_items,
            assigned_responsibilities=responsibilities,
            deadlines=deadlines,
            unresolved_questions=questions,
            risks_and_blockers=risks,
            recommended_next_steps=next_steps,
            commitments=commitments,
            summary_language=summary_language,
            provider_used=self.name,
            is_demo_ai=True,
        )

    async def answer_copilot(
        self,
        question: str,
        retrieved_segments: List[CopilotCitation],
        decisions: List[Dict[str, Any]],
        commitments: List[Dict[str, Any]],
        unresolved_questions: List[Dict[str, Any]],
        risks: Optional[List[Dict[str, Any]]] = None,
        focus: str = "all",
    ) -> str:
        q = question.lower()
        risks = risks or []

        if not retrieved_segments and not decisions and not commitments and not unresolved_questions and not risks:
            return (
                "No supporting evidence exists in your recorded meetings for this query. "
                "Try recording a meeting or loading the Hackathon Demo Workspace first."
            )

        parts: List[str] = []

        if focus in ("all", "decisions", "comparison") or any(
            w in q for w in ("decision", "decide", "deadline", "budget", "pricing", "price", "change", "changed", "conflict", "compare")
        ):
            relevant_decisions = [
                d for d in decisions
                if any(tok in (d["title"] + " " + d["description"] + " " + d["decision_value"]).lower()
                       for tok in re.findall(r"[a-z0-9]+", q) if len(tok) > 2)
            ] or decisions[:6]
            if relevant_decisions:
                parts.append("**Decisions found in meeting memory:**")
                for d in relevant_decisions:
                    parts.append(
                        f"- **{d['title']}** (`{d['status']}`): {d['decision_value']} — "
                        f"*{d['description']}* [{d['meeting_title']} @ {_format_ts(d['timestamp_seconds'])}]"
                    )

        if focus in ("all", "commitments", "comparison") or any(
            w in q for w in ("who", "responsible", "commit", "commitment", "overdue", "frontend", "rahul", "task", "owner")
        ):
            relevant_comms = [
                c for c in commitments
                if ("overdue" in q and c["status"] == "Overdue")
                or any(tok in (c["task_description"] + " " + c["owner_name"]).lower()
                       for tok in re.findall(r"[a-z0-9]+", q) if len(tok) > 2)
            ] or commitments[:6]
            if relevant_comms:
                parts.append("**Tracked Commitments (PromiseGuard AI):**")
                for c in relevant_comms:
                    parts.append(
                        f"- **{c['owner_name']}** ({c['status']}): {c['task_description']} "
                        f"(Due: {c['deadline_label']}) [{c['meeting_title']} @ {_format_ts(c['timestamp_seconds'])}]"
                    )

        if focus in ("all", "risks", "comparison") or any(w in q for w in ("risk", "blocker", "delay", "slip")):
            if risks:
                parts.append("**Identified Risks & Blockers:**")
                for r in risks[:5]:
                    parts.append(
                        f"- **[{r['risk_level']}] {r['title']}** ({r['status']}): {r['explanation']} "
                        f"[{r['meeting_title']} @ {_format_ts(r['timestamp_seconds'])}]"
                    )

        if focus == "all" or any(w in q for w in ("question", "unresolved", "open", "when will")):
            if unresolved_questions:
                parts.append("**Unresolved Questions (Silent Intelligence):**")
                for uq in unresolved_questions[:5]:
                    parts.append(
                        f"- \"{uq['question']}\" (Asked by {uq['asked_by']}, Status: `{uq['status']}`) "
                        f"[{uq['meeting_title']} @ {_format_ts(uq['timestamp_seconds'])}]"
                    )

        if retrieved_segments:
            parts.append("**Supporting Transcript Excerpts:**")
            for c in retrieved_segments[:4]:
                parts.append(
                    f"- [{c.meeting_title} @ {_format_ts(c.timestamp_seconds)}] **{c.speaker_name}**: \"{c.excerpt}\""
                )

        if not parts:
            return "No supporting evidence exists in your recorded meetings for that specific question."

        return "\n".join(parts)

    async def generate_followup(
        self,
        followup_type: str,
        tone: str,
        meeting_title: str,
        template_type: str,
        decisions: List[Dict[str, Any]],
        commitments: List[Dict[str, Any]],
        risks: List[Dict[str, Any]],
        segments: List[Dict[str, Any]],
    ) -> str:
        dec_lines = "\n".join(
            f"- {d['title']}: {d['decision_value']} [{d['status']}] (@ {_format_ts(d['timestamp_seconds'])})"
            for d in decisions
        ) or "- No formal decisions recorded."
        comm_lines = "\n".join(
            f"- {c['owner_name']}: {c['task_description']} (Due: {c['deadline_label']}, Status: {c['status']})"
            for c in commitments
        ) or "- No commitments extracted."
        risk_lines = "\n".join(
            f"- [{r['risk_level']}] {r['title']}: {r['suggested_mitigation']}"
            for r in risks
        ) or "- No critical risks flagged."

        if followup_type == "email":
            return (
                f"Subject: Follow-Up & Action Items — {meeting_title}\n\n"
                f"Hi Team,\n\n"
                f"Thank you for joining {meeting_title} ({template_type}). Here is our evidence-backed summary:\n\n"
                f"Decisions:\n{dec_lines}\n\n"
                f"Action Commitments:\n{comm_lines}\n\n"
                f"Watchlist / Risks:\n{risk_lines}\n\n"
                f"Please verify your commitments in VINXA PromiseGuard AI.\nBest regards,\nVINXA AI Assistant"
            )
        if followup_type == "minutes":
            seg_lines = "\n".join(
                f"[{_format_ts(s['start_time_seconds'])}] {s['speaker_name']}: {s['text']}"
                for s in segments[:12]
            )
            return (
                f"# Formal Meeting Minutes: {meeting_title}\n"
                f"**Template:** {template_type} | **Tone:** {tone}\n\n"
                f"## Decisions\n{dec_lines}\n\n"
                f"## Commitments\n{comm_lines}\n\n"
                f"## Risks\n{risk_lines}\n\n"
                f"## Key Transcript Log\n{seg_lines}"
            )
        if followup_type == "client_summary":
            return (
                f"Client Executive Brief — {meeting_title}\n\n"
                f"Confirmed Outcomes:\n{dec_lines}\n\n"
                f"Next Milestones:\n{comm_lines}\n\n"
                f"Mitigation Focus:\n{risk_lines}"
            )
        if followup_type == "project_update":
            return (
                f"Project Status Update ({meeting_title})\n"
                f"• Decisions Logged: {len(decisions)}\n"
                f"• Active Commitments: {len(commitments)}\n"
                f"• Flagged Risks: {len(risks)}\n\n"
                f"Details:\n{dec_lines}\n{comm_lines}"
            )
        # team_notification
        return (
            f"*{meeting_title} Recap ({template_type})*\n"
            f"Decisions:\n{dec_lines}\n"
            f"Owners & Deadlines:\n{comm_lines}"
        )


def get_llm_provider() -> BaseLLMProvider:
    active = settings.active_llm_provider
    if active == "gemini":
        return GeminiLLMProvider()
    if active == "openai":
        return OpenAICompatibleProvider()
    if active == "azure_openai":
        return AzureOpenAIProvider()
    return DeterministicDemoAIProvider()
