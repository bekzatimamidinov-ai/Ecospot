import { FormEvent, useCallback, useEffect, useState } from "react";
import { useDialog } from "../components/dialog";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { ErrorText } from "../components/common";
import { EVENT_STATUS, fmtDateTime, money, PAYMENT_STATUS, PAYOUT_STATUS, ROLE } from "../labels";
import { AuditEntry, Category, Complaint, District, Donation, EventItem, OrganizerRequest, Payout, Summary, User } from "../types";

type Tab = "overview" | "approvals" | "organizers" | "users" | "dictionaries" | "finance" | "complaints" | "audit";
const TABS: [Tab, string][] = [
  ["overview", "Обзор"], ["approvals", "Согласования"], ["organizers", "Заявки организаторов"], ["users", "Пользователи"], ["dictionaries", "Районы и категории"],
  ["finance", "Финансы"], ["complaints", "Жалобы"], ["audit", "Журнал действий"],
];

export default function Admin() {
  const [tab, setTab] = useState<Tab>("overview");
  return (
    <div className="container">
      <h2>Администрирование</h2>
      <div className="tabs scroll">
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{label}</button>)}
      </div>
      {tab === "overview" && <Overview />}
      {tab === "approvals" && <Approvals />}
      {tab === "organizers" && <OrganizerRequests />}
      {tab === "users" && <Users />}
      {tab === "dictionaries" && <Dictionaries />}
      {tab === "finance" && <FinanceTab />}
      {tab === "complaints" && <Complaints />}
      {tab === "audit" && <Audit />}
    </div>
  );
}

function Overview() {
  const [s, setS] = useState<Summary | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState<number | null>(null);
  useEffect(() => { api<Summary>("/stats/summary").then(setS); }, []);

  const broadcast = async (e: FormEvent) => {
    e.preventDefault();
    const r = await api<{ sent: number }>("/notifications/broadcast", { method: "POST", body: { title, body } });
    setSent(r.sent); setTitle(""); setBody("");
  };

  return (
    <>
      {s && (
        <div className="stats">
          <div className="stat"><b>{s.problems_total}</b><span>проблем</span></div>
          <div className="stat"><b>{s.resolved_total}</b><span>устранено</span></div>
          <div className="stat"><b>{s.events_total}</b><span>мероприятий</span></div>
          <div className="stat"><b>{s.users_total}</b><span>пользователей</span></div>
          <div className="stat"><b>{money(s.funds_raised)}</b><span>привлечено</span></div>
          <div className="stat"><b>{money(s.payouts_total)}</b><span>выплачено</span></div>
        </div>
      )}
      <p><Link to="/stats">Подробная статистика →</Link></p>
      <form className="card form" onSubmit={broadcast} style={{ maxWidth: 560 }}>
        <h3>Общее уведомление всем пользователям</h3>
        <input required placeholder="Заголовок" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea rows={2} placeholder="Текст" value={body} onChange={(e) => setBody(e.target.value)} />
        <button className="btn">Отправить</button>
        {sent !== null && <span className="small">✔ Отправлено {sent} пользователям</span>}
      </form>
    </>
  );
}

function Approvals() {
  const [data, setData] = useState<{ events: EventItem[]; reports: EventItem[] } | null>(null);
  useEffect(() => { api<{ events: EventItem[]; reports: EventItem[] }>("/admin/approvals").then(setData); }, []);
  if (!data) return null;
  return (
    <div className="grid-2">
      <section>
        <h3>Сметы на согласовании ({data.events.length})</h3>
        {data.events.length === 0 && <p className="muted">Нет</p>}
        {data.events.map((e) => (
          <Link key={e.id} to={`/events/${e.id}`} className="ecard"><b>{e.title}</b><div className="small">Организатор: {e.organizer.name} · {money(e.goal_amount)}</div></Link>
        ))}
      </section>
      <section>
        <h3>Финансовые отчёты на проверке ({data.reports.length})</h3>
        {data.reports.length === 0 && <p className="muted">Нет</p>}
        {data.reports.map((e) => (
          <Link key={e.id} to={`/events/${e.id}`} className="ecard"><b>{e.title}</b><div className="small">Собрано {money(e.collected)}</div></Link>
        ))}
      </section>
    </div>
  );
}

