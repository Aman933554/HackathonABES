import os
import tempfile
from pathlib import Path

import pytest

# Force isolated test environment before importing app modules
_TEST_DB = Path(tempfile.gettempdir()) / "vinxa_pytest_suite.db"
if _TEST_DB.exists():
    _TEST_DB.unlink()

os.environ["DATABASE_URL"] = f"sqlite:///{_TEST_DB.as_posix()}"
os.environ["STT_PROVIDER"] = "demo"
os.environ["LLM_PROVIDER"] = "demo"
os.environ["SMTP_USER"] = "pytest@vinxa.ai"
os.environ["SMTP_PASSWORD"] = "pytest-app-password"
os.environ["RESEND_API_KEY"] = ""
os.environ["GOOGLE_CLIENT_ID"] = ""
os.environ["GOOGLE_CLIENT_SECRET"] = ""

from app.core.config import settings  # noqa: E402
from app.db.database import init_db  # noqa: E402
from app.services import email_service  # noqa: E402

settings.DATABASE_URL = os.environ["DATABASE_URL"]
settings.STT_PROVIDER = "demo"
settings.LLM_PROVIDER = "demo"
settings.SMTP_USER = "pytest@vinxa.ai"
settings.SMTP_PASSWORD = "pytest-app-password"
settings.RESEND_API_KEY = ""


@pytest.fixture(scope="session", autouse=True)
def _setup_isolated_test_db():
    init_db()
    yield
    if _TEST_DB.exists():
        try:
            _TEST_DB.unlink()
        except OSError:
            pass


@pytest.fixture(autouse=True)
def _mock_email_delivery(monkeypatch):
    """Prevent outbound SMTP/HTTPS email calls during automated tests."""
    monkeypatch.setattr(email_service, "_send_email", lambda *args, **kwargs: None)
