import { FormEvent, ReactNode, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { api } from "../api";
import { fmtDate, PROBLEM_STATUS, VERIFIED } from "../labels";
import { AuthorStats, ProblemItem } from "../types";

/** Адрес входа с возвратом на страницу, откуда пришёл пользователь. */
export function loginHref(next: string) {
  return next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`;
}

export function LoginLink({ children, next }: { children: ReactNode; next?: string }) {
  const loc = useLocation();
  return <Link to={loginHref(next ?? loc.pathname + loc.search)}>{children}</Link>;
}

export function StatusBadge({ status }: { status: string }) {
  const s = PROBLEM_STATUS[status] ?? { label: status, color: "#999" };
  return <span className="badge" style={{ background: s.color }}>{s.label}</span>;
}

export function ProblemCard({ p }: { p: ProblemItem }) {
  return (
    <Link to={`/problems/${p.id}`} className="pcard">
      {p.photo ? <img src={p.photo} alt="" /> : <div className="pcard-noimg" style={{ background: p.category.color }}>🌿</div>}
      <div className="pcard-body">
        <div className="pcard-title">{p.title}</div>
        <div className="muted small">{p.district.name} · {p.category.name} · {fmtDate(p.created_at)}</div>
        <div className="row-between">
          <StatusBadge status={p.status} />
          <span className="small muted" title="Сколько людей поддержали">👍 {p.supports_count}</span>
        </div>
        {p.moderator_comment
          ? <div className="mod-note">💬 {p.moderator_comment}</div>
          : !VERIFIED.includes(p.status) && <div className="unverified">Не проверено модератором</div>}
      </div>
    </Link>
  );
}

/** Насколько можно доверять автору: итоги проверки его прошлых сообщений. */
export function AuthorTrust({ name, stats }: { name: string; stats: AuthorStats }) {
  const checked = stats.confirmed + stats.rejected + stats.duplicate;
  const tone = checked === 0 ? "" : stats.rejected > stats.confirmed ? " bad" : stats.rejected === 0 ? " good" : "";
  return (
    <span className={`trust${tone}`} title="Итоги проверки прошлых сообщений автора">
      👤 {name}: {checked === 0
        ? "первое сообщение"
        : <>подтверждено {stats.confirmed}, отклонено {stats.rejected}{stats.duplicate ? `, дубликатов ${stats.duplicate}` : ""}</>}
    </span>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? <p className="alert">{error}</p> : null;
}

export function ComplaintButton({ targetType, targetId, label = "Пожаловаться" }: { targetType: "problem" | "event" | "comment"; targetId: number; label?: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sent" | "error">("idle");
  const [msg, setMsg] = useState("");

  const send = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api("/complaints", { method: "POST", body: { target_type: targetType, target_id: targetId, text } });
      setState("sent");
    } catch (x) {
      setState("error");
      setMsg((x as Error).message);
    }
  };

  if (state === "sent") return <span className="small muted">✔ Жалоба отправлена администратору</span>;
  if (!open) return <button className="link-btn small muted" onClick={() => setOpen(true)}>⚑ {label}</button>;
  return (
    <form className="complaint" onSubmit={send}>
      <textarea required minLength={5} rows={2} placeholder="Опишите нарушение" value={text} onChange={(e) => setText(e.target.value)} />
      <div className="row gap">
        <button className="btn btn-sm btn-danger">Отправить жалобу</button>
        <button type="button" className="btn btn-sm btn-outline" onClick={() => setOpen(false)}>Отмена</button>
      </div>
      {state === "error" && <p className="alert">{msg}</p>}
    </form>
  );
}

export function Progress({ percent }: { percent: number }) {
  return <div className="progress"><div style={{ width: `${Math.min(100, percent)}%` }} /></div>;
}
