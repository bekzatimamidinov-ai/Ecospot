from datetime import date, datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Auth ---
class RegisterIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(ORM):
    id: int
    name: str
    email: str
    role: str
    created_at: datetime
    is_active: bool = True
    email_notifications: bool = True
    phone: str | None = None
    district_ids: list[int] = []


class ProfileIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    phone: str | None = Field(default=None, max_length=30)
    email_notifications: bool = True


class PasswordChangeIn(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6, max_length=128)


class ForgotIn(BaseModel):
    email: EmailStr


class ResetIn(BaseModel):
    token: str
    password: str = Field(min_length=6, max_length=128)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


# --- Справочники ---
class DistrictOut(ORM):
    id: int
    name: str
    center_lat: float
    center_lng: float


class CategoryOut(ORM):
    id: int
    name: str
    color: str


# --- Проблемы ---
class ProblemIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=10)
    category_id: int
    district_id: int | None = None
    lat: float = Field(ge=42.7, le=43.0)
    lng: float = Field(ge=74.4, le=74.8)
    address: str = ""
    discovered_at: date | None = None


class ShortUser(ORM):
    id: int
    name: str


class ProblemListItem(ORM):
    id: int
    title: str
    status: str
    priority: int
    lat: float
    lng: float
    address: str
    created_at: datetime
    category: CategoryOut
    district: DistrictOut
    supports_count: int = 0
    photo: str | None = None
    # последний комментарий модератора — чтобы автор видел, что от него хотят или почему отклонено
    moderator_comment: str | None = None


class HistoryOut(ORM):
    id: int
    old_status: str | None
    new_status: str
    comment: str
    created_at: datetime
    moderator: ShortUser | None


class CommentOut(ORM):
    id: int
    text: str
    created_at: datetime
    user: ShortUser


class CommentIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class AuthorStats(BaseModel):
    """Сколько сообщений автора уже проверено — модератору видно, насколько ему можно доверять."""
    total: int = 0
    confirmed: int = 0   # подтверждены (в т. ч. уже в работе или устранены)
    rejected: int = 0    # отклонены
    duplicate: int = 0


class ShortEvent(ORM):
    id: int
    title: str
    type: str
    status: str
    starts_at: datetime


class ProblemDetail(ProblemListItem):
    description: str
    discovered_at: date | None
    author: ShortUser
    photos: list[str] = []
    supported_by_me: bool = False
    history: list[HistoryOut] = []
    events: list[ShortEvent] = []
    author_stats: AuthorStats | None = None  # только для модератора

    @field_validator("photos", mode="before")
    @classmethod
    def _photo_urls(cls, v):
        return [x if isinstance(x, str) else x.url for x in v or []]


class ModerationItem(ProblemListItem):
    """Элемент очереди модератора: плюс автор, его статистика и число фото."""
    author: ShortUser
    author_stats: AuthorStats
    photos_count: int = 0


class ModerationIn(BaseModel):
    action: str = Field(pattern="^(confirm|reject|duplicate|extra_check|request_info)$")
    comment: str = ""
    duplicate_of: int | None = None
    priority: int | None = Field(default=None, ge=1, le=3)  # задаётся при подтверждении


class StatusIn(BaseModel):
    status: str
    comment: str = ""


# --- Мероприятия ---
EXPENSE_KIND = "^(works|materials|equipment|transport|other)$"


class EstimateItemIn(BaseModel):
    kind: str = Field(pattern=EXPENSE_KIND)
    title: str = Field(min_length=2, max_length=200)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)


class EstimateItemOut(ORM):
    id: int
    kind: str
    title: str
    planned_amount: float
    approved_amount: float | None


class EventPhotoOut(ORM):
    id: int
    kind: str
    url: str


