import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..mailer import send_email
from ..models import AuditLog, PasswordResetToken, User
from ..schemas import (
    ForgotIn, LoginIn, PasswordChangeIn, ProfileIn, RegisterIn, ResetIn, TokenOut, UserOut,
)
from ..security import create_token, get_current_user, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["Авторизация"])


def user_out(u: User) -> UserOut:
    out = UserOut.model_validate(u)
    out.district_ids = [d.id for d in u.districts]
    return out


def token_for(u: User) -> TokenOut:
    return TokenOut(access_token=create_token(u.id), user=user_out(u))


@router.post("/register", response_model=TokenOut, status_code=201)
def register(data: RegisterIn, db: Session = Depends(get_db)):
    email = data.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(400, "Пользователь с такой почтой уже зарегистрирован")
    u = User(name=data.name.strip(), email=email, password_hash=hash_password(data.password))
    db.add(u)
    db.flush()
    db.add(AuditLog(user_id=u.id, action="register", entity="user", entity_id=u.id))
    db.commit()
    return token_for(u)


def _authenticate(db: Session, email: str, password: str) -> User:
    u = db.scalar(select(User).where(User.email == email.lower()))
    if not u or not verify_password(password, u.password_hash):
        raise HTTPException(401, "Неверная почта или пароль")
    if not u.is_active:
        raise HTTPException(403, "Аккаунт заблокирован")
    return u


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    return token_for(_authenticate(db, data.email, data.password))


@router.post("/token", include_in_schema=False)
def token(form: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    """Для кнопки Authorize в Swagger UI."""
    return {"access_token": create_token(_authenticate(db, form.username, form.password).id), "token_type": "bearer"}


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user_out(user)


@router.patch("/me", response_model=UserOut)
def update_me(data: ProfileIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """NFR-09: управление персональными данными и уведомлениями."""
    user.name = data.name.strip()
    user.phone = data.phone
    user.email_notifications = data.email_notifications
    db.commit()
    return user_out(user)


@router.post("/change-password")
def change_password(data: PasswordChangeIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not verify_password(data.old_password, user.password_hash):
        raise HTTPException(400, "Текущий пароль указан неверно")
    user.password_hash = hash_password(data.new_password)
    db.add(AuditLog(user_id=user.id, action="change_password", entity="user", entity_id=user.id))
    db.commit()
    return {"ok": True}


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@router.post("/forgot-password")
def forgot_password(data: ForgotIn, db: Session = Depends(get_db)):
    """FR-01: восстановление пароля. Ответ одинаковый, чтобы не раскрывать, есть ли такая почта."""
    u = db.scalar(select(User).where(User.email == data.email.lower()))
    if u and u.is_active:
        token = secrets.token_urlsafe(32)
        db.add(PasswordResetToken(user_id=u.id, token_hash=_token_hash(token),
                                  expires_at=datetime.now(timezone.utc) + timedelta(minutes=settings.password_reset_minutes)))
        db.commit()
        send_email(u.email, "EcoSpot: восстановление пароля",
                   f"Здравствуйте, {u.name}!\n\nЧтобы задать новый пароль, перейдите по ссылке:\n"
                   f"{settings.frontend_url}/reset-password?token={token}\n\n"
                   f"Ссылка действует {settings.password_reset_minutes} минут. Если вы не запрашивали восстановление, проигнорируйте письмо.")
    return {"ok": True, "message": "Если такой аккаунт существует, на почту отправлена ссылка для восстановления"}


@router.post("/reset-password", response_model=TokenOut)
def reset_password(data: ResetIn, db: Session = Depends(get_db)):
    t = db.scalar(select(PasswordResetToken).where(PasswordResetToken.token_hash == _token_hash(data.token)))
    if not t or t.used or t.expires_at < datetime.now(timezone.utc):
        raise HTTPException(400, "Ссылка недействительна или устарела")
    u = db.get(User, t.user_id)
    u.password_hash = hash_password(data.password)
    t.used = True
    db.add(AuditLog(user_id=u.id, action="reset_password", entity="user", entity_id=u.id))
    db.commit()
    return token_for(u)
