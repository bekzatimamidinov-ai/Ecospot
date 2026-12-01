import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { AuthorTrust, ErrorText, StatusBadge } from "../components/common";
import { useDialog } from "../components/dialog";
import { PRIORITY } from "../labels";
import { ProblemDetail, ProblemItem } from "../types";

type Action = "confirm" | "reject" | "request_info" | "extra_check" | "duplicate";

const ACTIONS: { key: Action; icon: string; title: string; hint: string }[] = [
  { key: "confirm", icon: "✔", title: "Подтвердить", hint: "Проблема реальна — она появится на карте как проверенная" },
  { key: "request_info", icon: "✎", title: "Запросить уточнения", hint: "Автор получит вопрос и сможет дополнить сообщение" },
  { key: "extra_check", icon: "📍", title: "Проверить на месте", hint: "Нужен выезд — сообщение останется в очереди" },
  { key: "duplicate", icon: "⧉", title: "Дубликат", hint: "Об этой проблеме уже сообщали" },
  { key: "reject", icon: "✖", title: "Отклонить", hint: "Проблема не подтвердилась или сообщение некорректно" },
];

const COMMENT: Record<Action, { label: string; placeholder: string; required: boolean }> = {
  confirm: { label: "Комментарий (необязательно)", placeholder: "Например: проверено по фото", required: false },
  request_info: { label: "Что нужно уточнить у автора?", placeholder: "Например: пришлите фото ближе и точный адрес", required: true },
  extra_check: { label: "Комментарий (необязательно)", placeholder: "Например: выезд запланирован на пятницу", required: false },
  duplicate: { label: "Комментарий (необязательно)", placeholder: "", required: false },
  reject: { label: "Причина отклонения (автор её увидит)", placeholder: "Например: на фото нет признаков свалки", required: true },
};

export default function ModerationPanel({ problem, onDone }: { problem: ProblemDetail; onDone: () => void }) {
  const dialog = useDialog();
  const [similar, setSimilar] = useState<ProblemItem[]>([]);
  const [action, setAction] = useState<Action>("confirm");
  const [comment, setComment] = useState("");
  const [priority, setPriority] = useState(String(problem.priority || 2));
  const [duplicateOf, setDuplicateOf] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<ProblemItem[]>(`/problems/${problem.id}/similar`).then(setSimilar).catch(() => {});
  }, [problem.id]);

  const noPhoto = problem.photos.length === 0;

  // Фото с места (после выезда) — модератор добавляет его сам
  const uploadPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setError(null);
    const fd = new FormData();
    Array.from(files).forEach((f) => fd.append("files", f));
    try {
      await api(`/problems/${problem.id}/photos`, { method: "POST", form: fd });
      onDone();
    } catch (e) { setError(`Фото не загрузилось: ${(e as Error).message}`); }
  };

  const c = COMMENT[action];
  const submit = async () => {
    setError(null);
    if (action === "confirm" && noPhoto) return setError("Без фотографии подтвердить нельзя: запросите фото у автора или добавьте своё после проверки на месте");
    if (c.required && !comment.trim()) return setError(`Заполните поле «${c.label}»`);
    if (action === "duplicate" && !duplicateOf) return setError("Выберите исходное сообщение из похожих или укажите его номер");
    if (action === "reject" && !(await dialog.confirm({
      title: "Отклонить сообщение?", text: "Сообщение скроется с карты, автор получит причину отклонения.", confirmText: "Отклонить", danger: true,
    }))) return;
    setBusy(true);
    try {
      await api(`/problems/${problem.id}/moderate`, {
        method: "POST",
        body: { action, comment, priority: action === "confirm" ? Number(priority) : null, duplicate_of: duplicateOf ? Number(duplicateOf) : null },
      });
      setComment("");
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card moderation">
      <h3>🛡 Проверка сообщения</h3>
      <p className="small muted">
        Сверьте точку на карте с адресом, посмотрите фото и описание, проверьте похожие сообщения рядом.
      </p>
      <div className="queue-meta small">
        {problem.author_stats && <AuthorTrust name={problem.author.name} stats={problem.author_stats} />}
        <span className="muted" title="Другие жители подтвердили, что видели проблему">👍 поддержали: {problem.supports_count}</span>
        <span className={noPhoto ? "warn-text" : "muted"}>📷 {noPhoto ? "без фото" : `фото: ${problem.photos.length}`}</span>
      </div>
      {noPhoto && (
        <p className="alert warn small">
          Без фотографии сообщение нельзя подтвердить. Запросите фото у автора или проверьте на месте и добавьте своё.
        </p>
      )}
      <label className="small">📷 Добавить фото с места проверки
        <input type="file" accept="image/*" multiple onChange={(e) => { uploadPhotos(e.target.files); e.target.value = ""; }} />
      </label>
      <div className="small">
        <b>Похожие сообщения в радиусе ~300 м: </b>
        {similar.length === 0 ? <span className="muted">не найдены</span> : (
          <ul className="plain">
            {similar.map((s) => (
              <li key={s.id} className="row gap wrap">
                <Link to={`/problems/${s.id}`}>№{s.id} {s.title}</Link> <StatusBadge status={s.status} />
                <button className="link-btn" onClick={() => { setAction("duplicate"); setDuplicateOf(String(s.id)); }}>это оригинал</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="decision" role="radiogroup" aria-label="Решение">
        {ACTIONS.map((a) => (
          <button key={a.key} type="button" role="radio" aria-checked={action === a.key}
            className={`decision-opt ${a.key}${action === a.key ? " active" : ""}`}
            onClick={() => { setAction(a.key); setError(null); }}>
            <b>{a.icon} {a.title}</b><span className="small muted">{a.hint}</span>
          </button>
        ))}
      </div>

      <div className="form">
        {action === "confirm" && (
          <label>Приоритет устранения
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              {[1, 2, 3].map((p) => <option key={p} value={p}>{PRIORITY[p]}</option>)}
            </select>
          </label>
        )}
        {action === "duplicate" && (
          <label>Номер исходного сообщения
            <input type="number" min={1} placeholder="Например: 12" value={duplicateOf} onChange={(e) => setDuplicateOf(e.target.value)} />
          </label>
        )}
        <label>{c.label}
          <textarea rows={2} placeholder={c.placeholder} value={comment} onChange={(e) => setComment(e.target.value)} />
        </label>
        <ErrorText error={error} />
        <button className={action === "reject" ? "btn btn-danger" : "btn"} disabled={busy} onClick={submit}>
          {busy ? "Сохранение…" : `${ACTIONS.find((a) => a.key === action)!.title}`}
        </button>
      </div>
    </section>
  );
}
