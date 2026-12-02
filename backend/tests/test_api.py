import asyncio
import sys
from pathlib import Path

import httpx
import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.db.database import SessionLocal, init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.services.demo_seed import ensure_demo_account  # noqa: E402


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


def test_health_and_provider_status():
    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            res = await client.get("/api/health")
            assert res.status_code == 200
            assert res.json()["status"] == "ok"

            prov = await client.get("/api/providers/status")
            assert prov.status_code == 200
            assert "stt_provider" in prov.json()
            assert "llm_provider" in prov.json()

    _run(scenario())


def _signup_and_get_token_sync(email: str, password: str, full_name: str, client_res) -> str:
    """Helper to verify OTP in test DB if signup returned OtpSentResponse."""
    from app.db.database import SessionLocal
    from app.db.models import Profile

    if "access_token" in client_res:
        return client_res["access_token"]
    db = SessionLocal()
    try:
        user = db.query(Profile).filter(Profile.email == email).first()
        assert user is not None and user.otp_code
        return user.otp_code
    finally:
        db.close()


def test_auth_signup_login_and_workspace_isolation():
    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            res_a = await client.post(
                "/api/auth/signup",
                json={"email": "alice_test@vinxa.ai", "password": "Password123!", "full_name": "Alice Tester"},
            )
            if res_a.status_code == 400:
                res_a = await client.post(
                    "/api/auth/login",
                    json={"email": "alice_test@vinxa.ai", "password": "Password123!"},
                )
                token_a = res_a.json()["access_token"]
            else:
                assert res_a.status_code in (200, 201)
                otp_a = _signup_and_get_token_sync("alice_test@vinxa.ai", "Password123!", "Alice Tester", res_a.json())
                ver_a = await client.post("/api/auth/verify-email", json={"email": "alice_test@vinxa.ai", "code": otp_a})
                assert ver_a.status_code == 200
                token_a = ver_a.json()["access_token"]

            m_res = await client.post(
                "/api/meetings",
                headers={"Authorization": f"Bearer {token_a}"},
                json={"title": "Alice Private Sync", "recording_source": "microphone", "consent_acknowledged": True},
            )
            assert m_res.status_code == 201
            meeting_id = m_res.json()["id"]

            res_b = await client.post(
                "/api/auth/signup",
                json={"email": "bob_test@vinxa.ai", "password": "Password123!", "full_name": "Bob Tester"},
            )
            if res_b.status_code == 400:
                res_b = await client.post(
                    "/api/auth/login",
                    json={"email": "bob_test@vinxa.ai", "password": "Password123!"},
                )
                token_b = res_b.json()["access_token"]
            else:
                assert res_b.status_code in (200, 201)
                otp_b = _signup_and_get_token_sync("bob_test@vinxa.ai", "Password123!", "Bob Tester", res_b.json())
                ver_b = await client.post("/api/auth/verify-email", json={"email": "bob_test@vinxa.ai", "code": otp_b})
                assert ver_b.status_code == 200
                token_b = ver_b.json()["access_token"]
            denied = await client.get(
                f"/api/meetings/{meeting_id}",
                headers={"Authorization": f"Bearer {token_b}"},
            )
            assert denied.status_code == 404

    _run(scenario())


