import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    create_access_token,
    ensure_user_profile_and_workspace,
    get_current_user,
    get_user_workspace_id,
    hash_password,
    verify_password,
)
from app.db.database import get_db
from app.db.models import Profile
from app.schemas.schemas import (
    AuthResponse,
    ForgotPasswordRequest,
    LoginRequest,
    ProfileOut,
    ProfileUpdateRequest,
    ResetPasswordRequest,
    SignUpRequest,
)
from app.services.demo_seed import ensure_demo_account

router = APIRouter(prefix="/api", tags=["Auth & Profile"])


@router.post("/auth/signup", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignUpRequest, db: Session = Depends(get_db)):
    existing = db.query(Profile).filter(Profile.email == payload.email.lower()).first()
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists.")

    user = Profile(
        id=str(uuid.uuid4()),
        email=payload.email.lower(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role="owner",
        email_verified=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    user = ensure_user_profile_and_workspace(db, user.id, user.email, user.full_name, "owner")
    ws_id = get_user_workspace_id(db, user.id)
    token = create_access_token(user.id, user.email, user.role)
    return AuthResponse(
        access_token=token,
        user=ProfileOut.model_validate(user),
        workspace_id=ws_id,
        mode="supabase" if settings.SUPABASE_URL else "local",
    )


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(Profile).filter(Profile.email == payload.email.lower()).first()
    if not user or not verify_password(payload.password, user.password_hash or ""):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    user = ensure_user_profile_and_workspace(db, user.id, user.email, user.full_name, user.role)
    ws_id = get_user_workspace_id(db, user.id)
    token = create_access_token(user.id, user.email, user.role)
    return AuthResponse(
        access_token=token,
        user=ProfileOut.model_validate(user),
        workspace_id=ws_id,
        mode="supabase" if settings.SUPABASE_URL else "local",
    )


@router.post("/auth/demo-login", response_model=AuthResponse)
def demo_login(db: Session = Depends(get_db)):
    """One-click Hackathon Demo workspace authentication."""
    user = ensure_demo_account(db)
    ws_id = get_user_workspace_id(db, user.id)
    token = create_access_token(user.id, user.email, user.role)
    return AuthResponse(
        access_token=token,
        user=ProfileOut.model_validate(user),
        workspace_id=ws_id,
        mode="demo",
    )


@router.post("/auth/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(Profile).filter(Profile.email == payload.email.lower()).first()
    reset_token = None
    if user:
        reset_token = secrets.token_urlsafe(24)
        user.reset_token = reset_token
        db.commit()
    return {
        "message": "If an account exists for that email, a password reset token has been generated.",
        # In local development without SMTP, expose token hint cleanly only in non-prod
        "dev_reset_token": reset_token if settings.APP_ENV == "development" else None,
    }


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(Profile).filter(Profile.reset_token == payload.token).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired password reset token.")
    user.password_hash = hash_password(payload.new_password)
    user.reset_token = None
    db.commit()
    return {"message": "Password reset successfully. You may now sign in."}


@router.get("/auth/me", response_model=AuthResponse)
def get_me(current_user: Profile = Depends(get_current_user), db: Session = Depends(get_db)):
    ws_id = get_user_workspace_id(db, current_user.id)
    token = create_access_token(current_user.id, current_user.email, current_user.role)
    return AuthResponse(
        access_token=token,
        user=ProfileOut.model_validate(current_user),
        workspace_id=ws_id,
        mode="supabase" if settings.SUPABASE_URL else "local",
    )


@router.patch("/profile", response_model=ProfileOut)
def update_profile(
    payload: ProfileUpdateRequest,
    current_user: Profile = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.preferred_language is not None:
        current_user.preferred_language = payload.preferred_language
    if payload.timezone is not None:
        current_user.timezone = payload.timezone
    db.commit()
    db.refresh(current_user)
    return ProfileOut.model_validate(current_user)
