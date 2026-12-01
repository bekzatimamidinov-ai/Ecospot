"""Финансирование: сбор средств, платежи, расходы, выплаты, отчётность (FR-12 – FR-16, UC-04, UC-06)."""
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import finance, payments
from ..db import get_db
from ..models import AuditLog, Donation, Event, Expense, FinancialReport, Payout, User
from ..notify import admin_ids, notify
from ..schemas import (
    CheckoutInfo, CheckoutOut, DonationIn, DonationOut, EstimateItemOut, EventOut, ExpenseOut, FinanceOut,
    FinancialReportIn, FinancialReportOut, FundingOut, MockPayIn, PayoutIn, PayoutOut, PayoutReportIn, ReviewIn,
    WebhookIn,
)
from ..security import get_current_user, get_current_user_optional, require_roles
from ..uploads import save_upload
from .events import get_event, require_organizer, sponsor_ids, to_out

router = APIRouter(prefix="/api", tags=["Финансирование"])

FUNDING_OPEN = ("fundraising",)


def donation_out(d: Donation, show_name: bool = True) -> DonationOut:
    out = DonationOut.model_validate(d)
    out.event_title = d.event.title
    out.sponsor_name = None if (d.is_anonymous and not show_name) else d.sponsor.name
    return out


def payout_out(p: Payout) -> PayoutOut:
    out = PayoutOut.model_validate(p)
    out.event_title = p.event.title
    return out


def funded_event(db: Session, eid: int) -> Event:
    e = get_event(db, eid)
    if e.type != "funded":
        raise HTTPException(400, "Мероприятие не является финансируемым")
    return e


# ---------- Каталог и карточка сбора средств (FR-13, FR-14) ----------

@router.get("/funding/events", response_model=list[EventOut])
def funding_catalog(db: Session = Depends(get_db), user: User | None = Depends(get_current_user_optional), all: bool = False):
    """Каталог мероприятий, которым требуется финансовая поддержка."""
    statuses = ("fundraising", "funded", "in_progress", "awaiting_review", "completed") if all else FUNDING_OPEN
    rows = db.scalars(select(Event).where(Event.type == "funded", Event.status.in_(statuses)).order_by(Event.fundraising_deadline)).all()
    out = [to_out(db, e, user) for e in rows]
    # в списке «Идёт сбор» не показываем сборы с истёкшим сроком — поддержать их уже нельзя
    return out if all else [e for e in out if not e.fundraising_expired]


@router.get("/events/{eid}/funding", response_model=FundingOut)
def funding_card(eid: int, db: Session = Depends(get_db), user: User | None = Depends(get_current_user_optional)):
    e = funded_event(db, eid)
    goal = e.goal_amount or Decimal(0)
    got = finance.collected(db, e.id)
    privileged = bool(user and (user.role == "admin" or user.id == e.organizer_id))
    rows = db.scalars(select(Donation).where(Donation.event_id == e.id, Donation.status == "confirmed")
                      .order_by(Donation.confirmed_at.desc())).all()
    return FundingOut(
        goal=float(goal), collected=float(got), remaining=float(max(goal - got, 0)),
        percent=min(100, int(got * 100 / goal)) if goal else 0,
        sponsors_count=finance.sponsors_count(db, e.id), deadline=e.fundraising_deadline, status=e.status,
        donations=[donation_out(d, show_name=privileged) for d in rows],
    )


# ---------- Взносы и платёжный сервис ----------

