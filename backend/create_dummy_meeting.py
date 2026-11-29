import secrets
from app.core.config import settings
from app.db.database import SessionLocal, init_db
from app.db.models import Meeting, Workspace, Profile

def main():
    # ensure DB tables exist
    init_db()
    db = SessionLocal()
    # create a dummy workspace and user if not exist
    ws = db.query(Workspace).first()
    if not ws:
        ws = Workspace(name='Demo', slug='demo')
        db.add(ws)
        db.commit()
        db.refresh(ws)
    user = db.query(Profile).first()
    if not user:
        user = Profile(email='demo@example.com', full_name='Demo User')
        db.add(user)
        db.commit()
        db.refresh(user)
    # create a meeting
    meeting = Meeting(
        workspace_id=ws.id,
        owner_id=user.id,
        title='Demo Meeting',
        description='Auto‑generated demo meeting',
        recording_source='microphone',
        template_type='Team Meeting',
        language='en',
        summary_language='en',
        consent_acknowledged=True,
        is_demo=False,
        status='scheduled',
    )
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    # generate invite token
    meeting.invite_token = secrets.token_urlsafe(16)
    db.commit()
    db.refresh(meeting)
    print(f"Invite URL: {settings.FRONTEND_URL}/meet/{meeting.invite_token}")
    db.close()

if __name__ == '__main__':
    main()
