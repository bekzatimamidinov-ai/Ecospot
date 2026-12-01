from datetime import datetime, timezone

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import finance
from ..db import get_db
from ..models import AuditLog, Donation, EstimateItem, Event, EventParticipant, EventPhoto, Payout, Problem, User
from ..notify import admin_ids, notify
from ..schemas import EventIn, EventOut, EventStatusIn, ParticipantOut, ReviewIn
from ..security import get_current_user, get_current_user_optional, require_roles
from ..uploads import save_upload

router = APIRouter(prefix="/api/events", tags=["Мероприятия"])

# Связь статуса мероприятия со статусом проблемы (UC-03: «Система обновляет статус проблемы»)
PROBLEM_STATUS_BY_EVENT = {"planned": "planned", "fundraising": "planned", "in_progress": "in_progress", "completed": "resolved"}

# Допустимые ручные переходы статусов (раздел 8.2 ТЗ).
# fundraising → funded выполняется автоматически при достижении суммы.
VOLUNTEER_TRANSITIONS = {
    "draft": {"planned", "cancelled"},
    "planned": {"in_progress", "cancelled"},
    "in_progress": {"awaiting_review", "completed", "cancelled"},
    "awaiting_review": {"completed", "in_progress"},
}
FUNDED_TRANSITIONS = {
    "draft": {"awaiting_approval", "cancelled"},
    "fundraising": {"cancelled"},
    "funded": {"in_progress", "cancelled"},
    "in_progress": {"awaiting_review", "cancelled"},
    "awaiting_review": {"completed", "in_progress"},
}
REGISTRATION_OPEN = ("planned", "fundraising", "funded")


def active_count(db: Session, eid: int) -> int:
    return db.scalar(select(func.count()).select_from(EventParticipant).where(
        EventParticipant.event_id == eid, EventParticipant.status != "cancelled")) or 0


def to_out(db: Session, e: Event, user: User | None) -> EventOut:
    out = EventOut.model_validate(e)
    out.problem_title = e.problem.title
    out.participants_count = active_count(db, e.id)
    if e.type == "funded":
        out.collected = float(finance.collected(db, e.id))
    now = datetime.now(timezone.utc)
    out.is_past = e.starts_at <= now and e.status in REGISTRATION_OPEN
    out.fundraising_expired = (e.status == "fundraising" and e.fundraising_deadline is not None
                               and e.fundraising_deadline < now.date())
    if user:
        out.registered_by_me = db.scalar(select(EventParticipant).where(
            EventParticipant.event_id == e.id, EventParticipant.user_id == user.id,
            EventParticipant.status != "cancelled")) is not None
    return out


def get_event(db: Session, eid: int) -> Event:
    e = db.get(Event, eid)
    if not e:
        raise HTTPException(404, "Мероприятие не найдено")
    return e


def require_organizer(e: Event, user: User) -> None:
    if user.id != e.organizer_id and user.role != "admin":
        raise HTTPException(403, "Действие доступно только организатору мероприятия")


def participant_ids(e: Event) -> list[int]:
    return [p.user_id for p in e.participants if p.status != "cancelled"]


def sponsor_ids(db: Session, eid: int) -> list[int]:
    return list(db.scalars(select(Donation.sponsor_id).where(Donation.event_id == eid, Donation.status == "confirmed")))


def is_visible(e: Event, user: User | None) -> bool:
    """Черновики и мероприятия на согласовании видят только организатор и администратор."""
    if e.status not in ("draft", "awaiting_approval"):
        return True
    return bool(user and (user.id == e.organizer_id or user.role == "admin"))


@router.get("", response_model=list[EventOut])
def list_events(db: Session = Depends(get_db), user: User | None = Depends(get_current_user_optional),
                type: str | None = None, status: list[str] | None = Query(None),
                district_id: int | None = None, upcoming: bool = False, mine: bool = False, q: str | None = None):
    stmt = select(Event).join(Problem)
    if type:
        stmt = stmt.where(Event.type == type)
    if mine and user:
        stmt = stmt.where(Event.organizer_id == user.id)
    elif status:
        stmt = stmt.where(Event.status.in_(status))
    else:
        stmt = stmt.where(Event.status.notin_(("draft", "awaiting_approval")))
    if district_id:
        stmt = stmt.where(Problem.district_id == district_id)
    if q:
        stmt = stmt.where(Event.title.ilike(f"%{q}%") | Event.address.ilike(f"%{q}%"))
    if upcoming:
        stmt = stmt.where(Event.starts_at >= datetime.now(timezone.utc), Event.status.in_(REGISTRATION_OPEN))
    rows = [e for e in db.scalars(stmt.order_by(Event.starts_at)).all() if is_visible(e, user)]
    return [to_out(db, e, user) for e in rows]