def test_hackathon_demo_flow_and_all_intelligence_modules():
    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            # 1. Demo login
            login = await client.post("/api/auth/demo-login")
            assert login.status_code == 200
            token = login.json()["access_token"]
            headers = {"Authorization": f"Bearer {token}"}

            # 2. Dashboard stats from DB
            dash = await client.get("/api/dashboard/overview", headers=headers)
            assert dash.status_code == 200
            stats = dash.json()["stats"]
            assert stats["total_meetings"] >= 2
            assert stats["decisions_made"] >= 4
            assert stats["open_conflicts"] >= 2

            # 3. Contradiction Radar checks (₹50k vs ₹75k and Dec 10 vs Dec 15)
            contradictions = (await client.get("/api/contradictions", headers=headers)).json()
            assert len(contradictions) >= 2
            values = {(c["previous_value"], c["proposed_value"]) for c in contradictions}
            assert ("₹50,000", "₹75,000") in values
            assert ("December 10", "December 15") in values

            # 4. PromiseGuard requires explicit confirmation
            comms = (await client.get("/api/commitments", headers=headers)).json()
            assert len(comms) >= 2
            cid = comms[0]["id"]
            bad_complete = await client.patch(
                f"/api/commitments/{cid}",
                headers=headers,
                json={"status": "Completed", "verified_by_user": False},
            )
            assert bad_complete.status_code == 400

            # 5. Live Meeting Studio: create -> consent -> start -> segment -> rename speaker -> highlight -> summary -> share
            m_create = await client.post(
                "/api/meetings",
                headers=headers,
                json={"title": "Live Studio Test Meeting", "recording_source": "demo", "consent_acknowledged": True},
            )
            assert m_create.status_code == 201
            mid = m_create.json()["id"]

            start_res = await client.post(
                f"/api/meetings/{mid}/recording/start?consent_acknowledged=true", headers=headers
            )
            assert start_res.status_code == 200

            seg_res = await client.post(
                f"/api/meetings/{mid}/segments",
                headers=headers,
                json={
                    "speaker_label": "Speaker 1",
                    "text": "I will deploy the analytics dashboard by Friday and approve ₹60,000 budget.",
                    "start_time_seconds": 10.0,
                    "is_final": True,
                },
            )
            assert seg_res.status_code == 201

            rename = await client.patch(
                f"/api/meetings/{mid}/speakers",
                headers=headers,
                json={"speaker_label": "Speaker 1", "display_name": "Priya (Lead)"},
            )
            assert rename.status_code == 200
            assert rename.json()["is_verified"] is False

            hl = await client.post(
                f"/api/meetings/{mid}/highlights",
                headers=headers,
                json={
                    "speaker": "Priya (Lead)",
                    "transcript_segment": "I will deploy the analytics dashboard by Friday",
                    "category": "Action Item",
                    "timestamp_seconds": 10.0,
                },
            )
            assert hl.status_code == 201

            stop_res = await client.post(
                f"/api/meetings/{mid}/recording/stop?duration_seconds=90", headers=headers
            )
            assert stop_res.status_code == 200

            summary_res = await client.post(f"/api/meetings/{mid}/generate-summary", headers=headers)
            assert summary_res.status_code == 200
            summary = summary_res.json()["summary"]
            assert "executive_summary" in summary
            assert "recommended_next_steps" in summary

            # 6. Copilot RAG
            cop = await client.post(
                "/api/copilot/chat",
                headers=headers,
                json={"message": "Did the project deadline change?"},
            )
            assert cop.status_code == 200
            assert cop.json()["has_evidence"] is True
            assert "December" in cop.json()["answer"]

            # 7. Knowledge Graph & Analytics
            graph = await client.get("/api/graph", headers=headers)
            assert graph.status_code == 200
            assert len(graph.json()["nodes"]) > 0
            assert len(graph.json()["edges"]) > 0

            analytics = await client.get("/api/analytics", headers=headers)
            assert analytics.status_code == 200
            assert "task_completion_rate" in analytics.json()

            # 8. Shareable Notes + Revoke
            share = await client.post(
                f"/api/meetings/{mid}/share", headers=headers, json={"include_transcript": True}
            )
            assert share.status_code == 200
            share_token = share.json()["share_token"]

            pub = await client.get(f"/api/shared/{share_token}")
            assert pub.status_code == 200
            assert pub.json()["title"] == "Live Studio Test Meeting"

            rev = await client.delete(f"/api/shared/{share_token}", headers=headers)
            assert rev.status_code == 200
            pub_after = await client.get(f"/api/shared/{share_token}")
            assert pub_after.status_code == 404

    _run(scenario())


