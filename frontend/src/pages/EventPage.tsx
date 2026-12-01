import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { ComplaintButton, ErrorText, LoginLink } from "../components/common";
import { useDialog } from "../components/dialog";
import { EventPhotos, FinancePanel, FundingBlock } from "../components/EventFinance";
import MapView from "../components/MapView";
import { EVENT_STATUS, EVENT_TYPE, fmtDate, fmtDateTime, money } from "../labels";
import { EventItem, Participant, Payout } from "../types";

const NEXT: Record<string, Record<string, { status: string; label: string }[]>> = {
  volunteer: {
    draft: [{ status: "planned", label: "Опубликовать" }, { status: "cancelled", label: "Отменить" }],
    planned: [{ status: "in_progress", label: "Начать выполнение" }, { status: "cancelled", label: "Отменить" }],
    in_progress: [{ status: "completed", label: "Завершить" }, { status: "cancelled", label: "Отменить" }],
  },
  funded: {
    draft: [{ status: "awaiting_approval", label: "Отправить смету на согласование" }, { status: "cancelled", label: "Отменить" }],
    fundraising: [{ status: "cancelled", label: "Отменить (средства вернутся спонсорам)" }],
    funded: [{ status: "in_progress", label: "Начать работы" }, { status: "cancelled", label: "Отменить" }],
    in_progress: [{ status: "awaiting_review", label: "Работы выполнены — на проверку результата" }],
    awaiting_review: [{ status: "completed", label: "Подтвердить результат и завершить" }, { status: "in_progress", label: "Вернуть в работу" }],
  },
};

