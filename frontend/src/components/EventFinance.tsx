import { FormEvent, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { EXPENSE_KIND, fmtDate, fmtDateTime, money, PAYOUT_STATUS, PHOTO_KIND, REPORT_STATUS } from "../labels";
import { EventItem, Finance, Funding, ShortUser } from "../types";
import { ErrorText, LoginLink, Progress } from "./common";
import { useDialog } from "./dialog";

/* ---------- Карточка сбора средств (FR-13) ---------- */

export function FundingBlock({ e, onChange }: { e: EventItem; onChange: () => void }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState<Funding | null>(null);
  const [amount, setAmount] = useState("1000");
  const [anonymous, setAnonymous] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { api<Funding>(`/events/${e.id}/funding`).then(setF).catch(() => {}); }, [e.id, e.status, e.collected]);
  if (!f) return null;

  const donate = async (ev: FormEvent) => {
    ev.preventDefault();
    setError(null);
    try {
      const r = await api<{ checkout_url: string }>(`/events/${e.id}/donations`, { method: "POST", body: { amount, anonymous } });
      nav(r.checkout_url);
    } catch (x) {
      setError((x as Error).message);
      onChange();
    }
  };

  return (
    <section className="card funding">
      <h3>💰 Сбор средств</h3>
      <div className="row-between"><b className="big">{money(f.collected)}</b><span className="muted">из {money(f.goal)}</span></div>
      <Progress percent={f.percent} />
      <div className="funding-grid small">
        <div><span className="muted">Осталось собрать</span><b>{money(f.remaining)}</b></div>
        <div><span className="muted">Спонсоров</span><b>{f.sponsors_count}</b></div>
        <div><span className="muted">Срок сбора</span><b>{f.deadline ? `до ${fmtDate(f.deadline)}` : "—"}</b></div>
        <div><span className="muted">Собрано</span><b>{f.percent}%</b></div>
      </div>
      {e.fundraising_expired && <p className="alert warn small">Срок сбора истёк — новые взносы не принимаются.</p>}
      {f.status === "fundraising" && !e.fundraising_expired && (user ? (
        <form className="row gap wrap" onSubmit={donate}>
          <input type="number" min={1} step="0.01" required value={amount} onChange={(x) => setAmount(x.target.value)} style={{ width: 140 }} />
          <label className="check"><input type="checkbox" checked={anonymous} onChange={(x) => setAnonymous(x.target.checked)} />Анонимно</label>
          <button className="btn">Поддержать</button>
        </form>
      ) : <p className="small"><LoginLink>Войдите</LoginLink>, чтобы поддержать мероприятие.</p>)}
      <ErrorText error={error} />
      <p className="small muted">Оплата проходит через платёжный сервис — данные карты EcoSpot не получает. Учитываются только подтверждённые платежи.</p>
      {f.donations.length > 0 && (
        <details>
          <summary className="small">Последние взносы ({f.donations.length})</summary>
          <ul className="small plain">
            {f.donations.map((d) => (
              <li key={d.id}>{d.sponsor_name ?? "Анонимный спонсор"} — {money(d.amount)} <span className="muted">{d.confirmed_at && fmtDate(d.confirmed_at)}</span></li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/* ---------- Финансы: смета, расходы, выплаты, отчёт (FR-12, FR-15, FR-16) ---------- */

export function FinancePanel({ e, isOrganizer, onChange }: { e: EventItem; isOrganizer: boolean; onChange: () => void }) {
  const { user } = useAuth();
  const dialog = useDialog();
  const [fin, setFin] = useState<Finance | null>(null);
  const [executors, setExecutors] = useState<ShortUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { api<Finance>(`/events/${e.id}/finance`).then(setFin).catch(() => {}); }, [e.id]);
  useEffect(load, [load, e.status]);
  useEffect(() => {
    if (isOrganizer) api<ShortUser[]>("/users/executors").then(setExecutors).catch(() => {});
  }, [isOrganizer]);
  if (!fin) return null;

  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try { await fn(); load(); onChange(); } catch (x) { setError((x as Error).message); }
  };

  const canSpend = isOrganizer && ["funded", "in_progress", "awaiting_review"].includes(e.status);
  const isAdmin = user?.role === "admin";

  return (
    <section className="card">
      <h3>📊 Финансы мероприятия</h3>
      <div className="stats compact">
        <div className="stat"><b>{money(fin.approved_total || fin.estimate_total)}</b><span>смета</span></div>
        <div className="stat"><b>{money(fin.income)}</b><span>поступило</span></div>
        <div className="stat"><b>{money(fin.expenses_total)}</b><span>расходы</span></div>
        <div className="stat"><b>{money(fin.payouts_paid)}</b><span>выплачено</span></div>
        <div className="stat"><b>{money(fin.balance)}</b><span>остаток</span></div>
      </div>

      <h4>Смета</h4>
      <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Статья</th><th>Тип</th><th>План</th><th>Утверждено</th></tr></thead>
          <tbody>
            {fin.estimate.map((i) => (
              <tr key={i.id}><td>{i.title}</td><td>{EXPENSE_KIND[i.kind]}</td><td>{money(i.planned_amount)}</td><td>{i.approved_amount != null ? money(i.approved_amount) : "—"}</td></tr>
            ))}
            <tr><td colSpan={2}><b>Итого</b></td><td><b>{money(fin.estimate_total)}</b></td><td><b>{fin.approved_total ? money(fin.approved_total) : "—"}</b></td></tr>
          </tbody>
        </table>
      </div>

      <h4>Расходы</h4>
      {fin.expenses.length === 0 && <p className="small muted">Расходов пока нет</p>}
      <ul className="plain small">
        {fin.expenses.map((x) => (
          <li key={x.id}>{fmtDate(x.created_at)} · {EXPENSE_KIND[x.kind]} · {x.title} — <b>{money(x.amount)}</b>
            {x.document_url && <> · <a href={x.document_url} target="_blank" rel="noreferrer">документ</a></>}</li>
        ))}
      </ul>
      {canSpend && <ExpenseForm eventId={e.id} run={run} />}

      <h4>Исполнители и выплаты</h4>
      {fin.payouts.length === 0 && <p className="small muted">Исполнители не назначены</p>}
      {fin.payouts.map((p) => (
        <div key={p.id} className="payout">
          <div className="row-between"><b>{p.executor.name}</b><span className="chip">{PAYOUT_STATUS[p.status]}</span></div>
          <div className="small">{p.work_description} — <b>{money(p.amount)}</b></div>
          {p.report && <div className="small">📄 Отчёт исполнителя: {p.report}</div>}
          {p.documents.length > 0 && <div className="small">{p.documents.map((d, i) => <a key={d} href={d} target="_blank" rel="noreferrer">файл {i + 1} </a>)}</div>}
          {p.review_comment && <div className="small muted">Комментарий проверки: {p.review_comment}</div>}
          {p.paid_at && <div className="small muted">Оплачено {fmtDateTime(p.paid_at)}</div>}
          {isOrganizer && p.status === "awaiting_review" && p.report && (
            <div className="row gap">
              <button className="btn btn-sm" onClick={() => run(() => api(`/payouts/${p.id}/review`, { method: "POST", body: { approve: true } }))}>Принять работы</button>
              <button className="btn btn-sm btn-outline" onClick={async () => {
                const comment = await dialog.prompt({ title: "Вернуть работы на доработку", label: "Что нужно доработать?", multiline: true, confirmText: "Вернуть" });
                if (comment) run(() => api(`/payouts/${p.id}/review`, { method: "POST", body: { approve: false, comment } }));
              }}>На доработку</button>
            </div>
          )}
          {isOrganizer && ["awaiting_payout", "error"].includes(p.status) && (
            <button className="btn btn-sm" onClick={async () => {
              if (await dialog.confirm({ title: `Выплатить ${money(p.amount)}?`, text: `Получатель: ${p.executor.name}. Деньги будут переведены исполнителю — отменить выплату нельзя.`, confirmText: "Выплатить" }))
                run(() => api(`/payouts/${p.id}/pay`, { method: "POST" }));
            }}>Выплатить {money(p.amount)}</button>
          )}
        </div>
      ))}
      {isOrganizer && ["funded", "in_progress"].includes(e.status) && <PayoutForm eventId={e.id} executors={executors} run={run} />}

      <h4>Итоговый финансовый отчёт</h4>
      {fin.report ? (
        <div className="card inner">
          <div className="row-between"><b>{REPORT_STATUS[fin.report.status]}</b><span className="small muted">{fmtDateTime(fin.report.submitted_at)}</span></div>
          <div className="small">Поступления: {money(fin.report.total_income)} · Расходы и выплаты: {money(fin.report.total_expenses)} · Остаток: {money(fin.report.balance)}</div>
          {fin.report.comment && <p className="small">{fin.report.comment}</p>}
          {fin.report.documents.map((d, i) => <a key={d} className="small" href={d} target="_blank" rel="noreferrer">документ {i + 1} </a>)}
          {fin.report.review_comment && <p className="small muted">Комментарий проверяющего: {fin.report.review_comment}</p>}
          {isAdmin && fin.report.status === "submitted" && (
            <div className="row gap">
              <button className="btn btn-sm" onClick={() => run(() => api(`/events/${e.id}/finance/report/review`, { method: "POST", body: { approve: true } }))}>Утвердить и опубликовать</button>
              <button className="btn btn-sm btn-outline" onClick={async () => {
                const comment = await dialog.prompt({ title: "Вернуть финансовый отчёт", label: "Что нужно исправить?", multiline: true, confirmText: "Вернуть" });
                if (comment) run(() => api(`/events/${e.id}/finance/report/review`, { method: "POST", body: { approve: false, comment } }));
              }}>Вернуть</button>
            </div>
          )}
        </div>
      ) : <p className="small muted">{e.status === "completed" ? "Отчёт ещё не опубликован" : "Публикуется после завершения мероприятия"}</p>}
      {isOrganizer && e.status === "completed" && fin.report?.status !== "approved" && fin.report?.status !== "submitted" && <ReportForm eventId={e.id} run={run} />}
      <ErrorText error={error} />
    </section>
  );
}

type Run = (fn: () => Promise<unknown>) => Promise<void>;

function ExpenseForm({ eventId, run }: { eventId: number; run: Run }) {
  const [kind, setKind] = useState("materials");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append("kind", kind); fd.append("title", title); fd.append("amount", amount);
    if (file) fd.append("document", file);
    run(() => api(`/events/${eventId}/expenses`, { method: "POST", form: fd })).then(() => { setTitle(""); setAmount(""); setFile(null); });
  };
  return (
    <form className="row gap wrap inline-form" onSubmit={submit}>
      <select value={kind} onChange={(e) => setKind(e.target.value)} style={{ width: 150 }}>
        {Object.entries(EXPENSE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <input required placeholder="Статья расхода" value={title} onChange={(e) => setTitle(e.target.value)} style={{ flex: 2, minWidth: 160 }} />
      <input required type="number" min={0.01} step="0.01" placeholder="Сумма" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 120 }} />
      <input type="file" accept="image/*,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} style={{ width: 220 }} />
      <button className="btn btn-sm">+ Расход</button>
    </form>
  );
}

function PayoutForm({ eventId, executors, run }: { eventId: number; executors: ShortUser[]; run: Run }) {
  const [executorId, setExecutorId] = useState("");
  const [amount, setAmount] = useState("");
  const [desc, setDesc] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(() => api(`/events/${eventId}/payouts`, { method: "POST", body: { executor_id: Number(executorId), amount, work_description: desc } }))
      .then(() => { setAmount(""); setDesc(""); });
  };
  return (
    <form className="row gap wrap inline-form" onSubmit={submit}>
      <select required value={executorId} onChange={(e) => setExecutorId(e.target.value)} style={{ width: 220 }}>
        <option value="">— исполнитель —</option>
        {executors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <input required minLength={5} placeholder="Перечень работ" value={desc} onChange={(e) => setDesc(e.target.value)} style={{ flex: 2, minWidth: 160 }} />
      <input required type="number" min={0.01} step="0.01" placeholder="Стоимость" value={amount} onChange={(e) => setAmount(e.target.value)} style={{ width: 120 }} />
      <button className="btn btn-sm">Назначить</button>
    </form>
  );
}

function ReportForm({ eventId, run }: { eventId: number; run: Run }) {
  const [comment, setComment] = useState("");
  const [files, setFiles] = useState<FileList | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append("comment", comment);
    Array.from(files ?? []).forEach((f) => fd.append("files", f));
    run(() => api(`/events/${eventId}/finance/report`, { method: "POST", form: fd }));
  };
  return (
    <form className="form" onSubmit={submit}>
      <textarea rows={2} placeholder="Пояснения к отчёту (например, куда направляется остаток)" value={comment} onChange={(e) => setComment(e.target.value)} />
      <input type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(e.target.files)} />
      <button className="btn btn-sm">Отправить итоговый отчёт на проверку</button>
    </form>
  );
}

/* ---------- Фото «до» / «после» (FR-11, FR-18) ---------- */

export function EventPhotos({ e, canUpload, onChange }: { e: EventItem; canUpload: boolean; onChange: () => void }) {
  const [kind, setKind] = useState("after");
  const [error, setError] = useState<string | null>(null);
  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    const fd = new FormData();
    fd.append("kind", kind);
    Array.from(files).forEach((f) => fd.append("files", f));
    try { await api(`/events/${e.id}/photos`, { method: "POST", form: fd }); onChange(); } catch (x) { setError((x as Error).message); }
  };
  if (!e.photos.length && !canUpload) return null;
  return (
    <section>
      <h3>Фотографии</h3>
      {(["before", "after", "document"] as const).map((k) => {
        const list = e.photos.filter((p) => p.kind === k);
        return list.length ? (
          <div key={k}>
            <b className="small">{PHOTO_KIND[k]}</b>
            <div className="photos">
              {list.map((p) => p.url.endsWith(".pdf")
                ? <a key={p.id} href={p.url} target="_blank" rel="noreferrer" className="chip">📄 PDF</a>
                : <a key={p.id} href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt="" /></a>)}
            </div>
          </div>
        ) : null;
      })}
      {canUpload && (
        <div className="row gap wrap">
          <select value={kind} onChange={(x) => setKind(x.target.value)} style={{ width: 140 }}>
            {Object.entries(PHOTO_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input type="file" multiple accept="image/*,application/pdf" onChange={(x) => upload(x.target.files)} />
        </div>
      )}
      <ErrorText error={error} />
    </section>
  );
}

