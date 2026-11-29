import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from typing import Deque, Dict, Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jose import JWTError, jwt
from passlib.context import CryptContext
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from app.core.config import settings
from app.db.database import get_db
from app.db.models import Profile, Workspace, WorkspaceMember

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
bearer_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    if not hashed_password:
        return False
    return pwd_context.verify(plain_password, hashed_password)


def create_access_token(user_id: str, email: str, role: str = "member") -> str:
    expire = datetime.now(timezone.utc) + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": user_id,
        "email": email,
        "role": role,
        "exp": expire,
        "iss": "vinxa-local",
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_token(token: str) -> Dict:
    secrets_to_try = []
    if settings.SUPABASE_JWT_SECRET:
        secrets_to_try.append((settings.SUPABASE_JWT_SECRET, {"verify_aud": False}))
    secrets_to_try.append((settings.JWT_SECRET, {"verify_aud": False}))

    last_error: Optional[Exception] = None
    for secret, options in secrets_to_try:
        try:
            payload = jwt.decode(token, secret, algorithms=[settings.JWT_ALGORITHM], options=options)
            if payload.get("sub"):
                return payload
        except JWTError as exc:
            last_error = exc

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail=f"Invalid or expired authentication token: {last_error}",
    )


def ensure_user_profile_and_workspace(
    db: Session,
    user_id: str,
    email: str,
    full_name: str = "",
    role: str = "member",
) -> Profile:
    profile = db.query(Profile).filter(Profile.id == user_id).first()
    if not profile:
        profile = Profile(
            id=user_id,
            email=email,
            full_name=full_name or email.split("@")[0].replace(".", " ").title(),
            role=role if role in ("admin", "owner", "member", "viewer") else "member",
            email_verified=True,
        )
        db.add(profile)
        db.flush()

    membership = db.query(WorkspaceMember).filter(WorkspaceMember.user_id == profile.id).first()
    if not membership:
        ws = Workspace(
            id=str(uuid.uuid4()),
            name=f"{profile.full_name.split(' ')[0]}'s Workspace",
            slug=f"ws-{profile.id[:8]}-{uuid.uuid4().hex[:4]}",
            owner_id=profile.id,
            is_demo=False,
        )
        db.add(ws)
        db.flush()
        db.add(
            WorkspaceMember(
                id=str(uuid.uuid4()),
                workspace_id=ws.id,
                user_id=profile.id,
                role="owner",
            )
        )
        db.commit()
        db.refresh(profile)
    return profile


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> Profile:
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required.",
        )
    payload = decode_token(credentials.credentials)
    user_id = str(payload["sub"])
    email = payload.get("email") or f"{user_id[:8]}@vinxa.local"
    user_meta = payload.get("user_metadata") or {}
    full_name = user_meta.get("full_name") or payload.get("name") or ""
    role = payload.get("role") or "member"

    profile = db.query(Profile).filter(Profile.id == user_id).first()
    if not profile:
        # Auto-provision Supabase-authenticated users on first API call
        profile = ensure_user_profile_and_workspace(
            db, user_id=user_id, email=email, full_name=full_name, role=role
        )
    return profile


def get_user_workspace_id(
    db: Session,
    user_id: str,
    requested_workspace_id: Optional[str] = None,
) -> str:
    if requested_workspace_id:
        member = (
            db.query(WorkspaceMember)
            .filter(
                WorkspaceMember.workspace_id == requested_workspace_id,
                WorkspaceMember.user_id == user_id,
            )
            .first()
        )
        ws_owner = (
            db.query(Workspace)
            .filter(Workspace.id == requested_workspace_id, Workspace.owner_id == user_id)
            .first()
        )
        if not member and not ws_owner:
            raise HTTPException(status_code=403, detail="Access denied to requested workspace.")
        return requested_workspace_id

    membership = db.query(WorkspaceMember).filter(WorkspaceMember.user_id == user_id).first()
    if membership:
        return membership.workspace_id
    ws = db.query(Workspace).filter(Workspace.owner_id == user_id).first()
    if ws:
        return ws.id
    raise HTTPException(status_code=404, detail="No workspace found for user.")


def require_workspace_role(
    db: Session,
    workspace_id: str,
    user_id: str,
    allowed_roles: tuple = ("owner", "admin", "member"),
) -> str:
    ws = db.query(Workspace).filter(Workspace.id == workspace_id, Workspace.owner_id == user_id).first()
    if ws:
        return "owner"
    member = (
        db.query(WorkspaceMember)
        .filter(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user_id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=403, detail="Workspace membership required.")
    if member.role not in allowed_roles:
        raise HTTPException(status_code=403, detail=f"Role '{member.role}' is not permitted for this action.")
    return member.role


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Simple sliding-window rate limiter protecting API endpoints."""

    def __init__(self, app, max_requests_per_minute: int = 120):
        super().__init__(app)
        self.max_requests = max_requests_per_minute
        self.hits: Dict[str, Deque[float]] = defaultdict(deque)

    async def dispatch(self, request: Request, call_next):
        if request.url.path in ("/api/health", "/docs", "/openapi.json"):
            return await call_next(request)

        client_ip = request.client.host if request.client else "unknown"
        now = time.time()
        window = self.hits[client_ip]
        while window and window[0] < now - 60:
            window.popleft()
        if len(window) >= self.max_requests:
            return JSONResponse(
                status_code=429,
                content={"detail": "Rate limit exceeded. Please retry in a few seconds."},
            )
        window.append(now)
        return await call_next(request)
