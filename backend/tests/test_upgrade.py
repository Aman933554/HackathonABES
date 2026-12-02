import asyncio
import json
import socket
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from websockets.sync.client import connect as ws_connect

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.db.database import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.schemas.schemas import (  # noqa: E402
    MeetingSummaryPayload,
    SummaryActionItem,
    SummaryCommitmentItem,
    SummaryDecisionItem,
    SummaryQuestionItem,
    SummaryRiskItem,
)
from app.services.demo_seed import ensure_demo_account  # noqa: E402
from app.services.providers.llm_provider import (  # noqa: E402
    _ground_summary_payload,
    _match_source_segment,
    is_ambiguous_statement,
)


@pytest.fixture(scope="module", autouse=True)
def setup_database():
    init_db()
    db = SessionLocal()
    try:
        ensure_demo_account(db)
    finally:
        db.close()


def _run(coro):
    return asyncio.run(coro)


# ============================================================================
# Unit Tests: Evidence Grounding & Ambiguity Detection
# ============================================================================
def test_is_ambiguous_statement():
    assert is_ambiguous_statement("Maybe we should delay the launch.") is True
    assert is_ambiguous_statement("We might switch to Redis later.") is True
    assert is_ambiguous_statement("I'm not sure about the budget yet.") is True
    assert is_ambiguous_statement("This is tentative for now.") is True
    assert is_ambiguous_statement("We could consider another vendor.") is True
    assert is_ambiguous_statement("Let's see how QA goes.") is True
    assert is_ambiguous_statement("I guess we'll think about it.") is True
    assert is_ambiguous_statement("We decided to use PostgreSQL in production.") is False
    assert is_ambiguous_statement("") is False
    assert is_ambiguous_statement(None) is False  # type: ignore[arg-type]


def test_match_source_segment():
    segments = [
        {"id": "seg-1", "speaker_label": "Speaker 1", "text": "We approve the Q4 budget of 50k.", "start_time_seconds": 10.0},
        {"id": "seg-2", "speaker_label": "Speaker 2", "text": "I will send the contract tomorrow.", "start_time_seconds": 25.0},
    ]
    matched = _match_source_segment("approve the Q4 budget", 0.0, segments)
    assert matched is not None
    assert matched["id"] == "seg-1"

    closest = _match_source_segment("unrelated text", 24.0, segments)
    assert closest is not None
    assert closest["id"] == "seg-2"

    assert _match_source_segment("anything", 0.0, []) is None


def test_ground_summary_payload_prevents_ambiguous_approval():
    segments = [
        {
            "id": "seg-ambig",
            "speaker_label": "Speaker 1",
            "text": "Maybe we will push the release to January, not sure yet.",
            "start_time_seconds": 42.0,
        },
        {
            "id": "seg-commit",
            "speaker_label": "Speaker 2",
            "text": "I will finalize the API docs by Friday.",
            "start_time_seconds": 60.0,
        },
    ]
    payload = MeetingSummaryPayload(
        executive_summary="Test summary",
        meeting_overview="Overview",
        key_discussion_points=["Point 1"],
        important_decisions=[
            SummaryDecisionItem(
                title="Release Date",
                description="Maybe we will push the release to January, not sure yet.",
                topic_key="release_date",
                decision_value="January",
                speaker="Speaker 1",
                status="Approved",  # Must be demoted because statement is ambiguous
                evidence_excerpt="Maybe we will push the release to January, not sure yet.",
                timestamp_seconds=42.0,
                confidence=0.95,
            )
        ],
        action_items=[
            SummaryActionItem(title="Finalize API docs", assigned_to="Speaker 2", timestamp_seconds=60.0)
        ],
        assigned_responsibilities=[],
        deadlines=[],
        unresolved_questions=[
            SummaryQuestionItem(question="What about QA?", timestamp_seconds=42.0)
        ],
        risks_and_blockers=[
            SummaryRiskItem(title="Schedule Risk", explanation="Release might slip", timestamp_seconds=42.0)
        ],
        recommended_next_steps=["Confirm release date"],
        commitments=[
            SummaryCommitmentItem(
                task_description="Finalize the API docs by Friday",
                owner_name="Speaker 2",
                timestamp_seconds=60.0,
            )
        ],
    )

    grounded = _ground_summary_payload(payload, segments)
    dec = grounded.important_decisions[0]
    assert dec.transcript_segment_id == "seg-ambig"
    assert dec.speaker_id == "Speaker 1"
    assert dec.is_ambiguous is True
    assert dec.confidence <= 0.55
    assert dec.status == "Proposed"

    comm = grounded.commitments[0]
    assert comm.transcript_segment_id == "seg-commit"
    assert comm.speaker_id == "Speaker 2"
    assert grounded.action_items[0].transcript_segment_id == "seg-commit"