export default function EventPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const dialog = useDialog();
  const notice = (useLocation().state as { notice?: string } | null)?.notice;
  const [e, setE] = useState<EventItem | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [report, setReport] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<EventItem>(`/events/${id}`).then(setE).catch((x) => setError(x.message));
    api<Participant[]>(`/events/${id}/participants`).then(setParticipants).catch(() => {});
  }, [id]);
  useEffect(load, [load]);

  // Исполнитель может загружать фото только к мероприятию, на которое он назначен
  const [assigned, setAssigned] = useState(false);
  useEffect(() => {
    if (user?.role !== "executor") return setAssigned(false);
    api<Payout[]>("/payouts/mine").then((ps) => setAssigned(ps.some((p) => String(p.event_id) === id))).catch(() => {});
  }, [user, id]);

  if (!e) return <div className="container">{error ? <ErrorText error={error} /> : "Загрузка…"}</div>;

  const isOrganizer = !!user && (user.id === e.organizer.id || user.role === "admin");
  const funded = e.type === "funded";
  // запись открыта: подходящий статус, дата не прошла, и это не организатор
  const canRegister = ["planned", "fundraising", "funded"].includes(e.status) && !e.is_past && user?.id !== e.organizer.id;
  const actions = NEXT[e.type]?.[e.status] ?? [];
  const needsReport = actions.some((a) => a.status === "completed" || a.status === "awaiting_review");

  const call = async (path: string, body?: unknown) => {
    setError(null);
    try {
      await api(path, { method: "POST", body });
      load();
    } catch (x) {
      setError((x as Error).message);
    }
  };

  return (
    <div className="container">
      <Link to="/events" className="small">← Все мероприятия</Link>
      {notice && <p className={notice.startsWith("Спасибо") || notice.startsWith("Изменения") ? "alert ok" : "alert warn"}>{notice}</p>}
      <div className="grid-2">
        <div>
          <div className="row-between wrap gap">
            <h2>{e.title}</h2>
            {isOrganizer && !["completed", "cancelled"].includes(e.status) && (
              <Link className="btn btn-sm btn-outline" to={`/events/${e.id}/edit`}>✎ Изменить</Link>
            )}
          </div>
          <div className="row gap wrap"><span className="chip">{EVENT_TYPE[e.type]}</span><span className="chip">{EVENT_STATUS[e.status]}</span></div>
          {e.review_comment && (
            <p className="alert warn">Комментарий администратора: {e.review_comment}
              {isOrganizer && e.status === "draft" && <> — <Link to={`/events/${e.id}/edit`}>исправить смету</Link>, затем отправьте её снова.</>}
            </p>
          )}
          {e.status === "awaiting_approval" && <p className="alert warn">Смета на согласовании у администратора. Мероприятие пока не видно другим пользователям.</p>}
          <p>{e.description}</p>
          <dl className="props">
            <dt>Дата и время</dt><dd>{fmtDateTime(e.starts_at)}</dd>
            <dt>Место</dt><dd>{e.address}</dd>
            <dt>Организатор</dt><dd>{e.organizer.name}</dd>
            <dt>Проблема</dt><dd><Link to={`/problems/${e.problem_id}`}>{e.problem_title}</Link></dd>
            <dt>Участники</dt><dd>{e.participants_count} из {e.max_participants}</dd>
            <dt>Планируемый результат</dt><dd>{e.planned_result || "—"}</dd>
            {funded && <><dt>Требуемая сумма</dt><dd>{money(e.goal_amount)}</dd></>}
            {funded && e.fundraising_deadline && <><dt>Срок сбора</dt><dd>до {fmtDate(e.fundraising_deadline)}</dd></>}
          </dl>
          {e.works.length > 0 && (<><h4>Список работ</h4><ul>{e.works.map((w) => <li key={w}>{w}</li>)}</ul></>)}
          {!funded && <p className="small muted">Волонтёрское мероприятие: труд участников не оплачивается.</p>}
          {e.result_report && <div className="card"><h4>Отчёт о результате</h4><p>{e.result_report}</p>{e.completed_at && <span className="small muted">Завершено {fmtDateTime(e.completed_at)}</span>}</div>}

          {e.is_past && (
            <p className="alert warn">
              Дата мероприятия прошла — запись закрыта.
              {isOrganizer && " Отметьте участников и завершите мероприятие с отчётом о результате."}
            </p>
          )}
          {e.fundraising_expired && (
            <p className="alert warn">
              Срок сбора средств истёк — собрано {money(e.collected)} из {money(e.goal_amount)}.
              {isOrganizer && <> <Link to={`/events/${e.id}/edit`}>Продлите срок</Link> или отмените мероприятие — взносы вернутся спонсорам.</>}
            </p>
          )}
          {funded && canRegister && (
            <p className="small muted">Основные работы выполняет оплачиваемый исполнитель. Волонтёры могут записаться, чтобы помочь на месте.</p>
          )}
          {user && canRegister && (
            e.registered_by_me
              ? <button className="btn btn-outline" onClick={() => call(`/events/${e.id}/cancel`)}>Отменить участие</button>
              : <button className="btn" disabled={e.participants_count >= e.max_participants} onClick={() => call(`/events/${e.id}/register`)}>
                  {e.participants_count >= e.max_participants ? "Мест нет" : funded ? "Записаться помогать" : "Записаться волонтёром"}
                </button>
          )}
          {!user && canRegister && <p><LoginLink>Войдите</LoginLink>, чтобы записаться</p>}
          <ErrorText error={error} />

          {isOrganizer && actions.length > 0 && (
            <div className="card">
              <h4>Управление мероприятием</h4>
              {needsReport && !e.result_report && (
                <textarea rows={3} placeholder="Отчёт о результате (обязателен для завершения)" value={report} onChange={(x) => setReport(x.target.value)} />
              )}
              <div className="row gap wrap">
                {actions.map((n) => (
                  <button key={n.status} className={n.status === "cancelled" ? "btn btn-danger" : "btn"}
                    onClick={async () => {
                      if (n.status === "cancelled" && !(await dialog.confirm({
                        title: "Отменить мероприятие?", danger: true, confirmText: "Отменить мероприятие",
                        text: funded ? "Все подтверждённые взносы будут возвращены спонсорам, участники получат уведомление. Это действие нельзя отменить."
                          : "Участники получат уведомление об отмене. Это действие нельзя отменить.",
                      }))) return;
                      call(`/events/${e.id}/status`, { status: n.status, result_report: report || null });
                    }}>{n.label}</button>
                ))}
              </div>
            </div>
          )}
          {user?.role === "admin" && e.status === "awaiting_approval" && (
            <div className="card">
              <h4>Согласование сметы</h4>
              <div className="row gap">
                <button className="btn" onClick={() => call(`/events/${e.id}/approve`, { approve: true })}>Утвердить и открыть сбор</button>
                <button className="btn btn-outline" onClick={async () => {
                  const comment = await dialog.prompt({ title: "Отклонить смету", text: "Мероприятие вернётся организатору в черновик — он сможет исправить смету и отправить её снова.", label: "Что нужно исправить?", multiline: true, confirmText: "Отклонить", danger: true });
                  if (comment) call(`/events/${e.id}/approve`, { approve: false, comment });
                }}>Отклонить</button>
              </div>
            </div>
          )}
          {user && !isOrganizer && <ComplaintButton targetType="event" targetId={e.id} />}
        </div>
        <div>
          {funded && !["draft", "awaiting_approval"].includes(e.status) && <FundingBlock e={e} onChange={load} />}
          <MapView events={[e]} center={[e.lat, e.lng]} zoom={15} height={280} />
          <h3>Участники ({participants.length})</h3>
          <ul className="plist">
            {participants.map((p) => (
              <li key={p.id}>
                {p.user.name} {p.status === "attended" && <span className="chip">✔ участвовал</span>}
                {isOrganizer && p.status === "registered" && ["in_progress", "awaiting_review", "completed"].includes(e.status) && (
                  <button className="link-btn" onClick={() => call(`/events/${e.id}/attendance/${p.id}`)}>отметить участие</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <EventPhotos e={e} canUpload={isOrganizer || assigned} onChange={load} />
      {funded && <FinancePanel e={e} isOrganizer={isOrganizer} onChange={load} />}
    </div>
  );
}
