import { FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { ErrorText, ProblemCard } from "../components/common";
import { EVENT_STATUS, fmtDate, fmtDateTime, money, PAYMENT_STATUS, PAYOUT_STATUS, ROLE } from "../labels";
import { Donation, EventItem, OrganizerRequest, Payout, ProblemItem, User } from "../types";

type Tab = "problems" | "supported" | "events" | "donations" | "works" | "organizer" | "settings";

export default function Profile() {
  const { user, districts, categories } = useAuth();
  const [mine, setMine] = useState<ProblemItem[]>([]);
  const [supported, setSupported] = useState<ProblemItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [organized, setOrganized] = useState<EventItem[]>([]);
  const [donations, setDonations] = useState<Donation[]>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [subD, setSubD] = useState<number[]>([]);
  const [subC, setSubC] = useState<number[]>([]);
  const [saved, setSaved] = useState(false);
  const [subError, setSubError] = useState<string | null>(null);
  const [sp] = useSearchParams();
  const [tab, setTab] = useState<Tab>((sp.get("tab") as Tab) || (user?.role === "executor" ? "works" : "problems"));

  const loadPayouts = () => api<Payout[]>("/payouts/mine").then(setPayouts).catch(() => {});
  useEffect(() => {
    api<ProblemItem[]>("/problems", { params: { mine: true } }).then(setMine).catch(() => {});
    api<ProblemItem[]>("/problems/supported").then(setSupported).catch(() => {});
    api<EventItem[]>("/events/participating").then(setEvents).catch(() => {});
    api<EventItem[]>("/events", { params: { mine: true } }).then(setOrganized).catch(() => {});
    api<Donation[]>("/donations/mine").then(setDonations).catch(() => {});
    loadPayouts();
    api<{ district_ids: number[]; category_ids: number[] }>("/subscriptions").then((s) => { setSubD(s.district_ids); setSubC(s.category_ids); });
  }, []);

  const toggle = (arr: number[], set: (v: number[]) => void, id: number) => {
    setSaved(false);
    set(arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);
  };

  const save = async () => {
    setSubError(null);
    try {
      await api("/subscriptions", { method: "PUT", body: { district_ids: subD, category_ids: subC } });
      setSaved(true);
    } catch (x) { setSubError(`Не удалось сохранить: ${(x as Error).message}`); }
  };

  if (!user) return null;
  const confirmedSum = donations.filter((d) => d.status === "confirmed").reduce((s, d) => s + d.amount, 0);
  const tabs: [Tab, string, boolean][] = [
    ["problems", `Мои сообщения (${mine.length})`, true],
    ["supported", `Поддержанные (${supported.length})`, true],
    ["events", `Мероприятия (${events.length + organized.length})`, true],
    ["donations", `Взносы (${donations.length})`, true],
    ["works", `Мои работы (${payouts.length})`, user.role === "executor" || payouts.length > 0],
    ["organizer", "Стать организатором", user.role === "user"],
    ["settings", "Настройки и подписки", true],
  ];

  return (
    <div className="container">
      <h2>Личный кабинет</h2>
      <div className="card profile-head">
        <div className="avatar avatar-lg">{user.name.trim().charAt(0).toUpperCase()}</div>
        <div>
          <h3>{user.name}</h3>
          <p className="small">{user.email}{user.phone && <> · {user.phone}</>}<br />Роль: <b>{ROLE[user.role]}</b><br />На платформе с {fmtDate(user.created_at)}</p>
          {donations.length > 0 && <p className="small">Вы поддержали мероприятия на сумму <b>{money(confirmedSum)}</b></p>}
        </div>
      </div>
      <div className="tabs scroll">
        {tabs.filter(([, , show]) => show).map(([k, label]) => (
          <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === "settings" && (
        <div className="card">
          <h3>Подписки на уведомления</h3>
          <p className="small muted">Вы будете получать уведомления о новых сообщениях в выбранных районах и категориях.</p>
          <b className="small">Районы</b>
          <div className="checks">
            {districts.map((d) => (
              <label key={d.id} className="check"><input type="checkbox" checked={subD.includes(d.id)} onChange={() => toggle(subD, setSubD, d.id)} />{d.name}</label>
            ))}
          </div>
          <b className="small">Категории</b>
          <div className="checks">
            {categories.map((c) => (
              <label key={c.id} className="check"><input type="checkbox" checked={subC.includes(c.id)} onChange={() => toggle(subC, setSubC, c.id)} />{c.name}</label>
            ))}
          </div>
          <button className="btn btn-sm" onClick={save}>Сохранить</button> {saved && <span className="small">✔ Сохранено</span>}
          <ErrorText error={subError} />
        </div>
      )}
      {tab === "problems" && <div className="cards">{mine.map((p) => <ProblemCard key={p.id} p={p} />)}{mine.length === 0 && <p className="muted">Вы ещё не сообщали о проблемах</p>}</div>}
      {tab === "supported" && <div className="cards">{supported.map((p) => <ProblemCard key={p.id} p={p} />)}{supported.length === 0 && <p className="muted">Вы ещё не поддержали ни одну проблему</p>}</div>}
      {tab === "events" && (
        <div>
          {organized.length > 0 && <h4>Организую</h4>}
          {organized.map((e) => <Link key={e.id} to={`/events/${e.id}`} className="ecard"><b>{e.title}</b><div className="small muted">{fmtDateTime(e.starts_at)} · {EVENT_STATUS[e.status]}</div></Link>)}
          <h4>Участвую</h4>
          {events.length === 0 && <p className="muted">Вы пока не записаны на мероприятия</p>}
          {events.map((e) => <Link key={e.id} to={`/events/${e.id}`} className="ecard"><b>{e.title}</b><div className="small muted">{fmtDateTime(e.starts_at)} · {EVENT_STATUS[e.status]}</div></Link>)}
        </div>
      )}
      {tab === "donations" && (
        <div className="table-wrap">
          {donations.length === 0 ? <p className="muted">Взносов пока нет. <Link to="/funding">Каталог мероприятий</Link></p> : (
            <table className="table">
              <thead><tr><th>Дата</th><th>Мероприятие</th><th>Сумма</th><th>Статус</th></tr></thead>
              <tbody>
                {donations.map((d) => (
                  <tr key={d.id}><td>{fmtDateTime(d.created_at)}</td><td><Link to={`/events/${d.event_id}`}>{d.event_title}</Link></td>
                    <td>{money(d.amount)}{d.is_anonymous && <span className="small muted"> (анонимно)</span>}</td><td>{PAYMENT_STATUS[d.status]}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {tab === "works" && (
        <div>
          {payouts.length === 0 && <p className="muted">Вам ещё не назначали работы</p>}
          {payouts.map((p) => <WorkCard key={p.id} p={p} onChange={loadPayouts} />)}
        </div>
      )}
      {tab === "settings" && <Settings user={user} />}
      {tab === "organizer" && user.role === "user" && <OrganizerApply phone={user.phone} />}
    </div>
  );
}

function WorkCard({ p, onChange }: { p: Payout; onChange: () => void }) {
  const [report, setReport] = useState(p.report ?? "");
  const [files, setFiles] = useState<FileList | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append("report", report);
    Array.from(files ?? []).forEach((f) => fd.append("files", f));
    try { await api(`/payouts/${p.id}/report`, { method: "POST", form: fd }); onChange(); } catch (x) { setError((x as Error).message); }
  };

  return (
    <div className="card">
      <div className="row-between"><Link to={`/events/${p.event_id}`}><b>{p.event_title}</b></Link><span className="chip">{PAYOUT_STATUS[p.status]}</span></div>
      <p className="small">{p.work_description} — <b>{money(p.amount)}</b></p>
      {p.review_comment && <p className="alert warn small">Комментарий организатора: {p.review_comment}</p>}
      {p.paid_at && <p className="small">✔ Оплачено {fmtDateTime(p.paid_at)}</p>}
      {p.status === "awaiting_review" && (
        <form className="form" onSubmit={submit}>
          <textarea required minLength={5} rows={2} placeholder="Отчёт о выполненных работах" value={report} onChange={(e) => setReport(e.target.value)} />
          <input type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(e.target.files)} />
          <ErrorText error={error} />
          <button className="btn btn-sm">{p.report ? "Обновить отчёт" : "Отправить отчёт"}</button>
        </form>
      )}
    </div>
  );
}

function Settings({ user }: { user: User }) {
  const { setUser } = useAuth();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone ?? "");
  const [emails, setEmails] = useState(user.email_notifications);
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      setUser(await api<User>("/auth/me", { method: "PATCH", body: { name, phone: phone || null, email_notifications: emails } }));
      setMsg("Профиль сохранён");
    } catch (x) { setError((x as Error).message); }
  };

  const changePw = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api("/auth/change-password", { method: "POST", body: { old_password: oldPw, new_password: newPw } });
      setOldPw(""); setNewPw(""); setMsg("Пароль изменён");
    } catch (x) { setError((x as Error).message); }
  };

  return (
    <div className="grid-2">
      <form className="card form" onSubmit={saveProfile}>
        <h3>Личные данные</h3>
        <label>Имя<input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label>Телефон<input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+996 …" /></label>
        <label className="check"><input type="checkbox" checked={emails} onChange={(e) => setEmails(e.target.checked)} />Дублировать уведомления на e-mail</label>
        <button className="btn btn-sm">Сохранить</button>
      </form>
      <form className="card form" onSubmit={changePw}>
        <h3>Смена пароля</h3>
        <label>Текущий пароль<input type="password" required value={oldPw} onChange={(e) => setOldPw(e.target.value)} /></label>
        <label>Новый пароль<input type="password" required minLength={6} value={newPw} onChange={(e) => setNewPw(e.target.value)} /></label>
        <button className="btn btn-sm">Изменить пароль</button>
      </form>
      {msg && <p className="alert ok">{msg}</p>}
      <ErrorText error={error} />
    </div>
  );
}

const REQ_STATUS: Record<OrganizerRequest["status"], string> = {
  pending: "На рассмотрении", approved: "Одобрена", rejected: "Отклонена",
};

/** Заявка на роль организатора: нужна только для сборов средств — субботник может провести любой. */
function OrganizerApply({ phone: initialPhone }: { phone: string | null }) {
  const [req, setReq] = useState<OrganizerRequest | null | undefined>(undefined);
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [about, setAbout] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api<OrganizerRequest | null>("/organizer-requests/my").then(setReq).catch(() => setReq(null)); }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      setReq(await api<OrganizerRequest>("/organizer-requests", { method: "POST", body: { phone, about } }));
      setAbout("");
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  };

  if (req === undefined) return null;
  return (
    <div className="grid-2">
      <div className="card">
        <h3>Кто может проводить мероприятия</h3>
        <p className="small"><b>🤝 Субботник</b> — любой житель. Создайте его прямо со страницы подтверждённой проблемы.</p>
        <p className="small"><b>💰 Сбор средств</b> — только проверенный организатор: через сбор проходят чужие деньги,
          поэтому администратор сначала проверяет, кто за ним стоит.</p>
        <p className="small muted">Проведённые субботники повышают шансы — администратор видит их в заявке.</p>
        <Link className="btn btn-sm btn-outline" to="/events/new">+ Провести субботник</Link>
      </div>
      <div className="card">
        {req && (
          <p className={req.status === "rejected" ? "alert" : req.status === "approved" ? "alert ok" : "alert warn"}>
            Заявка от {fmtDate(req.created_at)}: <b>{REQ_STATUS[req.status]}</b>
            {req.comment && <><br />Комментарий администратора: {req.comment}</>}
          </p>
        )}
        {req?.status === "pending" ? (
          <p className="small muted">Администратор рассмотрит заявку и пришлёт уведомление.</p>
        ) : (
          <form className="form" onSubmit={submit}>
            <h3>{req?.status === "rejected" ? "Подать заявку снова" : "Заявка на роль организатора"}</h3>
            <label>Телефон для связи<input required minLength={5} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+996 …" /></label>
            <label>О себе и планах
              <textarea required minLength={10} rows={4} value={about} onChange={(e) => setAbout(e.target.value)}
                placeholder="Что уже делали (субботники, инициативы), на что хотите собирать средства" />
            </label>
            <ErrorText error={error} />
            <button className="btn btn-sm" disabled={busy}>{busy ? "Отправка…" : "Отправить заявку"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
