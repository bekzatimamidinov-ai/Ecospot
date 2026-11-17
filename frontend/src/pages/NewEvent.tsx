import { FormEvent, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { ErrorText } from "../components/common";
import MapView from "../components/MapView";
import { EXPENSE_KIND, money } from "../labels";
import { EventItem, ProblemItem } from "../types";

interface Row { kind: string; title: string; amount: string }

export default function NewEvent() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const [problems, setProblems] = useState<ProblemItem[]>([]);
  const [problemId, setProblemId] = useState(sp.get("problem") ?? "");
  const [type, setType] = useState(sp.get("type") === "funded" ? "funded" : "volunteer");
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

  useEffect(() => {
    api<ProblemItem[]>("/problems", { params: { status: ["confirmed", "planned", "in_progress"] } }).then(setProblems);
  }, []);

  const problem = problems.find((p) => String(p.id) === problemId);
  useEffect(() => { if (problem && !address) setAddress(problem.address); }, [problem]); // eslint-disable-line

  const total = estimate.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const setRow = (i: number, patch: Partial<Row>) => setEstimate(estimate.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const funded = type === "funded";
    try {
      const ev = await api<EventItem>("/events", {
        method: "POST",
        body: {
          title, description, problem_id: Number(problemId), type, address,
          starts_at: new Date(startsAt).toISOString(),
          works: works.split("\n").map((w) => w.trim()).filter(Boolean),
          max_participants: max, planned_result: result,
          estimate: funded ? estimate.filter((r) => r.title && r.amount).map((r) => ({ kind: r.kind, title: r.title, amount: r.amount })) : [],
          fundraising_deadline: funded ? deadline : null,
        },
      });
      nav(`/events/${ev.id}`);
    } catch (x) {
      setError((x as Error).message);
    }
  };

  return (
    <div className="container">
      <h2>Новое мероприятие</h2>
      <div className="grid-2">
        <form className="card form" onSubmit={submit}>
          <label>Подтверждённая проблема
            <select required value={problemId} onChange={(e) => setProblemId(e.target.value)}>
              <option value="">— выберите —</option>
              {problems.map((p) => <option key={p.id} value={p.id}>№{p.id} {p.title} ({p.district.name})</option>)}
            </select>
          </label>
          <div className="type-switch">
            <label className={type === "volunteer" ? "active" : ""}>
              <input type="radio" name="type" checked={type === "volunteer"} onChange={() => setType("volunteer")} />
              <b>🤝 Волонтёрское</b><span className="small muted">Участники работают добровольно, без оплаты</span>
            </label>
            <label className={type === "funded" ? "active" : ""}>
              <input type="radio" name="type" checked={type === "funded"} onChange={() => setType("funded")} />
              <b>💰 Финансируемое</b><span className="small muted">Сбор средств по смете, оплата исполнителей</span>
            </label>
          </div>
          <label>Название<input required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
          <label>Описание<textarea required minLength={10} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
          <label>Место проведения<input required value={address} onChange={(e) => setAddress(e.target.value)} /></label>
          <label>Дата и время<input type="datetime-local" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></label>
          <label>Список работ (по одной на строку)<textarea rows={3} value={works} onChange={(e) => setWorks(e.target.value)} /></label>
          <label>Максимум участников<input type="number" min={1} max={1000} value={max} onChange={(e) => setMax(Number(e.target.value))} /></label>
          <label>Планируемый результат<input value={result} onChange={(e) => setResult(e.target.value)} /></label>

          {type === "funded" && (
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
              <label>Срок сбора средств<input type="date" required value={deadline} onChange={(e) => setDeadline(e.target.value)} /></label>
              <p className="small muted">После отправки смета уходит на согласование администратору, затем открывается сбор средств.</p>
            </fieldset>
          )}
          <ErrorText error={error} />
          <button className="btn">{type === "funded" ? "Отправить на согласование" : "Опубликовать"}</button>
        </form>
        <MapView problems={problem ? [problem] : problems} center={problem ? [problem.lat, problem.lng] : undefined} zoom={problem ? 15 : 12} height={460} />
      </div>
    </div>
  );
}