# ============================================================================
# Integration Tests: Upgraded API Endpoints
# ============================================================================
def test_decision_approval_rejection_history_and_commitments():
    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            login = await client.post("/api/auth/demo-login")
            assert login.status_code == 200
            token = login.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            # Create a decision to test approve, reject, and history
            meetings = (await client.get("/api/meetings", headers=headers)).json()
            assert len(meetings) >= 2
            mid = meetings[0]["id"]

            created = await client.post(
                "/api/decisions",
                headers=headers,
                json={
                    "meeting_id": mid,
                    "title": "Upgrade Test Decision",
                    "description": "Use PostgreSQL with pgvector",
                    "topic_key": "vector_store",
                    "decision_value": "pgvector",
                    "speaker": "Aarav",
                    "status": "Proposed",
                },
            )
            assert created.status_code == 201
            dec_id = created.json()["decision"]["id"]

            # Approve decision
            approved = await client.post(
                f"/api/decisions/{dec_id}/approve",
                headers=headers,
                json={"reason": "Verified in architecture review"},
            )
            assert approved.status_code == 200
            assert approved.json()["status"] == "Approved"
            assert approved.json()["approved_by"] is not None
            assert len(approved.json()["change_history_json"]) >= 1

            # Reject decision
            rejected = await client.post(
                f"/api/decisions/{dec_id}/reject",
                headers=headers,
                json={"reason": "Changed scope"},
            )
            assert rejected.status_code == 200
            assert rejected.json()["status"] == "Rejected"

            # Decision history
            hist = await client.get(f"/api/decisions/{dec_id}/history", headers=headers)
            assert hist.status_code == 200
            assert len(hist.json()["history"]) >= 2

            # Commitment lifecycle + verification gate
            comms = (await client.get("/api/commitments", headers=headers)).json()
            assert len(comms) >= 1
            cid = comms[0]["id"]

            in_prog = await client.patch(
                f"/api/commitments/{cid}",
                headers=headers,
                json={"status": "In Progress", "note": "Started work"},
            )
            assert in_prog.status_code == 200
            assert in_prog.json()["status"] == "In Progress"

            unverified = await client.patch(
                f"/api/commitments/{cid}",
                headers=headers,
                json={"status": "Completed", "verified_by_user": False},
            )
            assert unverified.status_code == 400

            verified = await client.patch(
                f"/api/commitments/{cid}",
                headers=headers,
                json={"status": "Completed", "verified_by_user": True, "note": "PR merged"},
            )
            assert verified.status_code == 200
            assert verified.json()["status"] == "Completed"

            # Deadline check
            deadlines = await client.post("/api/commitments/check-deadlines", headers=headers)
            assert deadlines.status_code == 200

    _run(scenario())


def test_meeting_comparison_followup_copilot_and_health():
    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            login = await client.post("/api/auth/demo-login")
            assert login.status_code == 200
            token = login.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            meetings = (await client.get("/api/meetings", headers=headers)).json()
            assert len(meetings) >= 2
            m1_id = meetings[0]["id"]
            m2_id = meetings[1]["id"]

            # Meeting comparison
            comp = await client.post(
                "/api/meetings/compare",
                headers=headers,
                json={"meeting_ids": [m1_id, m2_id]},
            )
            assert comp.status_code == 200
            comp_data = comp.json()
            for key in (
                "meetings",
                "new_decisions",
                "modified_decisions",
                "unchanged_decisions",
                "completed_commitments",
                "pending_commitments",
                "overdue_tasks",
                "new_risks",
                "resolved_questions",
            ):
                assert key in comp_data

            # Follow-up generator
            followup = await client.post(
                f"/api/meetings/{m1_id}/generate-followup",
                headers=headers,
                json={"followup_type": "email", "tone": "executive"},
            )
            assert followup.status_code == 200
            assert "content" in followup.json()
            assert len(followup.json()["content"]) > 20

            # System health endpoint (must not expose secrets)
            health = await client.get("/api/system/health")
            assert health.status_code == 200
            hdata = health.json()
            assert "overall_status" in hdata
            assert "components" in hdata
            for comp_key in (
                "database",
                "backend",
                "websocket",
                "speech_provider",
                "llm_provider",
                "vector_search",
            ):
                assert comp_key in hdata["components"]
            serialized = json.dumps(hdata).lower()
            assert "api_key" not in serialized
            assert "secret" not in serialized

            # Copilot focus modes
            cop_dec = await client.post(
                "/api/copilot/chat",
                headers=headers,
                json={"message": "What decisions were made?", "focus": "decisions"},
            )
            assert cop_dec.status_code == 200
            assert "answer" in cop_dec.json()
            assert "has_evidence" in cop_dec.json()

            cop_risk = await client.post(
                "/api/copilot/chat",
                headers=headers,
                json={"message": "Any risks?", "focus": "risks"},
            )
            assert cop_risk.status_code == 200
            assert "answer" in cop_risk.json()

    _run(scenario())


