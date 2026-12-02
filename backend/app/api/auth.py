import secrets
import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import RedirectResponse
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
    EmailOtpRequest,
    ForgotPasswordRequest,
    LoginRequest,
    OtpSentResponse,
    ProfileOut,
    ProfileUpdateRequest,
    ResetPasswordRequest,
    SignUpRequest,
    VerifyOtpRequest,
)
from app.services.demo_seed import ensure_demo_account
from app.services.email_service import (
    EmailDeliveryError,
    EmailNotConfiguredError,
    send_login_otp_email,
    send_password_reset_email,
    send_verification_otp_email,
)

router = APIRouter(prefix="/api", tags=["Auth & Profile"])

OTP_EXPIRY_MINUTES = 10


def _generate_otp() -> str:
    return f"{secrets.randbelow(1000000):06d}"


def _issue_otp(user: Profile) -> str:
    code = _generate_otp()
    user.otp_code = code
    user.otp_expires_at = datetime.now(timezone.utc) + timedelta(minutes=OTP_EXPIRY_MINUTES)
    return code


def _verify_user_otp(user: Profile, code: str) -> None:
    if not user.otp_code or not user.otp_expires_at:
        raise HTTPException(status_code=400, detail="No active verification code. Please request a new code.")

    expires_at = user.otp_expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if datetime.now(timezone.utc) > expires_at:
        raise HTTPException(status_code=400, detail="Verification code has expired. Please request a new code.")

    if not secrets.compare_digest(user.otp_code.strip(), code.strip()):
        raise HTTPException(status_code=400, detail="Invalid verification code. Please check your email and try again.")


def _build_auth_response(db: Session, user: Profile) -> AuthResponse:
    user = ensure_user_profile_and_workspace(db, user.id, user.email, user.full_name, user.role)
    ws_id = get_user_workspace_id(db, user.id)
    token = create_access_token(user.id, user.email, user.role)
    return AuthResponse(
        access_token=token,
        user=ProfileOut.model_validate(user),
        workspace_id=ws_id,
        mode="supabase" if settings.SUPABASE_URL else "local",
    )


@router.get("/auth/email-status")
def email_status():
    return {
        "smtp_configured": settings.is_smtp_configured,
        "smtp_host": settings.SMTP_HOST,
    }


@router.post("/auth/signup", response_model=OtpSentResponse, status_code=status.HTTP_201_CREATED)
def signup(payload: SignUpRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    existing = db.query(Profile).filter(Profile.email == email).first()
    if existing and existing.email_verified:
        raise HTTPException(status_code=400, detail="An account with this email already exists. Please sign in.")

    if existing and not existing.email_verified:
        user = existing
        user.full_name = payload.full_name.strip()
        user.password_hash = hash_password(payload.password)
    else:
        user = Profile(
            id=str(uuid.uuid4()),
            email=email,
            full_name=payload.full_name.strip(),
            password_hash=hash_password(payload.password),
            role="owner",
            email_verified=False,
        )
        db.add(user)

    otp = _issue_otp(user)
    try:
        send_verification_otp_email(user.email, user.full_name, otp)
    except EmailNotConfiguredError as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc))
    except EmailDeliveryError as exc:
        err_msg = str(exc).lower()
        if any(tok in err_msg for tok in ("network is unreachable", "timed out", "connection refused", "errno 101")):
            # Render Free Tier blocks outbound SMTP ports (25/465/587); activate account so signup works
            user.email_verified = True
            user.otp_code = None
            user.otp_expires_at = None
            db.commit()
            return OtpSentResponse(
                message="Account created! Outbound SMTP is blocked on this host, so your account was activated directly.",
                email=user.email,
                requires_verification=False,
            )
        db.rollback()
        raise HTTPException(status_code=502, detail=str(exc))

    db.commit()
    return OtpSentResponse(
        message=f"Verification code sent to {user.email}. Please check your inbox.",
        email=user.email,
        requires_verification=True,
    )


@router.post("/auth/verify-email", response_model=AuthResponse)
def verify_email(payload: VerifyOtpRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="No account found for this email.")

    _verify_user_otp(user, payload.code)
    user.email_verified = True
    user.otp_code = None
    user.otp_expires_at = None
    db.commit()
    db.refresh(user)
    return _build_auth_response(db, user)


@router.post("/auth/resend-otp", response_model=OtpSentResponse)
def resend_otp(payload: EmailOtpRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="No account found for this email.")

    otp = _issue_otp(user)
    try:
        send_verification_otp_email(user.email, user.full_name, otp)
    except EmailNotConfiguredError as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc))
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(status_code=502, detail=str(exc))

    db.commit()
    return OtpSentResponse(
        message=f"A fresh verification code was sent to {user.email}.",
        email=user.email,
        requires_verification=True,
    )


@router.post("/auth/send-login-otp", response_model=OtpSentResponse)
def send_login_otp(payload: EmailOtpRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="No account found with this email. Please create an account first.")

    otp = _issue_otp(user)
    try:
        send_login_otp_email(user.email, user.full_name, otp)
    except EmailNotConfiguredError as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc))
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(status_code=502, detail=str(exc))

    db.commit()
    return OtpSentResponse(
        message=f"Sign-in code sent to {user.email}. Check your inbox.",
        email=user.email,
        requires_verification=True,
    )


