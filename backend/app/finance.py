"""Расчёт финансовых показателей мероприятия (FR-13, FR-16)."""
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import Donation, Expense, Payout

ZERO = Decimal("0")


def _sum(db: Session, stmt) -> Decimal:
    return db.scalar(stmt) or ZERO


def collected(db: Session, event_id: int) -> Decimal:
    """Учитываются только подтверждённые платёжным сервисом взносы."""
    return _sum(db, select(func.sum(Donation.amount)).where(Donation.event_id == event_id, Donation.status == "confirmed"))


def sponsors_count(db: Session, event_id: int) -> int:
    return db.scalar(select(func.count(func.distinct(Donation.sponsor_id))).where(
        Donation.event_id == event_id, Donation.status == "confirmed")) or 0


def expenses_total(db: Session, event_id: int) -> Decimal:
    return _sum(db, select(func.sum(Expense.amount)).where(Expense.event_id == event_id))


def payouts_total(db: Session, event_id: int, statuses=("paid",)) -> Decimal:
    return _sum(db, select(func.sum(Payout.amount)).where(Payout.event_id == event_id, Payout.status.in_(statuses)))


def balance(db: Session, event_id: int) -> Decimal:
    """Остаток = поступления − расходы − выплаченное."""
    return collected(db, event_id) - expenses_total(db, event_id) - payouts_total(db, event_id)


def available(db: Session, event_id: int) -> Decimal:
    """Свободные средства: остаток минус выплаты, которые уже в процессе."""
    return balance(db, event_id) - payouts_total(db, event_id, ("initiated",))
