"""Внутренняя система уведомлений + дублирование на e-mail (FR-09)."""
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .config import settings
from .mailer import send_email
from .models import ModeratorDistrict, Notification, Problem, Subscription, User

STATUS_RU = {
    "pending": "Ожидает проверки",
    "extra_check": "На дополнительной проверке",
    "needs_info": "Нужны уточнения от автора",
    "confirmed": "Подтверждена",
    "planned": "Запланирована к устранению",
    "in_progress": "В процессе устранения",
    "resolved": "Устранена",
    "rejected": "Отклонена",
    "duplicate": "Дубликат",
}


def notify(db: Session, user_ids, type_: str, title: str, body: str = "", link: str | None = None) -> None:
    ids = set(user_ids)
    if not ids:
        return
    for uid in ids:
        db.add(Notification(user_id=uid, type=type_, title=title, body=body, link=link))
    # копия на почту тем, кто не отключил e-mail уведомления
    recipients = db.scalars(select(User).where(User.id.in_(ids), User.email_notifications.is_(True), User.is_active.is_(True)))
    for u in recipients:
        text = body + (f"\n\nПодробнее: {settings.frontend_url}{link}" if link else "")
        text += "\n\nОтключить письма можно в личном кабинете EcoSpot."
        send_email(u.email, f"EcoSpot: {title}", text)


def notify_new_problem(db: Session, p: Problem) -> None:
    """UC-01: модераторам района + подписчикам района/категории.
    Непроверенное сообщение не подаётся как факт."""
    link = f"/problems/{p.id}"
    info = (f"Район: {p.district.name}. Категория: {p.category.name}. "
            f"Дата: {p.created_at:%d.%m.%Y}. Статус: {STATUS_RU[p.status]}.")

    mods = set(db.scalars(select(ModeratorDistrict.user_id).where(ModeratorDistrict.district_id == p.district_id)))
    mods |= set(db.scalars(select(User.id).where(User.role == "admin")))
    notify(db, mods - {p.author_id}, "moderation_needed", f"Новое сообщение на проверку: {p.title}", info, link)

    subs = set(db.scalars(
        select(Subscription.user_id).where(or_(
            Subscription.district_id == p.district_id,
            Subscription.category_id == p.category_id,
        ))
    ))
    notify(db, subs - mods - {p.author_id}, "new_problem",
           f"Новое сообщение (ещё не проверено): {p.title}",
           info + " Сообщение пока не подтверждено модератором.", link)


def notify_moderation_result(db: Session, p: Problem, comment: str) -> None:
    text = f"Статус вашего сообщения «{p.title}»: {STATUS_RU[p.status]}."
    if comment:
        text += f" Комментарий модератора: {comment}"
    notify(db, [p.author_id], "moderation_result", f"Результат проверки: {STATUS_RU[p.status]}", text, f"/problems/{p.id}")


def notify_problem_updated(db: Session, p: Problem) -> None:
    """Автор дополнил сообщение по запросу модератора — сообщение снова в очереди."""
    mods = set(db.scalars(select(ModeratorDistrict.user_id).where(ModeratorDistrict.district_id == p.district_id)))
    mods |= set(db.scalars(select(User.id).where(User.role == "admin")))
    notify(db, mods - {p.author_id}, "moderation_needed", f"Автор дополнил сообщение: {p.title}",
           "Сведения уточнены, сообщение снова ожидает проверки.", f"/problems/{p.id}")


def admin_ids(db: Session) -> list[int]:
    return list(db.scalars(select(User.id).where(User.role == "admin", User.is_active.is_(True))))