def test_websocket_live_transcription_and_demo_stream():
    import json
    import socket
    import subprocess
    import time
    from websockets.sync.client import connect as ws_connect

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
            raise RuntimeError("Uvicorn did not start for WebSocket test.")

        token = httpx.post(f"{base_url}/api/auth/demo-login").json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        mid = httpx.post(
            f"{base_url}/api/meetings",
            headers=headers,
            json={"title": "WS Live Stream Test", "recording_source": "demo", "consent_acknowledged": True},
        ).json()["id"]

        with ws_connect(f"{ws_base}/api/ws/meetings/{mid}/transcription?token={token}") as ws:
            hello = json.loads(ws.recv())
            assert hello["type"] == "connected"
            ws.send(json.dumps({"type": "transcript", "speaker_label": "Speaker 1", "text": "Testing real-time WebSocket segment.", "is_final": True}))
            evt = json.loads(ws.recv())
            assert evt["type"] == "transcript"
            assert evt["segment"]["is_final"] is True
            assert "Testing real-time WebSocket" in evt["segment"]["text"]
    finally:
        proc.terminate()
        proc.wait(timeout=5)


def test_transcript_search_share_revoke_and_google_status():
    async def scenario():
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://testserver"
        ) as client:
            login = await client.post("/api/auth/demo-login")
            assert login.status_code == 200
            headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

            m = await client.post(
                "/api/meetings",
                headers=headers,
                json={"title": "Budget Search Sync", "recording_source": "microphone", "consent_acknowledged": True},
            )
            assert m.status_code == 201
            mid = m.json()["id"]

            seg = await client.post(
                f"/api/meetings/{mid}/segments",
                headers=headers,
                json={"speaker_label": "Speaker 1", "text": "Allocated forty thousand for cloud GPU.", "start_time_seconds": 42.0, "is_final": True},
            )
            assert seg.status_code == 201

            srch = await client.get("/api/search?q=cloud%20GPU", headers=headers)
            assert srch.status_code == 200
            matches = srch.json().get("transcript_matches") or []
            assert any(tm["meeting_id"] == mid and tm["start_time_seconds"] == 42.0 for tm in matches)

            share = await client.post(f"/api/meetings/{mid}/share", headers=headers, json={"include_transcript": True})
            assert share.status_code == 200
            stoken = share.json()["share_token"]

            pub_ok = await client.get(f"/api/shared/{stoken}")
            assert pub_ok.status_code == 200

            rev = await client.delete(f"/api/shared/{stoken}", headers=headers)
            assert rev.status_code == 200
            assert rev.json()["revoked"] is True

            pub_gone = await client.get(f"/api/shared/{stoken}")
            assert pub_gone.status_code == 404

            gstat = await client.get("/api/auth/google/status")
            assert gstat.status_code == 200
            assert "google_oauth_configured" in gstat.json()

            # Empty recording stop + summary should not crash (200 OK)
            empty_m = await client.post(
                "/api/meetings",
                headers=headers,
                json={"title": "Empty Edge Case", "recording_source": "microphone", "consent_acknowledged": True},
            )
            assert empty_m.status_code == 201
            emid = empty_m.json()["id"]
            stop_empty = await client.post(f"/api/meetings/{emid}/recording/stop?duration_seconds=0", headers=headers)
            assert stop_empty.status_code == 200
            sum_empty = await client.post(f"/api/meetings/{emid}/generate-summary?summary_language=en", headers=headers)
            assert sum_empty.status_code == 200

            # Task sync without explicit user_approved=True must be rejected (400)
            t_res = await client.post(
                "/api/tasks",
                headers=headers,
                json={"title": "Ship Integration Gate", "assigned_to": "Aman", "priority": "High"},
            )
            assert t_res.status_code == 201
            tid = t_res.json()["id"]
            unapproved = await client.post(
                f"/api/tasks/{tid}/sync",
                headers=headers,
                json={"provider": "jira", "user_approved": False},
            )
            assert unapproved.status_code == 400

    _run(scenario())
