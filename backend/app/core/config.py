from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "VINXA AI"
    APP_ENV: str = "development"
    JWT_SECRET: str = "vinxa-local-dev-secret-change-in-production-32chars"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24 * 7

    FRONTEND_URL: str = "http://localhost:3000"
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Database: defaults to local SQLite for zero-config startup; set DATABASE_URL for PostgreSQL/Supabase
    DATABASE_URL: str = ""

    # Supabase
    SUPABASE_URL: str = ""
    SUPABASE_ANON_KEY: str = ""
    SUPABASE_SERVICE_ROLE_KEY: str = ""
    SUPABASE_JWT_SECRET: str = ""

    # Speech-to-Text
    STT_PROVIDER: str = "auto"  # auto | deepgram | azure | demo
    DEEPGRAM_API_KEY: str = ""
    AZURE_SPEECH_KEY: str = ""
    AZURE_SPEECH_REGION: str = ""

    # LLM & Embeddings
    LLM_PROVIDER: str = "auto"  # auto | openai | azure_openai | demo
    OPENAI_API_KEY: str = ""
    OPENAI_BASE_URL: str = "https://api.openai.com/v1"
    OPENAI_MODEL: str = "gpt-4o-mini"
    OPENAI_EMBEDDING_MODEL: str = "text-embedding-3-small"

    AZURE_OPENAI_API_KEY: str = ""
    AZURE_OPENAI_ENDPOINT: str = ""
    AZURE_OPENAI_DEPLOYMENT: str = ""
    AZURE_OPENAI_API_VERSION: str = "2024-06-01"

    # External Integrations (optional)
    JIRA_BASE_URL: str = ""
    JIRA_EMAIL: str = ""
    JIRA_API_TOKEN: str = ""
    AZURE_DEVOPS_ORG_URL: str = ""
    AZURE_DEVOPS_PAT: str = ""
    NOTION_API_KEY: str = ""
    NOTION_DATABASE_ID: str = ""
    SLACK_WEBHOOK_URL: str = ""

    RATE_LIMIT_PER_MINUTE: int = 120

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.CORS_ORIGINS.split(",") if origin.strip()]

    @property
    def resolved_database_url(self) -> str:
        if self.DATABASE_URL.strip():
            return self.DATABASE_URL.strip()
        db_path = Path(__file__).resolve().parent.parent.parent / "vinxa_local.db"
        return f"sqlite:///{db_path.as_posix()}"

    @property
    def is_postgres(self) -> bool:
        return self.resolved_database_url.startswith("postgresql")

    @property
    def active_stt_provider(self) -> str:
        pref = self.STT_PROVIDER.lower()
        if pref == "deepgram" and self.DEEPGRAM_API_KEY:
            return "deepgram"
        if pref == "azure" and self.AZURE_SPEECH_KEY and self.AZURE_SPEECH_REGION:
            return "azure"
        if pref == "auto":
            if self.DEEPGRAM_API_KEY:
                return "deepgram"
            if self.AZURE_SPEECH_KEY and self.AZURE_SPEECH_REGION:
                return "azure"
        return "demo"

    @property
    def active_llm_provider(self) -> str:
        pref = self.LLM_PROVIDER.lower()
        if pref == "openai" and self.OPENAI_API_KEY:
            return "openai"
        if pref == "azure_openai" and self.AZURE_OPENAI_API_KEY and self.AZURE_OPENAI_ENDPOINT:
            return "azure_openai"
        if pref == "auto":
            if self.OPENAI_API_KEY:
                return "openai"
            if self.AZURE_OPENAI_API_KEY and self.AZURE_OPENAI_ENDPOINT:
                return "azure_openai"
        return "demo"


settings = Settings()