@router.post("/events/{eid}/donations", response_model=CheckoutOut, status_code=201)
def donate(eid: int, data: DonationIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Создание платежа. Деньги не учитываются, пока сервис не подтвердит оплату."""
    e = funded_event(db, eid)
    if e.status not in FUNDING_OPEN:
        raise HTTPException(400, "Сбор средств по этому мероприятию не ведётся")
    if e.fundraising_deadline and e.fundraising_deadline < datetime.now(timezone.utc).date():
        raise HTTPException(400, "Срок сбора средств истёк")
    d = Donation(event_id=e.id, sponsor_id=user.id, amount=data.amount, is_anonymous=data.anonymous,
                 status="pending", provider_ref=payments.new_reference("pay"))
    db.add(d)
    db.flush()
    db.add(AuditLog(user_id=user.id, action="donation_created", entity="donation", entity_id=d.id, details={"amount": str(d.amount)}))
    db.commit()
    return CheckoutOut(donation_id=d.id, provider_ref=d.provider_ref, checkout_url=payments.checkout_url(d.provider_ref))


def apply_payment_status(db: Session, d: Donation, status: str) -> None:
    if status == "confirmed":
        if d.status != "pending":
            raise HTTPException(400, "Платёж уже обработан")
        d.status = "confirmed"
        d.confirmed_at = datetime.now(timezone.utc)
        e = d.event
        notify(db, [d.sponsor_id], "donation_confirmed", f"Спасибо! Взнос {d.amount} сом подтверждён",
               f"Мероприятие «{e.title}».", f"/events/{e.id}")
        db.flush()
        if e.status == "fundraising" and finance.collected(db, e.id) >= (e.goal_amount or 0):
            e.status = "funded"
            notify(db, set(sponsor_ids(db, e.id)) | {e.organizer_id}, "event_funded", f"Сбор завершён: «{e.title}»",
                   "Необходимая сумма собрана, организатор приступает к согласованию работ.", f"/events/{e.id}")
    elif status == "declined":
        if d.status != "pending":
            raise HTTPException(400, "Платёж уже обработан")
        d.status = "declined"
        notify(db, [d.sponsor_id], "donation_declined", "Платёж отклонён",
               f"Оплата {d.amount} сом не прошла, средства не списаны.", f"/events/{d.event_id}")
    elif status == "refunded":
        if d.status != "confirmed":
            raise HTTPException(400, "Вернуть можно только подтверждённый платёж")
        d.status = "refunded"
        notify(db, [d.sponsor_id], "donation_refunded", "Возврат средств", f"Взнос {d.amount} сом возвращён.", f"/events/{d.event_id}")
    db.add(AuditLog(action=f"payment:{status}", entity="donation", entity_id=d.id))


@router.post("/payments/webhook", tags=["Платёжный сервис"])
def payment_webhook(data: WebhookIn, db: Session = Depends(get_db)):
    """Уведомление от платёжного сервиса. Без верной подписи HMAC запрос отклоняется."""
    if not payments.verify(data.provider_ref, data.status, data.signature):
        raise HTTPException(400, "Неверная подпись платёжного сервиса")
    d = db.scalar(select(Donation).where(Donation.provider_ref == data.provider_ref))
    if not d:
        raise HTTPException(404, "Платёж не найден")
    apply_payment_status(db, d, data.status)
    db.commit()
    return {"ok": True, "status": d.status}


@router.get("/payments/mock/{ref}", response_model=CheckoutInfo, tags=["Платёжный сервис"])
def mock_checkout_info(ref: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    d = db.scalar(select(Donation).where(Donation.provider_ref == ref))
    if not d or d.sponsor_id != user.id:
        raise HTTPException(404, "Платёж не найден")
    return CheckoutInfo(provider_ref=ref, amount=float(d.amount), status=d.status, event_id=d.event_id, event_title=d.event.title)


@router.post("/payments/mock/{ref}/complete", tags=["Платёжный сервис"])
def mock_checkout_complete(ref: str, data: MockPayIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Тестовый платёжный шлюз: имитирует оплату на стороне сервиса и отправку подписанного webhook."""
    d = db.scalar(select(Donation).where(Donation.provider_ref == ref))
    if not d or d.sponsor_id != user.id:
        raise HTTPException(404, "Платёж не найден")
    status = "confirmed" if data.success else "declined"
    return payment_webhook(WebhookIn(provider_ref=ref, status=status, signature=payments.sign(ref, status)), db)


@router.get("/donations/mine", response_model=list[DonationOut])
def my_donations(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """FR-20: история взносов спонсора."""
    rows = db.scalars(select(Donation).where(Donation.sponsor_id == user.id).order_by(Donation.created_at.desc())).all()
    return [donation_out(d) for d in rows]


# ---------- Расходы (FR-16) ----------

@router.post("/events/{eid}/expenses", response_model=ExpenseOut, status_code=201)
async def add_expense(eid: int, kind: str = Form(...), title: str = Form(...), amount: Decimal = Form(..., gt=0),
                      document: UploadFile | None = File(None), db: Session = Depends(get_db),
                      user: User = Depends(get_current_user)):
    e = funded_event(db, eid)
    require_organizer(e, user)
    if e.status not in ("funded", "in_progress", "awaiting_review"):
        raise HTTPException(400, "Расходы указываются после завершения сбора средств")
    if kind not in ("works", "materials", "equipment", "transport", "other"):
        raise HTTPException(400, "Неизвестный тип расхода")
    if amount > finance.available(db, e.id):
        raise HTTPException(400, "Сумма превышает остаток средств мероприятия")
    url = await save_upload(document, allow_documents=True) if document and document.filename else None
    x = Expense(event_id=e.id, kind=kind, title=title, amount=amount, document_url=url, created_by=user.id)
    db.add(x)
    db.flush()
    db.add(AuditLog(user_id=user.id, action="expense", entity="event", entity_id=e.id, details={"amount": str(amount), "title": title}))
    db.commit()
    db.refresh(x)
    return x


# ---------- Выплаты исполнителям (FR-15) ----------

def get_payout(db: Session, pid: int) -> Payout:
    p = db.get(Payout, pid)
    if not p:
        raise HTTPException(404, "Выплата не найдена")
    return p


@router.post("/events/{eid}/payouts", response_model=PayoutOut, status_code=201)
def assign_executor(eid: int, data: PayoutIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Организатор согласует с исполнителем перечень работ и стоимость."""
    e = funded_event(db, eid)
    require_organizer(e, user)
    if e.status not in ("funded", "in_progress"):
        raise HTTPException(400, "Исполнителя можно назначить после сбора средств")
    ex = db.get(User, data.executor_id)
    if not ex or ex.role != "executor" or not ex.is_active:
        raise HTTPException(400, "Пользователь не является активным исполнителем")
    if data.amount > finance.available(db, e.id) - finance.payouts_total(db, e.id, ("awaiting_review", "awaiting_payout")):
        raise HTTPException(400, "Стоимость работ превышает свободные средства мероприятия")
    p = Payout(event_id=e.id, executor_id=ex.id, amount=data.amount, work_description=data.work_description)
    db.add(p)
    db.flush()
    notify(db, [ex.id], "payout_assigned", f"Вам назначены работы: «{e.title}»",
           f"{data.work_description}. Стоимость: {data.amount} сом.", "/profile")
    db.add(AuditLog(user_id=user.id, action="assign_executor", entity="payout", entity_id=p.id))
    db.commit()
    db.refresh(p)
    return payout_out(p)


@router.get("/events/{eid}/payouts", response_model=list[PayoutOut])
def event_payouts(eid: int, db: Session = Depends(get_db)):
    return [payout_out(p) for p in db.scalars(select(Payout).where(Payout.event_id == eid).order_by(Payout.id))]


@router.get("/payouts/mine", response_model=list[PayoutOut])
def my_payouts(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """FR-20: назначенные работы, отчёты и статусы оплат исполнителя."""
    return [payout_out(p) for p in db.scalars(select(Payout).where(Payout.executor_id == user.id).order_by(Payout.id.desc()))]


@router.post("/payouts/{pid}/report", response_model=PayoutOut)
async def submit_work_report(pid: int, report: str = Form(..., min_length=5), files: list[UploadFile] = File(default=[]),
                             db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Исполнитель направляет отчёт и подтверждающие материалы."""
    p = get_payout(db, pid)
    if p.executor_id != user.id:
        raise HTTPException(403, "Это не ваша работа")
    if p.status != "awaiting_review":
        raise HTTPException(400, "Отчёт уже принят")
    p.report = report
    p.documents = list(p.documents or []) + [await save_upload(f, allow_documents=True) for f in files[:10] if f.filename]
    p.review_comment = None
    notify(db, [p.event.organizer_id], "work_report", f"Отчёт исполнителя: «{p.event.title}»",
           f"{user.name} сообщил о выполнении работ.", f"/events/{p.event_id}")
    db.commit()
    return payout_out(p)


@router.post("/payouts/{pid}/review", response_model=PayoutOut)
def review_work(pid: int, data: ReviewIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Ответственный проверяет результат и подтверждает выполнение работ."""
    p = get_payout(db, pid)
    require_organizer(p.event, user)
    if p.status != "awaiting_review" or not p.report:
        raise HTTPException(400, "Нет отчёта, ожидающего проверки")
    p.review_comment = data.comment or None
    if data.approve:
        p.status = "awaiting_payout"
        notify(db, [p.executor_id], "work_approved", "Работы приняты", "Выплата будет инициирована организатором.", "/profile")
    else:
        notify(db, [p.executor_id], "work_rejected", "Отчёт возвращён на доработку", data.comment, "/profile")
    db.add(AuditLog(user_id=user.id, action="review_work:" + ("ok" if data.approve else "rework"), entity="payout", entity_id=p.id))
    db.commit()
    return payout_out(p)


@router.post("/payouts/{pid}/pay", response_model=PayoutOut)
def pay_executor(pid: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Выплата через платёжный сервис — только после подтверждения работ и в пределах остатка."""
    p = get_payout(db, pid)
    require_organizer(p.event, user)
    if p.status not in ("awaiting_payout", "error"):
        raise HTTPException(400, "Выплата возможна только после подтверждения работ")
    if p.amount > finance.available(db, p.event_id):
        raise HTTPException(400, "Недостаточно средств на балансе мероприятия")
    p.status = "initiated"
    db.flush()
    ref, ok = payments.transfer_to_executor(p.executor.is_active)
    p.provider_ref = ref
    if ok:
        p.status = "paid"
        p.paid_at = datetime.now(timezone.utc)
        notify(db, [p.executor_id], "payout_paid", f"Выплата {p.amount} сом выполнена", f"Мероприятие «{p.event.title}».", "/profile")
    else:
        p.status = "error"
    db.add(AuditLog(user_id=user.id, action=f"payout:{p.status}", entity="payout", entity_id=p.id, details={"amount": str(p.amount)}))
    db.commit()
    return payout_out(p)


# ---------- Финансовая отчётность (FR-16, UC-06) ----------

def build_finance(db: Session, e: Event) -> FinanceOut:
    expenses = db.scalars(select(Expense).where(Expense.event_id == e.id).order_by(Expense.id)).all()
    payouts = db.scalars(select(Payout).where(Payout.event_id == e.id).order_by(Payout.id)).all()
    rep = db.scalar(select(FinancialReport).where(FinancialReport.event_id == e.id))
    return FinanceOut(
        estimate=[EstimateItemOut.model_validate(i) for i in e.estimate],
        estimate_total=float(sum(i.planned_amount for i in e.estimate)),
        approved_total=float(sum(i.approved_amount or 0 for i in e.estimate)),
        income=float(finance.collected(db, e.id)),
        expenses=[ExpenseOut.model_validate(x) for x in expenses],
        expenses_total=float(finance.expenses_total(db, e.id)),
        payouts=[payout_out(p) for p in payouts],
        payouts_paid=float(finance.payouts_total(db, e.id)),
        balance=float(finance.balance(db, e.id)),
        report=FinancialReportOut.model_validate(rep) if rep else None,
    )


@router.get("/events/{eid}/finance", response_model=FinanceOut)
def event_finance(eid: int, db: Session = Depends(get_db)):
    """Публичные финансовые данные мероприятия: смета, поступления, расходы, выплаты, остаток."""
    return build_finance(db, funded_event(db, eid))


@router.post("/events/{eid}/finance/report", response_model=FinanceOut)
async def submit_financial_report(eid: int, comment: str = Form(""), files: list[UploadFile] = File(default=[]),
                                  db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Организатор публикует итоговый отчёт — он уходит на проверку."""
    e = funded_event(db, eid)
    require_organizer(e, user)
    if e.status != "completed":
        raise HTTPException(400, "Итоговый отчёт формируется после завершения мероприятия")
    rep = db.scalar(select(FinancialReport).where(FinancialReport.event_id == e.id))
    if rep and rep.status == "approved":
        raise HTTPException(400, "Отчёт уже утверждён")
    docs = [await save_upload(f, allow_documents=True) for f in files[:10] if f.filename]
    if not rep:
        rep = FinancialReport(event_id=e.id)
        db.add(rep)
    rep.status = "submitted"
    rep.comment = comment
    rep.documents = list(rep.documents or []) + docs
    rep.total_income = finance.collected(db, e.id)
    rep.total_expenses = finance.expenses_total(db, e.id) + finance.payouts_total(db, e.id)
    rep.balance = finance.balance(db, e.id)
    rep.submitted_at = datetime.now(timezone.utc)
    notify(db, admin_ids(db), "report_review", f"Финансовый отчёт на проверку: «{e.title}»", "", f"/events/{e.id}")
    db.commit()
    return build_finance(db, e)


@router.post("/events/{eid}/finance/report/review", response_model=FinanceOut, tags=["Администрирование"])
def review_financial_report(eid: int, data: ReviewIn, db: Session = Depends(get_db), user: User = Depends(require_roles("admin"))):
    e = funded_event(db, eid)
    rep = db.scalar(select(FinancialReport).where(FinancialReport.event_id == e.id))
    if not rep or rep.status != "submitted":
        raise HTTPException(400, "Нет отчёта на проверке")
    rep.status = "approved" if data.approve else "rejected"
    rep.review_comment = data.comment or None
    rep.reviewed_at = datetime.now(timezone.utc)
    rep.reviewer_id = user.id
    if data.approve:
        notify(db, set(sponsor_ids(db, e.id)), "report_published", f"Итоговый отчёт опубликован: «{e.title}»",
               f"Поступило {rep.total_income} сом, израсходовано {rep.total_expenses} сом, остаток {rep.balance} сом.",
               f"/events/{e.id}")
    notify(db, [e.organizer_id], "report_reviewed", "Финансовый отчёт " + ("утверждён" if data.approve else "возвращён"),
           data.comment, f"/events/{e.id}")
    db.add(AuditLog(user_id=user.id, action="report_" + rep.status, entity="event", entity_id=e.id))
    db.commit()
    return build_finance(db, e)