function UserRow({ u, onSaved }: { u: User; onSaved: () => void }) {
  const { districts } = useAuth();
  const dialog = useDialog();
  const [role, setRole] = useState(u.role);
  const [ds, setDs] = useState<number[]>(u.district_ids);
  const [error, setError] = useState<string | null>(null);
  const dirty = role !== u.role || ds.join() !== u.district_ids.join();

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); onSaved(); } catch (x) { setError((x as Error).message); }
  };

  return (
    <tr className={u.is_active ? "" : "blocked"}>
      <td data-label="ID" className="st-id">{u.id}</td>
      <td data-label="Имя" className="st-title">{u.name}{error && <div className="small" style={{ color: "var(--danger)" }}>{error}</div>}</td>
      <td data-label="Почта" className="small">{u.email}</td>
      <td data-label="Роль">
        <select value={role} onChange={(e) => setRole(e.target.value as User["role"])}>
          {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </td>
      <td data-label="Районы">
        {role === "moderator" ? districts.map((d) => (
          <label key={d.id} className="check small">
            <input type="checkbox" checked={ds.includes(d.id)} onChange={() => setDs(ds.includes(d.id) ? ds.filter((x) => x !== d.id) : [...ds, d.id])} />{d.name}
          </label>
        )) : <span className="muted small">—</span>}
      </td>
      <td className="nowrap st-actions">
        {dirty && <button className="btn btn-sm" onClick={() => run(() => api(`/admin/users/${u.id}/role`, { method: "PUT", body: { role, district_ids: ds } }))}>Сохранить</button>}{" "}
        <button className={u.is_active ? "btn btn-sm btn-outline" : "btn btn-sm"}
          onClick={async () => {
            if (u.is_active && !(await dialog.confirm({ title: `Заблокировать ${u.name}?`, text: "Пользователь не сможет войти, пока его не разблокируют.", confirmText: "Заблокировать", danger: true }))) return;
            run(() => api(`/admin/users/${u.id}/active`, { method: "PUT", body: { is_active: !u.is_active } }));
          }}>
          {u.is_active ? "Заблокировать" : "Разблокировать"}
        </button>
      </td>
    </tr>
  );
}

function Users() {
  const [users, setUsers] = useState<User[]>([]);
  const [q, setQ] = useState("");
  const load = useCallback(() => { api<User[]>("/admin/users", { params: { q } }).then(setUsers); }, [q]);
  useEffect(load, [load]);
  return (
    <>
      <input placeholder="Поиск по имени или почте" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 360, marginBottom: 10 }} />
      <div className="table-wrap">
        <table className="table stack-table">
          <thead><tr><th>ID</th><th>Имя</th><th>Почта</th><th>Роль</th><th>Районы модератора</th><th></th></tr></thead>
          <tbody>{users.map((u) => <UserRow key={`${u.id}-${u.role}-${u.is_active}-${u.district_ids.join()}`} u={u} onSaved={load} />)}</tbody>
        </table>
      </div>
    </>
  );
}

