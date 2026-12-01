export const PROBLEM_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: "Ожидает проверки", color: "#9e9e9e" },
  extra_check: { label: "Проверка на месте", color: "#fbc02d" },
  needs_info: { label: "Нужны уточнения", color: "#8e24aa" },
  confirmed: { label: "Подтверждена", color: "#e53935" },
  planned: { label: "Запланирована к устранению", color: "#fb8c00" },
  in_progress: { label: "В процессе устранения", color: "#1e88e5" },
  resolved: { label: "Устранена", color: "#43a047" },
  rejected: { label: "Отклонена", color: "#6d4c41" },
  duplicate: { label: "Дубликат", color: "#8e24aa" },
};

export const EVENT_STATUS: Record<string, string> = {
  draft: "Черновик",
  awaiting_approval: "Ожидает подтверждения",
  planned: "Запланировано",
  fundraising: "Сбор средств",
  funded: "Финансирование собрано",
  in_progress: "В процессе выполнения",
  awaiting_review: "Ожидает проверки результата",
  completed: "Завершено",
  cancelled: "Отменено",
};

export const EVENT_TYPE: Record<string, string> = {
  volunteer: "Волонтёрское",
  funded: "Финансируемое",
};

export const ROLE: Record<string, string> = {
  user: "Пользователь",
  organizer: "Организатор",
  moderator: "Модератор района",
  admin: "Администратор",
  sponsor: "Спонсор",
  executor: "Исполнитель",
};

export const PRIORITY: Record<number, string> = { 1: "Высокий", 2: "Средний", 3: "Низкий" };

export const VERIFIED = ["confirmed", "planned", "in_progress", "resolved"];
/** Сообщение ещё на проверке — автор может его изменить */
export const ON_CHECK = ["pending", "extra_check", "needs_info"];

export const fmtDate = (s: string) => new Date(s).toLocaleDateString("ru-RU");
export const fmtDateTime = (s: string) =>
  new Date(s).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

export const PAYMENT_STATUS: Record<string, string> = {
  created: "Создан",
  pending: "Ожидает подтверждения",
  confirmed: "Подтверждён",
  declined: "Отклонён",
  refunded: "Возвращён",
};

export const PAYOUT_STATUS: Record<string, string> = {
  awaiting_review: "Ожидает проверки работ",
  awaiting_payout: "Ожидает выплаты",
  initiated: "Выплата инициирована",
  paid: "Оплачено",
  error: "Ошибка выплаты",
  returned: "Возвращено",
};

export const EXPENSE_KIND: Record<string, string> = {
  works: "Работы",
  materials: "Материалы",
  equipment: "Оборудование",
  transport: "Транспорт",
  other: "Другое",
};

export const REPORT_STATUS: Record<string, string> = {
  submitted: "На проверке",
  approved: "Утверждён и опубликован",
  rejected: "Возвращён на доработку",
};

export const PHOTO_KIND: Record<string, string> = { before: "До", after: "После", document: "Документ" };

export const money = (n: number | null | undefined) =>
  `${(n ?? 0).toLocaleString("ru-RU", { maximumFractionDigits: 2 })} сом`;
