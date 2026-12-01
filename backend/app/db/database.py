from sqlalchemy import create_engine, event
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from app.core.config import settings

connect_args = {"check_same_thread": False} if not settings.is_postgres else {}

engine = create_engine(
    settings.resolved_database_url,
    connect_args=connect_args,
    pool_pre_ping=True,
)

if not settings.is_postgres:
    @event.listens_for(engine, "connect")
    def _set_sqlite_pragma(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON;")
        cursor.close()

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


class Base(DeclarativeBase):
    pass


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def _sync_sqlite_columns():
    """Idempotently add additive upgrade columns to an existing local SQLite DB."""
    if settings.is_postgres:
        return
    migrations = {
        "profiles": [
            ("otp_code", "VARCHAR(16)"),
            ("otp_expires_at", "DATETIME"),
        ],
        "workspaces": [("invitations_json", "TEXT DEFAULT '[]'")],
        "meetings": [
            ("audio_mime_type", "VARCHAR(64)"),
            ("template_type", "VARCHAR(64) DEFAULT 'Team Meeting'"),
            ("latency_stats_json", "TEXT DEFAULT '{}'"),
            ("invite_token", "VARCHAR(128)"),
            ("is_locked", "BOOLEAN DEFAULT 0"),
            ("require_approval", "BOOLEAN DEFAULT 1"),
        ],
        "meeting_participants": [
            ("utterance_count", "INTEGER DEFAULT 0"),
            ("confidence", "FLOAT DEFAULT 0.9"),
            ("last_active_at", "DATETIME"),
        ],
        "transcript_segments": [
            ("participant_id", "VARCHAR(64)"),
        ],
        "speaker_profiles": [
            ("identification_status", "VARCHAR(32) DEFAULT 'temporary_unconfirmed'"),
        ],
        "decisions": [
            ("transcript_segment_id", "VARCHAR(64)"),
            ("speaker_id", "VARCHAR(64)"),
            ("confidence", "FLOAT DEFAULT 0.9"),
            ("is_ambiguous", "BOOLEAN DEFAULT 0"),
            ("change_history_json", "TEXT DEFAULT '[]'"),
            ("depends_on_decision_id", "VARCHAR(64)"),
            ("approved_by", "VARCHAR(128)"),
            ("approved_at", "DATETIME"),
        ],
        "commitments": [
            ("transcript_segment_id", "VARCHAR(64)"),
            ("speaker_id", "VARCHAR(64)"),
            ("confidence", "FLOAT DEFAULT 0.9"),
            ("history_json", "TEXT DEFAULT '[]'"),
            ("reminder_sent_at", "DATETIME"),
        ],
        "tasks": [
            ("transcript_segment_id", "VARCHAR(64)"),
            ("speaker_id", "VARCHAR(64)"),
            ("confidence", "FLOAT DEFAULT 0.9"),
            ("depends_on_task_id", "VARCHAR(64)"),
        ],
        "unresolved_questions": [
            ("transcript_segment_id", "VARCHAR(64)"),
            ("speaker_id", "VARCHAR(64)"),
            ("confidence", "FLOAT DEFAULT 0.9"),
        ],
        "risks": [
            ("transcript_segment_id", "VARCHAR(64)"),
            ("speaker_id", "VARCHAR(64)"),
            ("confidence", "FLOAT DEFAULT 0.85"),
        ],
    }
    with engine.begin() as conn:
        for table, cols in migrations.items():
            existing = {row[1] for row in conn.exec_driver_sql(f"PRAGMA table_info({table})").fetchall()}
            for col_name, col_def in cols:
                if col_name not in existing:
                    conn.exec_driver_sql(f"ALTER TABLE {table} ADD COLUMN {col_name} {col_def}")


def init_db():
    from app.db import models  # noqa: F401
    Base.metadata.create_all(bind=engine)
    _sync_sqlite_columns()