function Dictionaries() {
  const { districts, categories } = useAuth();
  const dialog = useDialog();
  const [ds, setDs] = useState<District[]>(districts);
  const [cs, setCs] = useState<Category[]>(categories);
  const [dName, setDName] = useState(""); const [lat, setLat] = useState("42.87"); const [lng, setLng] = useState("74.6");
  const [cName, setCName] = useState(""); const [color, setColor] = useState("#2e7d32");
  const [error, setError] = useState<string | null>(null);
  const reload = () => { api<District[]>("/districts").then(setDs); api<Category[]>("/categories").then(setCs); };
  const run = async (fn: () => Promise<unknown>) => { setError(null); try { await fn(); reload(); } catch (x) { setError((x as Error).message); } };

  return (
    <div className="grid-2">
      <section className="card">
        <h3>Районы</h3>
        <ul className="plain">
          {ds.map((d) => (
            <li key={d.id} className="row-between">
              <span>{d.name} <span className="small muted">({d.center_lat.toFixed(3)}, {d.center_lng.toFixed(3)})</span></span>
              <span className="nowrap">
                <button className="link-btn small" onClick={async () => {
                  const name = await dialog.prompt({ title: "Переименовать район", label: "Название", initial: d.name, confirmText: "Сохранить" });
                  if (name) run(() => api(`/admin/districts/${d.id}`, { method: "PUT", body: { name, center_lat: d.center_lat, center_lng: d.center_lng } }));
                }}>изменить</button>{" · "}
                <button className="link-btn small" onClick={async () => { if (await dialog.confirm({ title: `Удалить район «${d.name}»?`, danger: true, confirmText: "Удалить" })) run(() => api(`/admin/districts/${d.id}`, { method: "DELETE" })); }}>удалить</button>
              </span>
            </li>
          ))}
        </ul>
        <form className="row gap wrap" onSubmit={(e) => { e.preventDefault(); run(() => api("/admin/districts", { method: "POST", body: { name: dName, center_lat: Number(lat), center_lng: Number(lng) } })).then(() => setDName("")); }}>
          <input required placeholder="Новый район" value={dName} onChange={(e) => setDName(e.target.value)} style={{ flex: 2 }} />
          <input required type="number" step="0.0001" value={lat} onChange={(e) => setLat(e.target.value)} style={{ width: 90 }} title="Широта центра" />
          <input required type="number" step="0.0001" value={lng} onChange={(e) => setLng(e.target.value)} style={{ width: 90 }} title="Долгота центра" />
          <button className="btn btn-sm">Добавить</button>
        </form>
      </section>
      <section className="card">
        <h3>Категории проблем</h3>
        <ul className="plain">
          {cs.map((c) => (
            <li key={c.id} className="row-between">
              <span><i className="dot" style={{ background: c.color }} />{c.name}</span>
              <span className="nowrap">
                <button className="link-btn small" onClick={async () => {
                  const name = await dialog.prompt({ title: "Переименовать категорию", label: "Название", initial: c.name, confirmText: "Сохранить" });
                  if (name) run(() => api(`/admin/categories/${c.id}`, { method: "PUT", body: { name, color: c.color } }));
                }}>изменить</button>{" · "}
                <button className="link-btn small" onClick={async () => { if (await dialog.confirm({ title: `Удалить категорию «${c.name}»?`, danger: true, confirmText: "Удалить" })) run(() => api(`/admin/categories/${c.id}`, { method: "DELETE" })); }}>удалить</button>
              </span>
            </li>
          ))}
        </ul>
        <form className="row gap" onSubmit={(e) => { e.preventDefault(); run(() => api("/admin/categories", { method: "POST", body: { name: cName, color } })).then(() => setCName("")); }}>
          <input required placeholder="Новая категория" value={cName} onChange={(e) => setCName(e.target.value)} />
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} style={{ width: 48, padding: 2 }} />
          <button className="btn btn-sm">Добавить</button>
        </form>
      </section>
      <ErrorText error={error} />
      <p className="small muted">Изменения справочников видны пользователям после обновления страницы.</p>
    </div>
  );
}

