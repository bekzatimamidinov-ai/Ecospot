import { useEffect, useState } from "react";
import { api } from "../api";
import { EVENT_STATUS, EVENT_TYPE, money, PROBLEM_STATUS } from "../labels";
import { DistrictStats, Summary } from "../types";

function Bars({ rows }: { rows: { label: string; value: number; color?: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div key={r.label} className="bar-row">
          <span className="bar-label">{r.label}</span>
          <span className="bar-track"><span className="bar" style={{ width: `${(r.value / max) * 100}%`, background: r.color }} /></span>
          <span className="bar-value">{r.value}</span>
        </div>
      ))}
    </div>
  );
}

/** FR-22: статистика по проблемам, районам, мероприятиям и финансам. */
export default function Stats() {
  const [s, setS] = useState<Summary | null>(null);
  const [d, setD] = useState<DistrictStats[]>([]);
  useEffect(() => {
    api<Summary>("/stats/summary").then(setS);
    api<DistrictStats[]>("/stats/districts").then(setD);
  }, []);
  if (!s) return <div className="container">Загрузка…</div>;

  return (
    <div className="container">
      <h2>Статистика EcoSpot</h2>
      <div className="stats">
        <div className="stat"><b>{s.problems_total}</b><span>сообщений о проблемах</span></div>
        <div className="stat"><b>{s.moderation.confirmed}</b><span>подтверждено модераторами</span></div>
        <div className="stat"><b>{s.moderation.rejected + s.moderation.duplicate}</b><span>отклонено / дубликаты</span></div>
        <div className="stat"><b>{s.resolved_total}</b><span>проблем устранено</span></div>
        <div className="stat"><b>{s.events_total}</b><span>мероприятий</span></div>
        <div className="stat"><b>{s.participants_total}</b><span>записей участников</span></div>
        <div className="stat"><b>{money(s.funds_raised)}</b><span>привлечено средств</span></div>
        <div className="stat"><b>{money(s.expenses_total + s.payouts_total)}</b><span>расходы и выплаты</span></div>
      </div>

      <div className="grid-2">
        <section className="card">
          <h3>По статусам</h3>
          <Bars rows={Object.entries(s.by_status).map(([k, v]) => ({ label: PROBLEM_STATUS[k]?.label ?? k, value: v, color: PROBLEM_STATUS[k]?.color }))} />
        </section>
        <section className="card">
          <h3>По категориям</h3>
          <Bars rows={s.by_category.map((c) => ({ label: c.name, value: c.count, color: c.color }))} />
        </section>
        <section className="card">
          <h3>По районам Бишкека</h3>
          <Bars rows={d.map((x) => ({ label: x.name, value: x.new + x.on_check + x.confirmed + x.in_progress + x.resolved }))} />
          <p className="small muted">Устранено: {d.map((x) => `${x.name} — ${x.resolved}`).join(", ")}</p>
        </section>
        <section className="card">
          <h3>Сообщения по месяцам</h3>
          <Bars rows={s.by_month.map((m) => ({ label: m.month, value: m.count }))} />
        </section>
        <section className="card">
          <h3>Мероприятия</h3>
          <Bars rows={Object.entries(s.events_by_type).map(([k, v]) => ({ label: EVENT_TYPE[k] ?? k, value: v }))} />
          <Bars rows={Object.entries(s.events_by_status).map(([k, v]) => ({ label: EVENT_STATUS[k] ?? k, value: v }))} />
          <p className="small">Завершено: <b>{s.events_completed}</b> · фактически участвовали: <b>{s.attended_total}</b></p>
        </section>
        <section className="card">
          <h3>Финансы</h3>
          <dl className="props">
            <dt>Привлечено</dt><dd>{money(s.funds_raised)} ({s.donations_count} взносов)</dd>
            <dt>Расходы</dt><dd>{money(s.expenses_total)}</dd>
            <dt>Выплаты исполнителям</dt><dd>{money(s.payouts_total)}</dd>
            <dt>Остаток</dt><dd>{money(s.funds_raised - s.expenses_total - s.payouts_total)}</dd>
          </dl>
        </section>
      </div>
    </div>
  );
}
