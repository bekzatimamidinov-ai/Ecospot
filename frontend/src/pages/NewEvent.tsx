import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { ErrorText } from "../components/common";
import MapView from "../components/MapView";
import { EXPENSE_KIND, money } from "../labels";
import { EventItem, Finance, ProblemItem } from "../types";

interface Row { kind: string; title: string; amount: string }

/** ISO-дата → значение для <input type="datetime-local"> в местном времени */
function toLocalInput(iso: string) {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Мероприятие: создание (/events/new) и правка организатором (/events/:id/edit). */
export default function NewEvent() {
  const { id } = useParams();
  const editing = !!id;
  const [orig, setOrig] = useState<EventItem | null>(null);
  const [sp] = useSearchParams();
  const { user } = useAuth();
  const canFund = user?.role === "organizer" || user?.role === "admin";
  const nav = useNavigate();
  const [problems, setProblems] = useState<ProblemItem[]>([]);
  const [problemId, setProblemId] = useState(sp.get("problem") ?? "");
  const [type, setType] = useState(sp.get("type") === "funded" && canFund ? "funded" : "volunteer");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [address, setAddress] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [works, setWorks] = useState("");
  const [max, setMax] = useState(20);
  const [result, setResult] = useState("");
  const [deadline, setDeadline] = useState("");
  const [estimate, setEstimate] = useState<Row[]>([{ kind: "works", title: "", amount: "" }]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Правка: подставляем данные мероприятия и смету
  useEffect(() => {
    if (!id) return;
    api<EventItem>(`/events/${id}`).then((ev) => {
      setOrig(ev);
      setProblemId(String(ev.problem_id)); setType(ev.type); setTitle(ev.title); setDescription(ev.description);
      setAddress(ev.address); setStartsAt(toLocalInput(ev.starts_at)); setWorks(ev.works.join("\n"));
      setMax(ev.max_participants); setResult(ev.planned_result); setDeadline(ev.fundraising_deadline ?? "");
      if (ev.type === "funded") {
        api<Finance>(`/events/${id}/finance`).then((f) => {
          if (f.estimate.length) setEstimate(f.estimate.map((i) => ({ kind: i.kind, title: i.title, amount: String(i.planned_amount) })));
        }).catch(() => {});
      }
    }).catch((x) => setError(x.message));
  }, [id]);

  useEffect(() => {
    api<ProblemItem[]>("/problems", { params: { status: ["confirmed", "planned", "in_progress"] } }).then(setProblems).catch(() => {});
  }, []);

  const problem = problems.find((p) => String(p.id) === problemId);
  useEffect(() => { if (problem && !address) setAddress(problem.address); }, [problem]); // eslint-disable-line

  const total = estimate.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const setRow = (i: number, patch: Partial<Row>) => setEstimate(estimate.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  // смету и срок сбора можно менять только до утверждения администратором
  const estimateEditable = !editing || orig?.status === "draft";
  // во время сбора срок можно продлить
  const canExtend = editing && orig?.status === "fundraising";
  const today = new Date().toISOString().slice(0, 10);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const funded = type === "funded";
    if (new Date(startsAt) <= new Date() && (!editing || toLocalInput(orig!.starts_at) !== startsAt))
      return setError("Дата и время мероприятия должны быть в будущем");
    if (funded && (estimateEditable || canExtend) && deadline && deadline > startsAt.slice(0, 10))
      return setError("Сбор средств должен закончиться не позже дня мероприятия");
    setBusy(true);
    try {
      const ev = await api<EventItem>(editing ? `/events/${id}` : "/events", {
        method: editing ? "PATCH" : "POST",
        body: {
          title, description, problem_id: Number(problemId), type, address,
          starts_at: new Date(startsAt).toISOString(),
          works: works.split("\n").map((w) => w.trim()).filter(Boolean),
          max_participants: max, planned_result: result,
          estimate: funded ? estimate.filter((r) => r.title && r.amount).map((r) => ({ kind: r.kind, title: r.title, amount: r.amount })) : [],
          fundraising_deadline: funded ? deadline : null,
        },
      });
      nav(`/events/${ev.id}`, { replace: editing, state: editing ? { notice: "Изменения сохранены. Участники получат уведомление, если изменились дата или место." } : undefined });
    } catch (x) {
      setError((x as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (editing && orig && ["completed", "cancelled"].includes(orig.status)) {
    return <div className="container narrow-wide"><p className="alert">Завершённое или отменённое мероприятие изменить нельзя.</p>
      <Link to={`/events/${id}`}>← К мероприятию</Link></div>;
  }

  return (
    <div className="container">
      {editing && <Link to={`/events/${id}`} className="small">← К мероприятию</Link>}
      <h2>{editing ? "Изменить мероприятие" : "Новое мероприятие"}</h2>
      {editing && orig?.review_comment && orig.status === "draft" && (
        <p className="alert warn">Администратор вернул смету: <b>{orig.review_comment}</b><br />Исправьте её, сохраните и снова отправьте на согласование.</p>
      )}
      <div className="grid-2">
        <form className="card form" onSubmit={submit}>
          <label>Подтверждённая проблема
            <select required disabled={editing} value={problemId} onChange={(e) => setProblemId(e.target.value)}>
              <option value="">— выберите —</option>
              {problems.map((p) => <option key={p.id} value={p.id}>№{p.id} {p.title} ({p.district.name})</option>)}
            </select>
          </label>
          <div className="type-switch" hidden={editing}>
            <label className={type === "volunteer" ? "active" : ""}>
              <input type="radio" name="type" checked={type === "volunteer"} onChange={() => setType("volunteer")} />
              <b>🤝 Волонтёрское</b><span className="small muted">Участники работают добровольно, без оплаты</span>
            </label>
            <label className={`${type === "funded" ? "active" : ""}${canFund ? "" : " disabled"}`}>
              <input type="radio" name="type" disabled={!canFund} checked={type === "funded"} onChange={() => setType("funded")} />
              <b>💰 Финансируемое</b><span className="small muted">{canFund
                ? "Сбор средств по смете, оплата исполнителей"
                : "Только для проверенных организаторов"}</span>
            </label>
          </div>
          {!canFund && !editing && (
            <p className="small muted">Субботник может провести любой житель. Чтобы открывать сборы средств,{" "}
              <Link to="/profile?tab=organizer">подайте заявку на роль организатора</Link>.</p>
          )}
          <label>Название<input required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Описание<textarea required minLength={10} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          <label>Место проведения<input required value={address} onChange={(e) => setAddress(e.target.value)} /></label>
          <label>Дата и время<input type="datetime-local" required min={toLocalInput(new Date().toISOString())} value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
          <label>Список работ (по одной на строку)<textarea rows={3} value={works} onChange={(e) => setWorks(e.target.value)} /></label>
          <label>Максимум участников<input type="number" min={1} max={1000} value={max} onChange={(e) => setMax(Number(e.target.value))} /></label>
          <label>Планируемый результат<input value={result} onChange={(e) => setResult(e.target.value)} /></label>

          {type === "funded" && !estimateEditable && (
            <p className="small muted">Смета уже утверждена администратором — её изменить нельзя.</p>
          )}
          {type === "funded" && canExtend && (
            <label>Срок сбора средств (можно продлить)
              <input type="date" required min={today} max={startsAt ? startsAt.slice(0, 10) : undefined} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </label>
          )}
          {type === "funded" && estimateEditable && (
            <fieldset className="estimate">
              <legend>Предварительная смета</legend>
              {estimate.map((r, i) => (
                <div key={i} className="row gap">
                  <select value={r.kind} onChange={(e) => setRow(i, { kind: e.target.value })} style={{ width: 140 }}>
                    {Object.entries(EXPENSE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <input placeholder="Статья" value={r.title} onChange={(e) => setRow(i, { title: e.target.value })} />
                  <input type="number" min={0.01} step="0.01" placeholder="Сумма" value={r.amount}
                    onChange={(e) => setRow(i, { amount: e.target.value })} style={{ width: 110 }} />
                  {estimate.length > 1 && <button type="button" className="link-btn" onClick={() => setEstimate(estimate.filter((_, j) => j !== i))}>✕</button>}
                </div>
              ))}
              <button type="button" className="btn btn-sm btn-outline" onClick={() => setEstimate([...estimate, { kind: "materials", title: "", amount: "" }])}>+ Статья</button>
              <p><b>Требуемая сумма: {money(total)}</b></p>
              <label>Срок сбора средств<input type="date" required min={today} max={startsAt ? startsAt.slice(0, 10) : undefined} value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
              <p className="small muted">{editing ? "После сохранения отправьте смету на согласование кнопкой на странице мероприятия."
                : "После отправки смета уходит на согласование администратору, затем открывается сбор средств."}</p>
            </fieldset>
          )}
          <ErrorText error={error} />
          <button className="btn btn-lg" disabled={busy}>{busy ? "Сохранение…" : editing ? "Сохранить изменения" : type === "funded" ? "Отправить на согласование" : "Опубликовать"}</button>
        </form>
        <MapView problems={problem ? [problem] : problems} center={problem ? [problem.lat, problem.lng] : undefined} zoom={problem ? 15 : 12} height={460} />
      </div>
    </div>
  );
}
