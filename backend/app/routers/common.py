"""Справочники, жалобы и статистика."""
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import (
    Category, Complaint, District, Donation, Event, EventParticipant, Expense, ModerationHistory, Problem,
    OrganizerRequest, ProblemComment, Payout, User,
)
from ..notify import admin_ids, notify
from ..schemas import (
    CategoryOut, ComplaintIn, ComplaintOut, DistrictOut, OrganizerRequestIn, OrganizerRequestOut, ShortUser,
)
from ..security import get_current_user, require_roles

router = APIRouter(prefix="/api", tags=["Справочники и статистика"])


@router.get("/districts", response_model=list[DistrictOut])
def districts(db: Session = Depends(get_db)):
    return db.scalars(select(District).order_by(District.name)).all()


@router.get("/categories", response_model=list[CategoryOut])
def categories(db: Session = Depends(get_db)):
    return db.scalars(select(Category).order_by(Category.id)).all()


@router.get("/users/executors", response_model=list[ShortUser])
def executors(db: Session = Depends(get_db), _: User = Depends(require_roles("organizer", "admin"))):
    return db.scalars(select(User).where(User.role == "executor", User.is_active.is_(True)).order_by(User.name)).all()


# ---------- Заявки на роль организатора ----------

def organizer_request_out(db: Session, r: OrganizerRequest) -> OrganizerRequestOut:
    out = OrganizerRequestOut.model_validate(r)
    by = dict(db.execute(select(Event.status, func.count()).where(Event.organizer_id == r.user_id)
                         .group_by(Event.status)).all())
    out.events_organized = sum(by.values())
    out.events_completed = by.get("completed", 0)
    return out


@router.get("/organizer-requests/my", response_model=OrganizerRequestOut | None, tags=["Организаторы"])
def my_organizer_request(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Последняя заявка пользователя (или null, если не подавал)."""
    r = db.scalar(select(OrganizerRequest).where(OrganizerRequest.user_id == user.id)
                  .order_by(OrganizerRequest.id.desc()).limit(1))
    return organizer_request_out(db, r) if r else None


@router.post("/organizer-requests", response_model=OrganizerRequestOut, status_code=201, tags=["Организаторы"])
def create_organizer_request(data: OrganizerRequestIn, db: Session = Depends(get_db),
                             user: User = Depends(get_current_user)):
    if user.role != "user":
        raise HTTPException(400, "Заявку подаёт житель — у вас уже другая роль")
    if db.scalar(select(OrganizerRequest).where(OrganizerRequest.user_id == user.id,
                                                OrganizerRequest.status == "pending")):
        raise HTTPException(400, "Заявка уже на рассмотрении")
    r = OrganizerRequest(user_id=user.id, phone=data.phone.strip(), about=data.about.strip())
    db.add(r)
    db.flush()
    notify(db, admin_ids(db), "organizer_request", "Заявка на роль организатора",
           f"{user.name}: {data.about[:200]}", "/admin")
    db.commit()
    db.refresh(r)
    return organizer_request_out(db, r)


# ---------- Жалобы ----------

TARGETS = {"problem": Problem, "event": Event, "comment": ProblemComment}


@router.post("/complaints", response_model=ComplaintOut, status_code=201, tags=["Жалобы"])
def create_complaint(data: ComplaintIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if not db.get(TARGETS[data.target_type], data.target_id):
        raise HTTPException(404, "Объект жалобы не найден")
    c = Complaint(user_id=user.id, target_type=data.target_type, target_id=data.target_id, text=data.text)
    db.add(c)
    db.flush()
    notify(db, admin_ids(db), "complaint", "Новая жалоба", data.text[:200], "/admin")
    db.commit()
    db.refresh(c)
    return c


# ---------- Статистика (FR-06, FR-22) ----------

@router.get("/stats/districts")
def district_stats(db: Session = Depends(get_db)):
    """FR-06: показатели по каждому району Бишкека."""
    counts = db.execute(select(Problem.district_id, Problem.status, func.count()).group_by(Problem.district_id, Problem.status)).all()
    events = dict(db.execute(
        select(Problem.district_id, func.count(Event.id)).join(Event, Event.problem_id == Problem.id)
        .where(Event.status.in_(("planned", "fundraising", "funded"))).group_by(Problem.district_id)
    ).all())
    result = []
    for d in db.scalars(select(District).order_by(District.name)):
        by = {s: n for did, s, n in counts if did == d.id}
        result.append({
            "district_id": d.id, "name": d.name,
            "new": by.get("pending", 0),
            "on_check": by.get("extra_check", 0) + by.get("needs_info", 0),
            "confirmed": by.get("confirmed", 0) + by.get("planned", 0),
            "in_progress": by.get("in_progress", 0),
            "resolved": by.get("resolved", 0),
            "rejected": by.get("rejected", 0) + by.get("duplicate", 0),
            "events_planned": events.get(d.id, 0),
        })
    return result


def _num(v) -> float:
    return float(v or 0)


@router.get("/stats/summary")
def summary(db: Session = Depends(get_db)):
    """FR-22: сводная статистика по проблемам, мероприятиям и финансам."""
    by_status = dict(db.execute(select(Problem.status, func.count()).group_by(Problem.status)).all())
    by_cat = db.execute(select(Category.name, Category.color, func.count(Problem.id))
                        .join(Problem, isouter=True).group_by(Category.name, Category.color).order_by(func.count(Problem.id).desc())).all()
    decisions = dict(db.execute(select(ModerationHistory.new_status, func.count())
                                .where(ModerationHistory.moderator_id.is_not(None))
                                .group_by(ModerationHistory.new_status)).all())
    ev_type = dict(db.execute(select(Event.type, func.count()).group_by(Event.type)).all())
    ev_status = dict(db.execute(select(Event.status, func.count()).group_by(Event.status)).all())
    by_month = db.execute(
        select(func.to_char(Problem.created_at, "YYYY-MM").label("m"), func.count()).group_by("m").order_by("m")
    ).all()
    return {
        "problems_total": sum(by_status.values()),
        "by_status": by_status,
        "by_category": [{"name": n, "color": c, "count": k} for n, c, k in by_cat],
        "by_month": [{"month": m, "count": k} for m, k in by_month],
        "moderation": {"confirmed": decisions.get("confirmed", 0), "rejected": decisions.get("rejected", 0),
                       "duplicate": decisions.get("duplicate", 0)},
        "resolved_total": by_status.get("resolved", 0),
        "events_total": sum(ev_type.values()),
        "events_by_type": ev_type,
        "events_by_status": ev_status,
        "events_completed": ev_status.get("completed", 0),
        "participants_total": db.scalar(select(func.count()).select_from(EventParticipant).where(EventParticipant.status != "cancelled")) or 0,
        "attended_total": db.scalar(select(func.count()).select_from(EventParticipant).where(EventParticipant.status == "attended")) or 0,
        "users_total": db.scalar(select(func.count()).select_from(User)) or 0,
        "funds_raised": _num(db.scalar(select(func.sum(Donation.amount)).where(Donation.status == "confirmed"))),
        "donations_count": db.scalar(select(func.count()).select_from(Donation).where(Donation.status == "confirmed")) or 0,
        "expenses_total": _num(db.scalar(select(func.sum(Expense.amount)))),
        "payouts_total": _num(db.scalar(select(func.sum(Payout.amount)).where(Payout.status == "paid"))),
    }