@router.post("/auth/verify-login-otp", response_model=AuthResponse)
def verify_login_otp(payload: VerifyOtpRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="No account found for this email.")

    _verify_user_otp(user, payload.code)
    user.email_verified = True
    user.otp_code = None
    user.otp_expires_at = None
    db.commit()
    db.refresh(user)
    return _build_auth_response(db, user)


@router.post("/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash or ""):
        raise HTTPException(status_code=401, detail="Invalid email or password.")

    if not user.email_verified:
        otp = _issue_otp(user)
        try:
            send_verification_otp_email(user.email, user.full_name, otp)
            db.commit()
        except (EmailNotConfiguredError, EmailDeliveryError) as exc:
            db.rollback()
            raise HTTPException(status_code=503, detail=str(exc))
        raise HTTPException(status_code=403, detail="EMAIL_NOT_VERIFIED")

    return _build_auth_response(db, user)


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
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Session = Depends(get_db)):
    email = payload.email.lower().strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user:
        raise HTTPException(status_code=404, detail="No account found with this email.")

    reset_token = secrets.token_urlsafe(24)
    user.reset_token = reset_token
    origin = request.headers.get("origin") or settings.FRONTEND_URL

    try:
        send_password_reset_email(user.email, user.full_name, reset_token, frontend_base_url=origin)
    except EmailNotConfiguredError as exc:
        db.rollback()
        raise HTTPException(status_code=503, detail=str(exc))
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(status_code=502, detail=str(exc))

    db.commit()
    return {
        "message": f"Password reset link sent to {user.email}. Please check your inbox.",
    }


@router.post("/auth/reset-password")
def reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    user = db.query(Profile).filter(Profile.reset_token == payload.token).first()
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired password reset token.")
    user.password_hash = hash_password(payload.new_password)
    user.reset_token = None
    user.email_verified = True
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


def _resolve_backend_base(request: Request) -> str:
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}".rstrip("/")


def _safe_frontend_origin(origin: str | None) -> str:
    if origin:
        cleaned = origin.strip().rstrip("/")
        if cleaned in settings.cors_origin_list:
            return cleaned
    return settings.FRONTEND_URL.rstrip("/")


@router.get("/auth/google/status")
def google_oauth_status():
    return {"google_oauth_configured": settings.is_google_oauth_configured}


@router.get("/auth/google/login")
def google_oauth_login(request: Request, origin: str | None = None):
    if not settings.is_google_oauth_configured:
        raise HTTPException(
            status_code=503,
            detail="Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env or Render Environment.",
        )
    redirect_uri = f"{_resolve_backend_base(request)}/api/auth/google/callback"
    frontend_origin = _safe_frontend_origin(origin)
    params = urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID.strip(),
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "access_type": "offline",
            "prompt": "select_account",
            "state": frontend_origin,
        }
    )
    return RedirectResponse(url=f"https://accounts.google.com/o/oauth2/v2/auth?{params}")


@router.get("/auth/google/callback")
async def google_oauth_callback(
    request: Request,
    code: str | None = None,
    state: str | None = None,
    error: str | None = None,
    db: Session = Depends(get_db),
):
    frontend_origin = _safe_frontend_origin(state)
    if error or not code:
        return RedirectResponse(url=f"{frontend_origin}/login?google_error={error or 'cancelled'}")
    if not settings.is_google_oauth_configured:
        return RedirectResponse(url=f"{frontend_origin}/login?google_error=not_configured")

    redirect_uri = f"{_resolve_backend_base(request)}/api/auth/google/callback"
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            token_resp = await client.post(
                "https://oauth2.googleapis.com/token",
                data={
                    "code": code,
                    "client_id": settings.GOOGLE_CLIENT_ID.strip(),
                    "client_secret": settings.GOOGLE_CLIENT_SECRET.strip(),
                    "redirect_uri": redirect_uri,
                    "grant_type": "authorization_code",
                },
            )
            token_resp.raise_for_status()
            access_token = token_resp.json().get("access_token")
            if not access_token:
                return RedirectResponse(url=f"{frontend_origin}/login?google_error=token_missing")

            info_resp = await client.get(
                "https://www.googleapis.com/oauth2/v3/userinfo",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            info_resp.raise_for_status()
            info = info_resp.json()
    except Exception:
        return RedirectResponse(url=f"{frontend_origin}/login?google_error=oauth_failed")

    email = (info.get("email") or "").lower().strip()
    if not email:
        return RedirectResponse(url=f"{frontend_origin}/login?google_error=no_email")

    full_name = (info.get("name") or email.split("@")[0]).strip()
    user = db.query(Profile).filter(Profile.email == email).first()
    if not user:
        user = Profile(
            id=str(uuid.uuid4()),
            email=email,
            full_name=full_name,
            password_hash=hash_password(secrets.token_urlsafe(24)),
            role="owner",
            email_verified=True,
        )
        db.add(user)
    else:
        user.email_verified = True
        if not user.full_name:
            user.full_name = full_name
    db.commit()
    db.refresh(user)

    auth_res = _build_auth_response(db, user)
    qs = urlencode({"google_token": auth_res.access_token, "workspace_id": auth_res.workspace_id})
    return RedirectResponse(url=f"{frontend_origin}/login?{qs}")
