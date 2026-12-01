import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { Progress } from "../components/common";
import { EVENT_STATUS, fmtDate, money } from "../labels";
import { EventItem } from "../types";

/** FR-14: каталог мероприятий, которым требуется финансовая поддержка. */
export default function Funding() {
  const { user } = useAuth();
  const [all, setAll] = useState(false);
  const [events, setEvents] = useState<EventItem[]>([]);

  useEffect(() => { api<EventItem[]>("/funding/events", { params: { all } }).then(setEvents).catch(() => {}); }, [all]);

  return (
    <div className="container">
      <div className="row-between wrap">
        <div>
          <h2>Финансирование мероприятий</h2>
          <p className="muted">Поддержите работы, которые нельзя выполнить силами волонтёров: вывоз мусора техникой, расчистку водоёмов, материалы.</p>
        </div>
        {user && (user.role === "organizer" || user.role === "admin") && <Link to="/events/new?type=funded" className="btn">+ Финансируемое мероприятие</Link>}
        {user?.role === "user" && <Link to="/profile?tab=organizer" className="btn btn-outline">Хочу открыть сбор средств</Link>}
      </div>
      <div className="tabs">
        <button className={!all ? "active" : ""} onClick={() => setAll(false)}>Идёт сбор</button>
        <button className={all ? "active" : ""} onClick={() => setAll(true)}>Все, включая завершённые</button>
      </div>
      {events.length === 0 && <p className="muted">Сейчас нет мероприятий со сбором средств.</p>}
      <div className="cards">
        {events.map((e) => {
          const pct = e.goal_amount ? Math.round((e.collected * 100) / e.goal_amount) : 0;
          return (
            <Link key={e.id} to={`/events/${e.id}`} className="ecard fund-card">
              <div className="row-between"><b>{e.title}</b><span className="chip">{EVENT_STATUS[e.status]}</span></div>
              <div className="small muted">{e.problem_title} · {e.address}</div>
              <Progress percent={pct} />
              <div className="row-between small">
                <span><b>{money(e.collected)}</b> из {money(e.goal_amount)}</span>
                <span>{pct}%</span>
              </div>
              {e.fundraising_expired ? <div className="small" style={{ color: "var(--danger)" }}>Срок сбора истёк {e.fundraising_deadline && fmtDate(e.fundraising_deadline)}</div>
                : e.fundraising_deadline && <div className="small muted">Сбор до {fmtDate(e.fundraising_deadline)}</div>}
            </Link>
          );
        })}
      </div>
      <div className="card small">
        <b>Как это работает</b>
        <ol>
          <li>Организатор составляет смету, администратор её утверждает.</li>
          <li>Спонсоры перечисляют средства через платёжный сервис — учитываются только подтверждённые платежи.</li>
          <li>Когда сумма собрана, организатор назначает исполнителя и согласует работы.</li>
          <li>Исполнитель сдаёт отчёт, организатор проверяет результат — только после этого выполняется оплата.</li>
          <li>После завершения публикуется итоговый финансовый отчёт, спонсоры получают уведомление.</li>
        </ol>
      </div>
    </div>
  );
}