class EventIn(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(min_length=10)
    problem_id: int
    type: str = Field(default="volunteer", pattern="^(volunteer|funded)$")
    address: str
    lat: float | None = None
    lng: float | None = None
    starts_at: datetime
    works: list[str] = []
    max_participants: int = Field(default=20, ge=1, le=1000)
    planned_result: str = ""
    estimate: list[EstimateItemIn] = []
    fundraising_deadline: date | None = None


class EventOut(ORM):
    id: int
    title: str
    description: str
    type: str
    status: str
    address: str
    lat: float
    lng: float
    starts_at: datetime
    works: list[str]
    max_participants: int
    planned_result: str
    result_report: str | None
    completed_at: datetime | None
    organizer: ShortUser
    problem_id: int
    problem_title: str = ""
    participants_count: int = 0
    registered_by_me: bool = False
    goal_amount: float | None = None
    fundraising_deadline: date | None = None
    review_comment: str | None = None
    collected: float = 0
    # дата мероприятия уже наступила — запись закрыта, ждём завершения и отчёта
    is_past: bool = False
    # срок сбора средств истёк, а сбор не закрыт
    fundraising_expired: bool = False
    photos: list[EventPhotoOut] = []


class ParticipantOut(ORM):
    id: int
    status: str
    registered_at: datetime
    user: ShortUser


class EventStatusIn(BaseModel):
    status: str
    result_report: str | None = None


# --- Уведомления ---
class NotificationOut(ORM):
    id: int
    type: str
    title: str
    body: str
    link: str | None
    is_read: bool
    created_at: datetime


class SubscriptionIn(BaseModel):
    district_ids: list[int] = []
    category_ids: list[int] = []


class SubscriptionsOut(BaseModel):
    district_ids: list[int]
    category_ids: list[int]


class BroadcastIn(BaseModel):
    title: str
    body: str = ""


class ReviewIn(BaseModel):
    approve: bool
    comment: str = ""


# --- Финансы (FR-12 – FR-16) ---
class DonationIn(BaseModel):
    amount: Decimal = Field(gt=0, le=10_000_000, max_digits=12, decimal_places=2)
    anonymous: bool = False


class DonationOut(ORM):
    id: int
    event_id: int
    amount: float
    status: str
    is_anonymous: bool
    created_at: datetime
    confirmed_at: datetime | None
    sponsor_name: str | None = None
    event_title: str = ""


class CheckoutOut(BaseModel):
    donation_id: int
    provider_ref: str
    checkout_url: str


class CheckoutInfo(BaseModel):
    provider_ref: str
    amount: float
    status: str
    event_id: int
    event_title: str


class MockPayIn(BaseModel):
    success: bool = True


class WebhookIn(BaseModel):
    provider_ref: str
    status: str = Field(pattern="^(confirmed|declined|refunded)$")
    signature: str


class FundingOut(BaseModel):
    goal: float
    collected: float
    remaining: float
    percent: int
    sponsors_count: int
    deadline: date | None
    status: str
    donations: list[DonationOut]


class ExpenseOut(ORM):
    id: int
    kind: str
    title: str
    amount: float
    document_url: str | None
    created_at: datetime


class PayoutIn(BaseModel):
    executor_id: int
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    work_description: str = Field(min_length=5)


class PayoutReportIn(BaseModel):
    report: str = Field(min_length=5)


class PayoutOut(ORM):
    id: int
    event_id: int
    executor: ShortUser
    amount: float
    status: str
    work_description: str
    report: str | None
    documents: list[str]
    review_comment: str | None
    created_at: datetime
    paid_at: datetime | None
    event_title: str = ""


class FinancialReportOut(ORM):
    status: str
    comment: str
    review_comment: str | None
    documents: list[str]
    total_income: float
    total_expenses: float
    balance: float
    submitted_at: datetime
    reviewed_at: datetime | None


class FinancialReportIn(BaseModel):
    comment: str = ""


class FinanceOut(BaseModel):
    estimate: list[EstimateItemOut]
    estimate_total: float
    approved_total: float
    income: float
    expenses: list[ExpenseOut]
    expenses_total: float
    payouts: list[PayoutOut]
    payouts_paid: float
    balance: float
    report: FinancialReportOut | None


# --- Жалобы и администрирование (FR-21) ---
class ComplaintIn(BaseModel):
    target_type: str = Field(pattern="^(problem|event|comment)$")
    target_id: int
    text: str = Field(min_length=5, max_length=2000)


class ComplaintOut(ORM):
    id: int
    user: ShortUser
    target_type: str
    target_id: int
    text: str
    status: str
    resolution: str | None
    created_at: datetime


class OrganizerRequestIn(BaseModel):
    phone: str = Field(min_length=5, max_length=30)
    about: str = Field(min_length=10, max_length=2000)


class OrganizerRequestOut(ORM):
    id: int
    user: ShortUser
    phone: str
    about: str
    status: str
    comment: str | None
    created_at: datetime
    # что житель уже сделал на платформе — по этому администратор решает, доверять ли ему деньги
    events_organized: int = 0
    events_completed: int = 0


class OrganizerReviewIn(BaseModel):
    approve: bool
    comment: str = ""


class ComplaintResolveIn(BaseModel):
    status: str = Field(pattern="^(resolved|rejected)$")
    resolution: str = ""
    hide_target: bool = False


class AuditOut(ORM):
    id: int
    user: ShortUser | None
    action: str
    entity: str
    entity_id: int | None
    details: dict | None
    created_at: datetime


class DistrictIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    center_lat: float = Field(ge=42.7, le=43.0)
    center_lng: float = Field(ge=74.4, le=74.8)


class CategoryIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    color: str = Field(default="#2e7d32", pattern="^#[0-9a-fA-F]{6}$")


class ActiveIn(BaseModel):
    is_active: bool
