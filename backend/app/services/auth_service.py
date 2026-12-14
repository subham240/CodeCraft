from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import (
    create_access_token,
    decode_access_token,
    generate_reset_token,
    hash_password,
    hash_token_value,
    verify_password,
)
from app.models.analysis import ActivityLog, UserSettings
from app.models.user import PasswordResetToken, RevokedToken, User
from app.schemas.auth import (
    AuthResponse,
    ChangePasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    RegisterRequest,
    ResetPasswordRequest,
    UpdateProfileRequest,
    UserResponse,
)


def register_user(db: Session, payload: RegisterRequest) -> AuthResponse:
    email = payload.email.lower().strip()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        full_name=payload.full_name.strip(),
        email=email,
        hashed_password=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.flush()

    settings = get_settings()
    db.add(
        UserSettings(
            user_id=user.id,
            theme="dark",
            auto_indexing=True,
            retrieval_top_k=settings.RETRIEVAL_TOP_K,
            nvidia_temperature=settings.NVIDIA_TEMPERATURE,
            nvidia_max_tokens=settings.NVIDIA_MAX_TOKENS,
            nvidia_enable_thinking=settings.NVIDIA_ENABLE_THINKING,
            max_repo_size_mb=settings.MAX_REPO_SIZE_MB,
            max_repo_files=settings.MAX_REPO_FILES,
        )
    )
    db.add(
        ActivityLog(
            user_id=user.id,
            event_type="auth",
            title="Account created",
            detail=f"Registered CodeCraft workspace for {email}",
            status="success",
        )
    )
    db.commit()
    db.refresh(user)

    token, _jti, expires_at = create_access_token(user.id, user.email)
    return AuthResponse(
        access_token=token,
        expires_at=expires_at,
        user=UserResponse.model_validate(user),
    )


def login_user(db: Session, payload: LoginRequest) -> AuthResponse:
    email = payload.email.lower().strip()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been disabled.",
        )

    token, _jti, expires_at = create_access_token(user.id, user.email)
    return AuthResponse(
        access_token=token,
        expires_at=expires_at,
        user=UserResponse.model_validate(user),
    )


def logout_user(db: Session, token: str) -> None:
    payload = decode_access_token(token)
    jti = payload.get("jti")
    exp_ts = payload.get("exp")
    if jti and exp_ts:
        exists = db.query(RevokedToken).filter(RevokedToken.jti == jti).first()
        if not exists:
            db.add(
                RevokedToken(
                    jti=jti,
                    expires_at=datetime.fromtimestamp(exp_ts, tz=timezone.utc),
                )
            )
            db.commit()


def create_password_reset(db: Session, email: str) -> ForgotPasswordResponse:
    settings = get_settings()
    user = db.query(User).filter(User.email == email.lower().strip()).first()
    if not user:
        return ForgotPasswordResponse(
            message="If an account matches that email, a password recovery token has been generated."
        )

    raw_token = generate_reset_token()
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=30)
    db.add(
        PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token_value(raw_token),
            expires_at=expires_at,
            used=False,
        )
    )
    db.commit()

    return ForgotPasswordResponse(
        message="Password recovery token generated (valid for 30 minutes).",
        dev_reset_token=raw_token if settings.APP_ENV == "development" else None,
    )


def reset_password_with_token(db: Session, payload: ResetPasswordRequest) -> None:
    token_hash = hash_token_value(payload.token.strip())
    record = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == token_hash).first()
    if not record or record.used:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or already used password reset token.",
        )

    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Password reset token has expired.",
        )

    user = db.query(User).filter(User.id == record.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.hashed_password = hash_password(payload.new_password)
    record.used = True
    db.commit()


def update_profile(db: Session, user: User, payload: UpdateProfileRequest) -> UserResponse:
    user.full_name = payload.full_name.strip()
    db.commit()
    db.refresh(user)
    return UserResponse.model_validate(user)


def change_password(db: Session, user: User, payload: ChangePasswordRequest) -> None:
    if not verify_password(payload.current_password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )
    user.hashed_password = hash_password(payload.new_password)
    db.commit()
