import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import auth, copilot_graph, intelligence, meetings, sharing_demo, workspaces
from app.core.config import settings
from app.core.security import RateLimitMiddleware
from app.db.database import SessionLocal, init_db
from app.services.demo_seed import ensure_demo_account

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(name)s: %(message)s")
logger = logging.getLogger("vinxa")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        ensure_demo_account(db)
        logger.info(
            "VINXA AI Backend initialized | DB=%s | STT=%s | LLM=%s",
            "postgresql" if settings.is_postgres else "sqlite-local",
            settings.active_stt_provider,
            settings.active_llm_provider,
        )
    finally:
        db.close()
    yield


app = FastAPI(
    title="VINXA AI – Autonomous Meeting Intelligence Platform",
    version="1.0.0",
    description="Real-time transcription, Decision DNA, PromiseGuard AI, Contradiction Radar, Silent Intelligence, Risk Predictor, and RAG Copilot.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|([a-zA-Z0-9-]+\.)*vercel\.app)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.add_middleware(RateLimitMiddleware, max_requests_per_minute=settings.RATE_LIMIT_PER_MINUTE)

app.include_router(auth.router)
app.include_router(meetings.router)
app.include_router(intelligence.router)
app.include_router(copilot_graph.router)
app.include_router(sharing_demo.router)
app.include_router(workspaces.router)


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "service": "vinxa-ai-backend",
        "stt_provider": settings.active_stt_provider,
        "llm_provider": settings.active_llm_provider,
    }
