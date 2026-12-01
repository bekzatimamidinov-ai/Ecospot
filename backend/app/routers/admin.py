"""Административная панель (FR-21)."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import finance
from ..db import get_db
from ..models import (
    ROLES, AuditLog, Category, Complaint, District, Donation, Event, FinancialReport, OrganizerRequest, Payout,
    Problem, ProblemComment, User,
)
from ..notify import notify
from ..schemas import (
    ActiveIn, AuditOut, CategoryIn, CategoryOut, ComplaintOut, ComplaintResolveIn, DistrictIn, DistrictOut,
    DonationOut, EventOut, OrganizerRequestOut, OrganizerReviewIn, PayoutOut, UserOut,
)
from ..security import require_roles
from .auth import user_out
from .common import organizer_request_out
from .events import to_out
from .funding import apply_payment_status, donation_out, payout_out

router = APIRouter(prefix="/api/admin", tags=["Администрирование"])
admin_only = require_roles("admin")


def log(db: Session, user: User, action: str, entity: str, entity_id: int | None, details: dict | None = None):
    db.add(AuditLog(user_id=user.id, action=action, entity=entity, entity_id=entity_id, details=details))


# ---------- Пользователи и роли ----------

class RoleIn(BaseModel):
    role: str
    district_ids: list[int] = []


@router.get("/users", response_model=list[UserOut])
def users(db: Session = Depends(get_db), _: User = Depends(admin_only), q: str | None = None):
    stmt = select(User).order_by(User.id)
    if q:
        stmt = stmt.where(User.name.ilike(f"%{q}%") | User.email.ilike(f"%{q}%"))
    return [user_out(u) for u in db.scalars(stmt).all()]


@router.put("/users/{uid}/role", response_model=UserOut)
def set_role(uid: int, data: RoleIn, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    """Назначение ролей и закрепление модераторов за районами (FR-06)."""
    if data.role not in ROLES:
        raise HTTPException(400, "Неизвестная роль")
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Пользователь не найден")
    if u.id == admin.id and data.role != "admin":
        raise HTTPException(400, "Нельзя снять роль администратора с самого себя")
    u.role = data.role
    u.districts = [d for d in (db.get(District, i) for i in data.district_ids) if d] if data.role == "moderator" else []
    log(db, admin, "set_role", "user", u.id, {"role": data.role, "districts": data.district_ids})
    db.commit()
    return user_out(u)


@router.put("/users/{uid}/active", response_model=UserOut)
def set_active(uid: int, data: ActiveIn, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    u = db.get(User, uid)
    if not u:
        raise HTTPException(404, "Пользователь не найден")
    if u.id == admin.id:
        raise HTTPException(400, "Нельзя заблокировать самого себя")
    u.is_active = data.is_active
    log(db, admin, "unblock" if data.is_active else "block", "user", u.id)
    db.commit()
    return user_out(u)


# ---------- Районы и категории ----------

@router.post("/districts", response_model=DistrictOut, status_code=201)
def create_district(data: DistrictIn, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    if db.scalar(select(District).where(District.name == data.name)):
        raise HTTPException(400, "Район с таким названием уже есть")
    d = District(**data.model_dump())
    db.add(d)
    db.flush()
    log(db, admin, "create", "district", d.id)
    db.commit()
    return d


@router.put("/districts/{did}", response_model=DistrictOut)
def update_district(did: int, data: DistrictIn, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    d = db.get(District, did)
    if not d:
        raise HTTPException(404, "Район не найден")
    for k, v in data.model_dump().items():
        setattr(d, k, v)
    log(db, admin, "update", "district", d.id)
    db.commit()
    return d


@router.delete("/districts/{did}", status_code=204)
def delete_district(did: int, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    d = db.get(District, did)
    if not d:
        raise HTTPException(404, "Район не найден")
    if db.scalar(select(func.count()).select_from(Problem).where(Problem.district_id == did)):
        raise HTTPException(400, "В районе есть проблемы — удалить нельзя")
    db.delete(d)
    log(db, admin, "delete", "district", did)
    db.commit()


@router.post("/categories", response_model=CategoryOut, status_code=201)
def create_category(data: CategoryIn, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    if db.scalar(select(Category).where(Category.name == data.name)):
        raise HTTPException(400, "Такая категория уже есть")
    c = Category(**data.model_dump())
    db.add(c)
    db.flush()
    log(db, admin, "create", "category", c.id)
    db.commit()
    return c


@router.put("/categories/{cid}", response_model=CategoryOut)
def update_category(cid: int, data: CategoryIn, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    c = db.get(Category, cid)
    if not c:
        raise HTTPException(404, "Категория не найдена")
    c.name, c.color = data.name, data.color
    log(db, admin, "update", "category", c.id)
    db.commit()
    return c


@router.delete("/categories/{cid}", status_code=204)
def delete_category(cid: int, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    c = db.get(Category, cid)
    if not c:
        raise HTTPException(404, "Категория не найдена")
    if db.scalar(select(func.count()).select_from(Problem).where(Problem.category_id == cid)):
        raise HTTPException(400, "Категория используется в проблемах — удалить нельзя")
    db.delete(c)
    log(db, admin, "delete", "category", cid)
    db.commit()


# ---------- Заявки на роль организатора ----------

@router.get("/organizer-requests", response_model=list[OrganizerRequestOut])
def organizer_requests(db: Session = Depends(get_db), _: User = Depends(admin_only), status: str | None = None):
    stmt = select(OrganizerRequest).order_by(OrganizerRequest.created_at.desc())
    if status:
        stmt = stmt.where(OrganizerRequest.status == status)
    return [organizer_request_out(db, r) for r in db.scalars(stmt).all()]


@router.post("/organizer-requests/{rid}/review", response_model=OrganizerRequestOut)
def review_organizer_request(rid: int, data: OrganizerReviewIn, db: Session = Depends(get_db),
                             admin: User = Depends(admin_only)):
    r = db.get(OrganizerRequest, rid)
    if not r:
        raise HTTPException(404, "Заявка не найдена")
    if r.status != "pending":
        raise HTTPException(400, "Заявка уже рассмотрена")
    if not data.approve and not data.comment.strip():
        raise HTTPException(400, "Укажите причину отказа — житель её увидит")
    r.status = "approved" if data.approve else "rejected"
    r.comment = data.comment.strip() or None
    r.reviewed_by = admin.id
    if data.approve:
        if r.user.role == "user":
            r.user.role = "organizer"
        r.user.phone = r.user.phone or r.phone
        notify(db, [r.user_id], "organizer_approved", "Вы — организатор",
               "Заявка одобрена: теперь вы можете открывать сборы средств.", "/events/new")
    else:
        notify(db, [r.user_id], "organizer_rejected", "Заявка на роль организатора отклонена",
               f"Причина: {r.comment}", "/profile")
    log(db, admin, f"organizer:{r.status}", "user", r.user_id)
    db.commit()
    return organizer_request_out(db, r)


# ---------- Жалобы ----------

@router.get("/complaints", response_model=list[ComplaintOut])
def complaints(db: Session = Depends(get_db), _: User = Depends(admin_only), status: str | None = None):
    stmt = select(Complaint).order_by(Complaint.created_at.desc())
    if status:
        stmt = stmt.where(Complaint.status == status)
    return db.scalars(stmt).all()


@router.post("/complaints/{cid}/resolve", response_model=ComplaintOut)
def resolve_complaint(cid: int, data: ComplaintResolveIn, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    c = db.get(Complaint, cid)
    if not c:
        raise HTTPException(404, "Жалоба не найдена")
    if c.status != "open":
        raise HTTPException(400, "Жалоба уже обработана")
    c.status, c.resolution, c.resolved_by = data.status, data.resolution, admin.id
    if data.status == "resolved" and data.hide_target:
        if c.target_type == "comment" and (cm := db.get(ProblemComment, c.target_id)):
            db.delete(cm)
        elif c.target_type == "problem" and (p := db.get(Problem, c.target_id)):
            p.status = "rejected"
        elif c.target_type == "event" and (e := db.get(Event, c.target_id)) and e.status not in ("completed", "cancelled"):
            e.status = "cancelled"
    notify(db, [c.user_id], "complaint_result", "Жалоба рассмотрена",
           f"Решение: {'приняты меры' if data.status == 'resolved' else 'нарушений не найдено'}. {data.resolution}")
    log(db, admin, f"complaint:{data.status}", c.target_type, c.target_id)
    db.commit()
    return c


# ---------- Журнал действий ----------

@router.get("/audit", response_model=list[AuditOut])
def audit(db: Session = Depends(get_db), _: User = Depends(admin_only), entity: str | None = None, limit: int = 200):
    stmt = select(AuditLog).order_by(AuditLog.id.desc()).limit(min(limit, 1000))
    if entity:
        stmt = stmt.where(AuditLog.entity == entity)
    return db.scalars(stmt).all()


# ---------- Согласования и финансы ----------

@router.get("/approvals")
def approvals(db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    """Мероприятия со сметой на согласовании и финансовые отчёты на проверке."""
    events = db.scalars(select(Event).where(Event.status == "awaiting_approval")).all()
    reports = db.scalars(select(Event).join(FinancialReport, FinancialReport.event_id == Event.id)
                         .where(FinancialReport.status == "submitted")).all()
    return {
        "events": [to_out(db, e, admin).model_dump() for e in events],
        "reports": [to_out(db, e, admin).model_dump() for e in reports],
    }


class FinanceOverview(BaseModel):
    donations: list[DonationOut]
    payouts: list[PayoutOut]
    events: list[EventOut]


@router.get("/finance", response_model=FinanceOverview)
def finance_overview(db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    return FinanceOverview(
        donations=[donation_out(d) for d in db.scalars(select(Donation).order_by(Donation.id.desc()).limit(300))],
        payouts=[payout_out(p) for p in db.scalars(select(Payout).order_by(Payout.id.desc()).limit(300))],
        events=[to_out(db, e, admin) for e in db.scalars(select(Event).where(Event.type == "funded").order_by(Event.id.desc()))],
    )


@router.post("/donations/{did}/refund", response_model=DonationOut)
def refund_donation(did: int, db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    d = db.get(Donation, did)
    if not d:
        raise HTTPException(404, "Взнос не найден")
    if d.status == "confirmed" and d.amount > finance.available(db, d.event_id):
        raise HTTPException(400, "Средства уже израсходованы — вернуть взнос нельзя")
    apply_payment_status(db, d, "refunded")
    log(db, admin, "refund", "donation", d.id)
    db.commit()
    return donation_out(d)
