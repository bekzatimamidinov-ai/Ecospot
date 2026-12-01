export type Role = "user" | "organizer" | "moderator" | "admin" | "executor";

export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  created_at: string;
  is_active: boolean;
  email_notifications: boolean;
  phone: string | null;
  district_ids: number[];
}

export interface District {
  id: number;
  name: string;
  center_lat: number;
  center_lng: number;
}

export interface Category {
  id: number;
  name: string;
  color: string;
}

export interface ShortUser {
  id: number;
  name: string;
}

export interface ProblemItem {
  id: number;
  title: string;
  status: string;
  priority: number;
  lat: number;
  lng: number;
  address: string;
  created_at: string;
  category: Category;
  district: District;
  supports_count: number;
  photo: string | null;
  /** последний комментарий модератора (уточнения, причина отклонения) */
  moderator_comment?: string | null;
}

/** Итоги проверки прошлых сообщений автора (видит только модератор) */
export interface AuthorStats {
  total: number;
  confirmed: number;
  rejected: number;
  duplicate: number;
}

/** Элемент очереди модератора */
export interface ModerationItem extends ProblemItem {
  author: ShortUser;
  author_stats: AuthorStats;
  photos_count: number;
}

export interface HistoryItem {
  id: number;
  old_status: string | null;
  new_status: string;
  comment: string;
  created_at: string;
  moderator: ShortUser | null;
}

export interface ShortEvent {
  id: number;
  title: string;
  type: string;
  status: string;
  starts_at: string;
}

export interface ProblemDetail extends ProblemItem {
  description: string;
  discovered_at: string | null;
  author: ShortUser;
  photos: string[];
  supported_by_me: boolean;
  history: HistoryItem[];
  events: ShortEvent[];
  author_stats?: AuthorStats | null;
}

export interface Comment {
  id: number;
  text: string;
  created_at: string;
  user: ShortUser;
}

export interface EventItem {
  id: number;
  title: string;
  description: string;
  type: string;
  status: string;
  address: string;
  lat: number;
  lng: number;
  starts_at: string;
  works: string[];
  max_participants: number;
  planned_result: string;
  result_report: string | null;
  completed_at: string | null;
  organizer: ShortUser;
  problem_id: number;
  problem_title: string;
  participants_count: number;
  registered_by_me: boolean;
  goal_amount: number | null;
  fundraising_deadline: string | null;
  review_comment: string | null;
  collected: number;
  photos: EventPhoto[];
  /** дата наступила — запись закрыта, ждём завершения и отчёта */
  is_past: boolean;
  /** срок сбора средств истёк */
  fundraising_expired: boolean;
}

export interface EventPhoto {
  id: number;
  kind: string;
  url: string;
}

export interface Participant {
  id: number;
  status: string;
  registered_at: string;
  user: ShortUser;
}

export interface Notification {
  id: number;
  type: string;
  title: string;
  body: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

export interface DistrictStats {
  district_id: number;
  name: string;
  new: number;
  on_check: number;
  confirmed: number;
  in_progress: number;
  resolved: number;
  rejected: number;
  events_planned: number;
}

export interface EstimateItem {
  id: number;
  kind: string;
  title: string;
  planned_amount: number;
  approved_amount: number | null;
}

export interface Donation {
  id: number;
  event_id: number;
  amount: number;
  status: string;
  is_anonymous: boolean;
  created_at: string;
  confirmed_at: string | null;
  sponsor_name: string | null;
  event_title: string;
}

export interface Funding {
  goal: number;
  collected: number;
  remaining: number;
  percent: number;
  sponsors_count: number;
  deadline: string | null;
  status: string;
  donations: Donation[];
}

export interface Expense {
  id: number;
  kind: string;
  title: string;
  amount: number;
  document_url: string | null;
  created_at: string;
}

export interface Payout {
  id: number;
  event_id: number;
  executor: ShortUser;
  amount: number;
  status: string;
  work_description: string;
  report: string | null;
  documents: string[];
  review_comment: string | null;
  created_at: string;
  paid_at: string | null;
  event_title: string;
}

export interface FinancialReport {
  status: string;
  comment: string;
  review_comment: string | null;
  documents: string[];
  total_income: number;
  total_expenses: number;
  balance: number;
  submitted_at: string;
  reviewed_at: string | null;
}

export interface Finance {
  estimate: EstimateItem[];
  estimate_total: number;
  approved_total: number;
  income: number;
  expenses: Expense[];
  expenses_total: number;
  payouts: Payout[];
  payouts_paid: number;
  balance: number;
  report: FinancialReport | null;
}

export interface Complaint {
  id: number;
  user: ShortUser;
  target_type: string;
  target_id: number;
  text: string;
  status: string;
  resolution: string | null;
  created_at: string;
}

export interface AuditEntry {
  id: number;
  user: ShortUser | null;
  action: string;
  entity: string;
  entity_id: number | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface Summary {
  problems_total: number;
  by_status: Record<string, number>;
  by_category: { name: string; color: string; count: number }[];
  by_month: { month: string; count: number }[];
  moderation: { confirmed: number; rejected: number; duplicate: number };
  resolved_total: number;
  events_total: number;
  events_by_type: Record<string, number>;
  events_by_status: Record<string, number>;
  events_completed: number;
  participants_total: number;
  attended_total: number;
  users_total: number;
  funds_raised: number;
  donations_count: number;
  expenses_total: number;
  payouts_total: number;
}

/** Заявка жителя на роль организатора (нужна для сборов средств) */
export interface OrganizerRequest {
  id: number;
  user: ShortUser;
  phone: string;
  about: string;
  status: "pending" | "approved" | "rejected";
  comment: string | null;
  created_at: string;
  events_organized: number;
  events_completed: number;
}