@router.get("/participating", response_model=list[EventOut])
def participating(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    rows = db.scalars(select(Event).join(EventParticipant).where(
        EventParticipant.user_id == user.id, EventParticipant.status != "cancelled")).all()
    return [to_out(db, e, user) for e in rows]


def check_dates(data: EventIn, check_start: bool = True) -> None:
    """Дата мероприятия — в будущем; срок сбора — не раньше сегодня и не позже дня мероприятия."""
    now = datetime.now(timezone.utc)
    starts = data.starts_at if data.starts_at.tzinfo else data.starts_at.replace(tzinfo=timezone.utc)
    if check_start and starts <= now:
        raise HTTPException(400, "Дата и время мероприятия должны быть в будущем")
    d = data.fundraising_deadline
    if data.type == "funded" and d:
        if d < now.date():
            raise HTTPException(400, "Срок сбора средств уже прошёл")
        if d > starts.date():
            raise HTTPException(400, "Сбор средств должен закончиться не позже дня мероприятия")


@router.post("", response_model=EventOut, status_code=201)
def create_event(data: EventIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Субботник может провести любой житель. Сбор средств — только проверенный организатор."""
    if data.type == "funded" and user.role not in ("organizer", "admin"):
        raise HTTPException(403, "Сбор средств могут открывать только проверенные организаторы — подайте заявку в профиле")
    p = db.get(Problem, data.problem_id)
    if not p or p.status not in ("confirmed", "planned", "in_progress"):
        raise HTTPException(400, "Мероприятие можно создать только для подтверждённой проблемы")
    check_dates(data)
    e = Event(**data.model_dump(exclude={"lat", "lng", "estimate"}), lat=data.lat or p.lat, lng=data.lng or p.lng,
              organizer_id=user.id)
    if data.type == "funded":
        # FR-12: смета обязательна, сумма = итог сметы; затем согласование администратором
        if not data.estimate:
            raise HTTPException(400, "Для финансируемого мероприятия нужна смета")
        if not data.fundraising_deadline:
            raise HTTPException(400, "Укажите срок сбора средств")
        e.estimate = [EstimateItem(kind=i.kind, title=i.title, planned_amount=i.amount) for i in data.estimate]
        e.goal_amount = sum(i.amount for i in data.estimate)
        e.status = "awaiting_approval"
    else:
        e.status = "planned"
    db.add(e)
    db.flush()
    if data.type == "volunteer" and p.status == "confirmed":
        p.status = "planned"
    if e.status == "awaiting_approval":
        notify(db, admin_ids(db), "event_approval", f"Смета на согласование: «{e.title}»",
               f"Сумма: {e.goal_amount} сом", f"/events/{e.id}")
    db.add(AuditLog(user_id=user.id, action="create", entity="event", entity_id=e.id, details={"type": e.type}))
    db.commit()
    db.refresh(e)
    return to_out(db, e, user)


@router.get("/{eid}", response_model=EventOut)
def event_detail(eid: int, db: Session = Depends(get_db), user: User | None = Depends(get_current_user_optional)):
    e = get_event(db, eid)
    if not is_visible(e, user):
        raise HTTPException(404, "Мероприятие не найдено")
    return to_out(db, e, user)


@router.post("/{eid}/approve", response_model=EventOut, tags=["Администрирование"])
def approve_event(eid: int, data: ReviewIn, db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    """Утверждение сметы финансируемого мероприятия и открытие сбора средств."""
    e = get_event(db, eid)
    if e.status != "awaiting_approval":
        raise HTTPException(400, "Мероприятие не ожидает согласования")
    e.review_comment = data.comment or None
    if data.approve:
        for item in e.estimate:
            item.approved_amount = item.planned_amount
        e.status = "fundraising"
        if e.problem.status == "confirmed":
            e.problem.status = "planned"
        notify(db, [e.organizer_id], "event_approved", f"Смета утверждена: «{e.title}»",
               "Сбор средств открыт.", f"/events/{e.id}")
    else:
        e.status = "draft"
        notify(db, [e.organizer_id], "event_rejected", f"Смета отклонена: «{e.title}»",
               f"Комментарий: {data.comment}", f"/events/{e.id}")
    db.add(AuditLog(user_id=user.id, action="approve" if data.approve else "reject", entity="event", entity_id=e.id))
    db.commit()
    return to_out(db, e, user)


@router.get("/{eid}/participants", response_model=list[ParticipantOut])
def participants(eid: int, db: Session = Depends(get_db)):
    return [p for p in get_event(db, eid).participants if p.status != "cancelled"]


@router.post("/{eid}/register", response_model=EventOut)
def register(eid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """FR-17: запись с ограничением по максимуму участников."""
    e = get_event(db, eid)
    if e.status not in REGISTRATION_OPEN:
        raise HTTPException(400, "Регистрация на это мероприятие закрыта")
    if e.starts_at <= datetime.now(timezone.utc):
        raise HTTPException(400, "Мероприятие уже началось — запись закрыта")
    if user.id == e.organizer_id:
        raise HTTPException(400, "Организатор не записывается на своё мероприятие — он уже его ведёт")
    rec = db.scalar(select(EventParticipant).where(EventParticipant.event_id == eid, EventParticipant.user_id == user.id))
    if rec and rec.status != "cancelled":
        raise HTTPException(400, "Вы уже записаны")
    if active_count(db, eid) >= e.max_participants:
        raise HTTPException(400, "Достигнуто максимальное число участников")
    if rec:
        rec.status = "registered"
        rec.registered_at = datetime.now(timezone.utc)
    else:
        db.add(EventParticipant(event_id=eid, user_id=user.id))
    notify(db, [user.id], "event_registered", f"Вы записаны на «{e.title}»",
           f"Дата: {e.starts_at:%d.%m.%Y %H:%M}. Место: {e.address}", f"/events/{e.id}")
    db.commit()
    return to_out(db, e, user)


@router.post("/{eid}/cancel", response_model=EventOut)
def cancel(eid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    e = get_event(db, eid)
    rec = db.scalar(select(EventParticipant).where(EventParticipant.event_id == eid, EventParticipant.user_id == user.id))
    if not rec or rec.status == "cancelled":
        raise HTTPException(400, "Вы не записаны на это мероприятие")
    rec.status = "cancelled"
    db.commit()
    return to_out(db, e, user)


@router.post("/{eid}/attendance/{participant_id}", response_model=ParticipantOut)
def mark_attended(eid: int, participant_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """FR-11: учёт фактического участия."""
    e = get_event(db, eid)
    require_organizer(e, user)
    rec = db.get(EventParticipant, participant_id)
    if not rec or rec.event_id != eid:
        raise HTTPException(404, "Участник не найден")
    rec.status = "attended"
    db.commit()
    return rec


@router.patch("/{eid}", response_model=EventOut)
def update_event(eid: int, data: EventIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Изменение даты/места → уведомление участникам (FR-11)."""
    e = get_event(db, eid)
    require_organizer(e, user)
    if e.status in ("completed", "cancelled"):
        raise HTTPException(400, "Завершённое или отменённое мероприятие изменить нельзя")
    changed = e.starts_at != data.starts_at or e.address != data.address
    deadline_changed = data.fundraising_deadline is not None and data.fundraising_deadline != e.fundraising_deadline
    check_dates(data.model_copy(update={"type": e.type, "fundraising_deadline": data.fundraising_deadline if deadline_changed else None}),
                check_start=e.starts_at != data.starts_at)
    registered = sum(1 for p in e.participants if p.status != "cancelled")
    if data.max_participants < registered:
        raise HTTPException(400, f"Уже записано {registered} участников — лимит не может быть меньше")
    for k in ("title", "description", "address", "starts_at", "works", "max_participants", "planned_result"):
        setattr(e, k, getattr(data, k))
    if data.lat and data.lng:
        e.lat, e.lng = data.lat, data.lng
    # смету можно менять только до утверждения
    if e.type == "funded" and e.status == "draft" and data.estimate:
        e.estimate = [EstimateItem(kind=i.kind, title=i.title, planned_amount=i.amount) for i in data.estimate]
        e.goal_amount = sum(i.amount for i in data.estimate)
        e.fundraising_deadline = data.fundraising_deadline or e.fundraising_deadline
    elif e.type == "funded" and e.status == "fundraising" and deadline_changed:
        e.fundraising_deadline = data.fundraising_deadline  # продление сбора
    if changed:
        notify(db, participant_ids(e) + sponsor_ids(db, e.id), "event_changed", f"Изменения в мероприятии «{e.title}»",
               f"Новая дата: {e.starts_at:%d.%m.%Y %H:%M}. Место: {e.address}", f"/events/{e.id}")
    db.commit()
    return to_out(db, e, user)


def refund_all(db: Session, e: Event) -> int:
    """При отмене финансируемого мероприятия подтверждённые взносы возвращаются спонсорам."""
    rows = db.scalars(select(Donation).where(Donation.event_id == e.id, Donation.status == "confirmed")).all()
    for d in rows:
        d.status = "refunded"
    if rows:
        notify(db, [d.sponsor_id for d in rows], "donation_refunded", f"Возврат средств: «{e.title}»",
               "Мероприятие отменено, ваш взнос возвращён через платёжный сервис.", f"/events/{e.id}")
    return len(rows)


@router.post("/{eid}/status", response_model=EventOut)
def change_status(eid: int, data: EventStatusIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """FR-18: смена статуса мероприятия и синхронизация статуса проблемы."""
    e = get_event(db, eid)
    require_organizer(e, user)
    transitions = FUNDED_TRANSITIONS if e.type == "funded" else VOLUNTEER_TRANSITIONS
    if data.status not in transitions.get(e.status, set()):
        raise HTTPException(400, f"Недопустимый переход {e.status} → {data.status}")
    if data.status == "cancelled" and e.type == "funded":
        paid = db.scalar(select(func.count()).select_from(Payout).where(Payout.event_id == e.id, Payout.status.in_(("initiated", "paid"))))
        if paid:
            raise HTTPException(400, "Нельзя отменить: исполнителю уже выплачены средства")
        refund_all(db, e)
    if data.status == "completed":
        if not (data.result_report or e.result_report):
            raise HTTPException(400, "Для завершения нужен отчёт о результате")
        if e.type == "funded":
            open_payouts = db.scalar(select(func.count()).select_from(Payout).where(
                Payout.event_id == e.id, Payout.status.in_(("awaiting_review", "awaiting_payout", "initiated"))))
            if open_payouts:
                raise HTTPException(400, "Сначала завершите проверку и выплаты исполнителям")
        e.completed_at = datetime.now(timezone.utc)
    if data.result_report:
        e.result_report = data.result_report
    e.status = data.status
    if data.status in PROBLEM_STATUS_BY_EVENT:
        e.problem.status = PROBLEM_STATUS_BY_EVENT[data.status]
    if data.status == "cancelled" and e.problem.status == "planned":
        e.problem.status = "confirmed"
    notify(db, participant_ids(e) + sponsor_ids(db, e.id), "event_status", f"Мероприятие «{e.title}»: статус обновлён",
           e.result_report or "", f"/events/{e.id}")
    db.add(AuditLog(user_id=user.id, action=f"event_status:{data.status}", entity="event", entity_id=e.id))
    db.commit()
    return to_out(db, e, user)


@router.post("/{eid}/photos", response_model=EventOut)
async def upload_event_photos(eid: int, kind: str = Form("after"), files: list[UploadFile] = File(...),
                              db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """FR-11, FR-18: фото «до» и «после», подтверждающие документы."""
    e = get_event(db, eid)
    is_executor = db.scalar(select(Payout).where(Payout.event_id == e.id, Payout.executor_id == user.id)) is not None
    if not (user.id == e.organizer_id or user.role == "admin" or is_executor):
        raise HTTPException(403, "Загружать фото может организатор или исполнитель")
    if kind not in ("before", "after", "document"):
        raise HTTPException(400, "Неизвестный тип фото")
    for f in files[:10]:
        db.add(EventPhoto(event_id=e.id, kind=kind, url=await save_upload(f, allow_documents=kind == "document")))
    db.commit()
    db.refresh(e)
    return to_out(db, e, user)
