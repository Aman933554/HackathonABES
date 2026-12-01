import os
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Ensure backend root is on path
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

_tmp_db = Path(tempfile.gettempdir()) / "vinxa_test_invite_speaker.db"
if _tmp_db.exists():
    _tmp_db.unlink()
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db.as_posix()}"

from app.main import app  # noqa: E402
from app.db.database import init_db  # noqa: E402


@pytest.fixture(scope="module")
def client():
    init_db()
    with TestClient(app) as c:
        yield c


def _auth_headers(client: TestClient):
    res = client.post("/api/auth/demo-login")
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_full_invitation_waiting_room_and_multi_speaker_flow(client: TestClient):
    headers = _auth_headers(client)

    # 1. Host creates a meeting
    m_res = client.post(
        "/api/meetings",
        headers=headers,
        json={
            "title": "Architecture & Speaker Sync",
            "description": "Testing multi-user waiting room and speaker ID",
            "recording_source": "microphone",
            "template_type": "Team Meeting",
            "language": "en",
            "summary_language": "en",
            "consent_acknowledged": True,
        },
    )
    assert m_res.status_code == 201
    meeting = m_res.json()
    meeting_id = meeting["id"]

    # 2. Host generates shareable invitation link
    inv_res = client.post(f"/api/meetings/{meeting_id}/invite-link", headers=headers)
    assert inv_res.status_code == 200
    join_token = inv_res.json()["join_token"]
    assert join_token

    # 3. Guest opens invite link
    info_res = client.get(f"/api/meet/{join_token}")
    assert info_res.status_code == 200
    assert info_res.json()["title"] == "Architecture & Speaker Sync"

    # 13a. Unauthorized guest without approval cannot enter WS room
    with client.websocket_connect(f"/api/ws/meet/{join_token}/room?name=Intruder&role=guest") as ws_unauth:
        err_msg = ws_unauth.receive_json()
        assert err_msg["type"] == "error"

    # 4. Guest 1 & Guest 2 request to join
    req1 = client.post(f"/api/meet/{join_token}/request-join", json={"display_name": "Priya"}).json()
    req2 = client.post(f"/api/meet/{join_token}/request-join", json={"display_name": "Rahul"}).json()
    req3 = client.post(f"/api/meet/{join_token}/request-join", json={"display_name": "RejectedUser"}).json()
    assert req1["status"] == "pending"

    # 5. Host approves Priya & Rahul, rejects RejectedUser
    dec1 = client.post(
        f"/api/meetings/{meeting_id}/join-requests/{req1['request_id']}/decision",
        headers=headers,
        json={"action": "approve"},
    )
    assert dec1.status_code == 200 and dec1.json()["status"] == "approved"

    dec2 = client.post(
        f"/api/meetings/{meeting_id}/join-requests/{req2['request_id']}/decision",
        headers=headers,
        json={"action": "approve"},
    )
    assert dec2.status_code == 200 and dec2.json()["status"] == "approved"

    dec3 = client.post(
        f"/api/meetings/{meeting_id}/join-requests/{req3['request_id']}/decision",
        headers=headers,
        json={"action": "reject"},
    )
    assert dec3.status_code == 200 and dec3.json()["status"] == "rejected"

    # Verify rejected user status
    st3 = client.get(f"/api/meet/{join_token}/request-status/{req3['request_id']}").json()
    assert st3["status"] == "rejected"

    # 6 & 7. Host + 2 approved guests join simultaneously (3 participants)
    with client.websocket_connect(f"/api/ws/meet/{join_token}/room?name=Aman&role=host") as ws_host:
        joined_h = ws_host.receive_json()
        assert joined_h["type"] == "room_joined"
        with client.websocket_connect(
            f"/api/ws/meet/{join_token}/room?name=Priya&role=guest&request_id={req1['request_id']}"
        ) as ws_g1:
            joined_g1 = ws_g1.receive_json()
            assert joined_g1["type"] == "room_joined"
            with client.websocket_connect(
                f"/api/ws/meet/{join_token}/room?name=Rahul&role=guest&request_id={req2['request_id']}"
            ) as ws_g2:
                joined_g2 = ws_g2.receive_json()
                assert joined_g2["type"] == "room_joined"
                assert len(joined_g2["peers"]) >= 2

                # 12. Guest sends live transcript attributed to Priya
                ws_g1.send_json({
                    "type": "transcript",
                    "text": "I will complete the API integration by Friday.",
                    "is_final": True,
                    "start_time_seconds": 5.0,
                })
                # Drain until transcript broadcast arrives
                seen = False
                for _ in range(8):
                    m = ws_g1.receive_json()
                    if m.get("type") == "transcript":
                        assert m["segment"]["speaker_name"] == "Priya"
                        seen = True
                        break
                assert seen

    # 13b. Lock meeting blocks new join requests
    lock_res = client.patch(
        f"/api/meetings/{meeting_id}/lock",
        headers=headers,
        json={"is_locked": True},
    )
    assert lock_res.status_code == 200 and lock_res.json()["is_locked"] is True
    locked_attempt = client.post(f"/api/meet/{join_token}/request-join", json={"display_name": "Latecomer"})
    assert locked_attempt.status_code == 403

    # 8 & 9. AI detects separate speakers via voice embeddings
    vec_a = [1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    vec_b = [0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]
    vec_uncertain = [0.80, 0.60, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0]  # cosine ~0.80 with vec_a (uncertain!)

    id1 = client.post(
        f"/api/meetings/{meeting_id}/speakers/identify",
        headers=headers,
        json={"embedding": vec_a, "sample_seconds": 2.5, "consent_granted": True},
    )
    assert id1.status_code == 200
    assert id1.json()["status"] == "new_speaker"
    assert id1.json()["needs_confirmation"] is True
    sp1_label = id1.json()["speaker_profile"]["speaker_label"]

    id2 = client.post(
        f"/api/meetings/{meeting_id}/speakers/identify",
        headers=headers,
        json={"embedding": vec_b, "sample_seconds": 2.5, "consent_granted": True},
    )
    assert id2.status_code == 200
    assert id2.json()["status"] == "new_speaker"
    sp2_label = id2.json()["speaker_profile"]["speaker_label"]
    assert sp1_label != sp2_label

    # 10. Uncertain match prompts confirmation
    id_unc = client.post(
        f"/api/meetings/{meeting_id}/speakers/identify",
        headers=headers,
        json={"embedding": vec_uncertain, "sample_seconds": 2.0, "consent_granted": True},
    )
    assert id_unc.status_code == 200
    assert id_unc.json()["status"] == "uncertain"
    assert id_unc.json()["needs_confirmation"] is True

    # 11. Host confirms/corrects speaker label
    conf = client.post(
        f"/api/meetings/{meeting_id}/speakers/confirm",
        headers=headers,
        json={"speaker_label": sp1_label, "display_name": "Aman Sharma", "confirm": True},
    )
    assert conf.status_code == 200
    assert conf.json()["display_name"] == "Aman Sharma"
    assert conf.json()["is_confirmed"] is True

    # Verify speaker management list
    sp_list = client.get(f"/api/meetings/{meeting_id}/speakers", headers=headers)
    assert sp_list.status_code == 200
    assert any(s["display_name"] == "Aman Sharma" for s in sp_list.json())