function FinanceTab() {
  const dialog = useDialog();
  const [f, setF] = useState<{ donations: Donation[]; payouts: Payout[]; events: EventItem[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ donations: Donation[]; payouts: Payout[]; events: EventItem[] }>("/admin/finance").then(setF);
  useEffect(() => { load(); }, []);
  if (!f) return null;
  const refund = async (id: number) => {
    if (!(await dialog.confirm({ title: "Вернуть взнос спонсору?", text: "Деньги вернутся спонсору, сумма сбора уменьшится.", confirmText: "Вернуть", danger: true }))) return;
    try { await api(`/admin/donations/${id}/refund`, { method: "POST" }); load(); } catch (x) { setError((x as Error).message); }
  };
  return (
    <>
      <h3>Финансируемые мероприятия</h3>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Мероприятие</th><th>Статус</th><th>Цель</th><th>Собрано</th></tr></thead>
          <tbody>{f.events.map((e) => (
            <tr key={e.id}><td><Link to={`/events/${e.id}`}>{e.title}</Link></td><td>{EVENT_STATUS[e.status]}</td><td>{money(e.goal_amount)}</td><td>{money(e.collected)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <h3>Взносы</h3>
      <ErrorText error={error} />
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Дата</th><th>Спонсор</th><th>Мероприятие</th><th>Сумма</th><th>Статус</th><th></th></tr></thead>
          <tbody>{f.donations.map((d) => (
            <tr key={d.id}><td>{fmtDateTime(d.created_at)}</td><td>{d.sponsor_name}{d.is_anonymous && " (аноним)"}</td><td>{d.event_title}</td>
              <td>{money(d.amount)}</td><td>{PAYMENT_STATUS[d.status]}</td>
              <td>{d.status === "confirmed" && <button className="link-btn small" onClick={() => refund(d.id)}>возврат</button>}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <h3>Выплаты исполнителям</h3>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Дата</th><th>Исполнитель</th><th>Мероприятие</th><th>Сумма</th><th>Статус</th></tr></thead>
          <tbody>{f.payouts.map((p) => (
            <tr key={p.id}><td>{fmtDateTime(p.created_at)}</td><td>{p.executor.name}</td><td>{p.event_title}</td><td>{money(p.amount)}</td><td>{PAYOUT_STATUS[p.status]}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

const TARGET_LINK: Record<string, (id: number) => string> = {
  problem: (id) => `/problems/${id}`, event: (id) => `/events/${id}`, comment: () => "#",
};
const TARGET_RU: Record<string, string> = { problem: "Проблема", event: "Мероприятие", comment: "Комментарий" };

function OrganizerRequests() {
  const dialog = useDialog();
  const [items, setItems] = useState<OrganizerRequest[]>([]);
  const [status, setStatus] = useState("pending");
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<OrganizerRequest[]>("/admin/organizer-requests", { params: { status } }).then(setItems).catch((x) => setError(x.message));
  }, [status]);
  useEffect(load, [load]);

  const review = async (r: OrganizerRequest, approve: boolean) => {
    const comment = await dialog.prompt({
      title: approve ? `Одобрить: ${r.user.name}` : `Отклонить: ${r.user.name}`,
      label: approve ? "Комментарий (необязательно)" : "Причина отказа (житель её увидит)",
      multiline: true, confirmText: approve ? "Одобрить" : "Отклонить",
    });
    if (comment === null) return;
    setError(null);
    try {
      await api(`/admin/organizer-requests/${r.id}/review`, { method: "POST", body: { approve, comment } });
      load();
    } catch (x) { setError((x as Error).message); }
  };

  return (
    <>
      <p className="small muted">Субботники может проводить любой житель. Роль организатора нужна только для сборов средств —
        одобряйте тех, кому готовы доверить чужие деньги.</p>
      <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 220, marginBottom: 10 }}>
        <option value="pending">На рассмотрении</option><option value="approved">Одобренные</option>
        <option value="rejected">Отклонённые</option><option value="">Все</option>
      </select>
      <ErrorText error={error} />
      {items.length === 0 && <p className="muted">Заявок нет</p>}
      {items.map((r) => (
        <div key={r.id} className="card">
          <div className="row-between">
            <b>{r.user.name}</b>
            <span className="small muted">{r.phone} · {fmtDateTime(r.created_at)}</span>
          </div>
          <p>{r.about}</p>
          <p className="small">Провёл мероприятий: <b>{r.events_organized}</b>, из них завершено: <b>{r.events_completed}</b></p>
          {r.comment && <p className="small muted">Комментарий: {r.comment}</p>}
          {r.status === "pending" && (
            <div className="row gap wrap">
              <button className="btn btn-sm" onClick={() => review(r, true)}>Одобрить</button>
              <button className="btn btn-sm btn-outline" onClick={() => review(r, false)}>Отклонить</button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function Complaints() {
  const dialog = useDialog();
  const [items, setItems] = useState<Complaint[]>([]);
  const [status, setStatus] = useState("open");
  const load = useCallback(() => { api<Complaint[]>("/admin/complaints", { params: { status } }).then(setItems); }, [status]);
  useEffect(load, [load]);

  const resolve = async (c: Complaint, st: "resolved" | "rejected", hide: boolean) => {
    const resolution = await dialog.prompt({
      title: st === "resolved" ? (hide ? "Принять меры и скрыть" : "Принять меры") : "Отклонить жалобу",
      label: "Комментарий к решению", multiline: true, confirmText: "Сохранить",
    });
    if (resolution === null) return;
    await api(`/admin/complaints/${c.id}/resolve`, { method: "POST", body: { status: st, resolution, hide_target: hide } });
    load();
  };

  return (
    <>
      <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ maxWidth: 220, marginBottom: 10 }}>
        <option value="open">Новые</option><option value="resolved">Приняты меры</option><option value="rejected">Отклонены</option><option value="">Все</option>
      </select>
      {items.length === 0 && <p className="muted">Жалоб нет</p>}
      {items.map((c) => (
        <div key={c.id} className="card">
          <div className="row-between">
            <span><b>{TARGET_RU[c.target_type]} №{c.target_id}</b> {c.target_type !== "comment" && <Link to={TARGET_LINK[c.target_type](c.target_id)}>открыть</Link>}</span>
            <span className="small muted">{c.user.name} · {fmtDateTime(c.created_at)}</span>
          </div>
          <p>{c.text}</p>
          {c.resolution && <p className="small muted">Решение: {c.resolution}</p>}
          {c.status === "open" && (
            <div className="row gap wrap">
              <button className="btn btn-sm btn-danger" onClick={() => resolve(c, "resolved", true)}>
                {c.target_type === "comment" ? "Удалить комментарий" : c.target_type === "problem" ? "Отклонить проблему" : "Отменить мероприятие"}
              </button>
              <button className="btn btn-sm" onClick={() => resolve(c, "resolved", false)}>Принять без скрытия</button>
              <button className="btn btn-sm btn-outline" onClick={() => resolve(c, "rejected", false)}>Нарушений нет</button>
            </div>
          )}
        </div>
      ))}
    </>
  );
}

function Audit() {
  const [items, setItems] = useState<AuditEntry[]>([]);
  const [entity, setEntity] = useState("");
  useEffect(() => { api<AuditEntry[]>("/admin/audit", { params: { entity } }).then(setItems); }, [entity]);
  return (
    <>
      <select value={entity} onChange={(e) => setEntity(e.target.value)} style={{ maxWidth: 220, marginBottom: 10 }}>
        <option value="">Все объекты</option>
        {["problem", "event", "donation", "payout", "user", "district", "category"].map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <div className="table-wrap">
        <table className="table small">
          <thead><tr><th>Время</th><th>Пользователь</th><th>Действие</th><th>Объект</th><th>Детали</th></tr></thead>
          <tbody>{items.map((a) => (
            <tr key={a.id}><td className="nowrap">{fmtDateTime(a.created_at)}</td><td>{a.user?.name ?? "система"}</td><td>{a.action}</td>
              <td>{a.entity}{a.entity_id ? ` №${a.entity_id}` : ""}</td><td className="muted">{a.details ? JSON.stringify(a.details) : ""}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}