def test_workspaces_crud_and_isolation():
    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            login = await client.post("/api/auth/demo-login")
            token = login.json()["access_token"]
            demo_ws_id = login.json()["workspace_id"]
            headers = {"Authorization": f"Bearer {token}"}

            # Create workspace
            ws_create = await client.post(
                "/api/workspaces",
                headers=headers,
                json={"name": "Upgrade Test Workspace"},
            )
            assert ws_create.status_code == 201
            ws_id = ws_create.json()["id"]

            # List workspaces
            ws_list = await client.get("/api/workspaces", headers=headers)
            assert ws_list.status_code == 200
            assert any(w["id"] == ws_id for w in ws_list.json())

            # Invite member
            invite = await client.post(
                f"/api/workspaces/{ws_id}/invite",
                headers=headers,
                json={"email": "invited_upgrade@vinxa.ai", "role": "member"},
            )
            assert invite.status_code == 200
            assert invite.json()["email"] == "invited_upgrade@vinxa.ai"

            # Cross-workspace isolation: another user cannot access demo workspace
            signup = await client.post(
                "/api/auth/signup",
                json={"email": "outsider_upgrade@vinxa.ai", "password": "Password123!", "full_name": "Outsider"},
            )
            if signup.status_code == 400:
                signup = await client.post(
                    "/api/auth/login",
                    json={"email": "outsider_upgrade@vinxa.ai", "password": "Password123!"},
                )
                outsider_token = signup.json()["access_token"]
            else:
                from app.db.database import SessionLocal
                from app.db.models import Profile

                db = SessionLocal()
                u = db.query(Profile).filter(Profile.email == "outsider_upgrade@vinxa.ai").first()
                otp_code = u.otp_code
                db.close()
                ver = await client.post("/api/auth/verify-email", json={"email": "outsider_upgrade@vinxa.ai", "code": otp_code})
                assert ver.status_code == 200
                outsider_token = ver.json()["access_token"]
            denied = await client.get(
                "/api/meetings",
                headers={"Authorization": f"Bearer {outsider_token}", "X-Workspace-Id": demo_ws_id},
            )
            assert denied.status_code == 403

    _run(scenario())


def test_websocket_telemetry_and_duplicate_prevention():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]

    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", str(port), "--log-level", "warning"],
        cwd=str(BACKEND_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    base_url = f"http://127.0.0.1:{port}"
    ws_base = f"ws://127.0.0.1:{port}"
    try:
        for _ in range(50):
            try:
                if httpx.get(f"{base_url}/api/health", timeout=0.5).status_code == 200:
                    break
            except Exception:
                time.sleep(0.2)
        else:
            raise RuntimeError("Uvicorn did not start for WebSocket upgrade test.")

        token = httpx.post(f"{base_url}/api/auth/demo-login").json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        mid = httpx.post(
            f"{base_url}/api/meetings",
            headers=headers,
            json={"title": "WS Telemetry Upgrade Test", "recording_source": "demo", "consent_acknowledged": True},
        ).json()["id"]

        with ws_connect(f"{ws_base}/api/ws/meetings/{mid}/transcription?token={token}") as ws:
            hello = json.loads(ws.recv())
            assert hello["type"] == "connected"
            assert "diarization_status" in hello

            ws.send(
                json.dumps(
                    {
                        "type": "transcript",
                        "speaker_label": "Speaker 1",
                        "text": "Unique telemetry verification segment.",
                        "is_final": True,
                    }
                )
            )
            evt = json.loads(ws.recv())
            assert evt["type"] == "transcript"
            assert "telemetry" in evt
            assert "last_ms" in evt["telemetry"]

            # Send duplicate text immediately
            ws.send(
                json.dumps(
                    {
                        "type": "transcript",
                        "speaker_label": "Speaker 1",
                        "text": "Unique telemetry verification segment.",
                        "is_final": True,
                    }
                )
            )
            dup = json.loads(ws.recv())
            assert dup["type"] == "duplicate_skipped"
    finally:
        proc.terminate()
        proc.wait(timeout=5)
