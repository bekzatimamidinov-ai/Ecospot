import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { ErrorText } from "../components/common";
import MapView from "../components/MapView";
import { ProblemDetail } from "../types";

const EDITABLE = ["pending", "extra_check", "needs_info"];

/** Сообщение о проблеме: создание (/problems/new) и правка автором (/problems/:id/edit). */
export default function NewProblem() {
  const { id } = useParams();
  const editing = !!id;
  const { user, districts, categories } = useAuth();
  const nav = useNavigate();
  const [orig, setOrig] = useState<ProblemDetail | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [address, setAddress] = useState("");
  const [discovered, setDiscovered] = useState(new Date().toISOString().slice(0, 10));
  const [point, setPoint] = useState<[number, number] | null>(null);
  const [files, setFiles] = useState<FileList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Правка: подставляем текущие данные сообщения
  useEffect(() => {
    if (!id) return;
    api<ProblemDetail>(`/problems/${id}`).then((p) => {
      setOrig(p);
      setTitle(p.title); setDescription(p.description); setCategoryId(String(p.category.id));
      setDistrictId(String(p.district.id)); setAddress(p.address);
      setDiscovered(p.discovered_at ?? ""); setPoint([p.lat, p.lng]);
    }).catch((e) => setError(e.message));
  }, [id]);

  const useMyLocation = () => {
    if (!navigator.geolocation) return setError("Браузер не умеет определять местоположение — отметьте точку на карте");
    navigator.geolocation.getCurrentPosition(
      (pos) => { setError(null); setPoint([pos.coords.latitude, pos.coords.longitude]); },
      () => setError("Не удалось определить местоположение — отметьте точку на карте"),
    );
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!point) return setError("Отметьте место проблемы на карте — нажмите на нужную точку");
    if (!files?.length && !orig?.photos.length) return setError("Добавьте хотя бы одно фото — без него модератор не сможет подтвердить проблему");
    setBusy(true);
    setError(null);
    let p: ProblemDetail;
    try {
      p = await api<ProblemDetail>(editing ? `/problems/${id}` : "/problems", {
        method: editing ? "PUT" : "POST",
        body: {
          title, description, address, category_id: Number(categoryId),
          district_id: districtId ? Number(districtId) : null,
          lat: point[0], lng: point[1], discovered_at: discovered || null,
        },
      });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
      return;
    }
    // Сообщение уже сохранено: если фото не загрузились, не даём отправить его второй раз
    let notice: string | undefined;
    if (files && files.length) {
      const fd = new FormData();
      Array.from(files).forEach((f) => fd.append("files", f));
      try {
        await api(`/problems/${p.id}/photos`, { method: "POST", form: fd });
      } catch (err) {
        notice = `Сообщение сохранено, но фотографии не загрузились: ${(err as Error).message}. Добавьте их через «Изменить сообщение».`;
      }
    }
    nav(`/problems/${p.id}`, { replace: editing, state: { notice: notice ?? (editing ? "Изменения сохранены" : "Сообщение отправлено на проверку модератору") } });
  };

  if (editing && orig && (orig.author.id !== user?.id || !EDITABLE.includes(orig.status))) {
    return <div className="container narrow-wide"><p className="alert">Это сообщение уже проверено или принадлежит другому пользователю — изменить его нельзя.</p>
      <Link to={`/problems/${id}`}>← К сообщению</Link></div>;
  }

  return (
    <div className="container narrow-wide">
      {editing && <Link to={`/problems/${id}`} className="small">← К сообщению</Link>}
      <h2>{editing ? "Изменить сообщение" : "Сообщить об экологической проблеме"}</h2>
      {orig?.status === "needs_info" && orig.moderator_comment && (
        <p className="alert warn">Модератор просит уточнить: <b>{orig.moderator_comment.replace(/^Нужны уточнения:\s*/, "")}</b><br />
          После сохранения сообщение снова уйдёт на проверку.</p>
      )}
      <form className="card form" onSubmit={submit}>
        <div className="form-step">1. Где проблема?</div>
        <div className="row-between wrap gap">
          <span className={point ? "small" : "small muted"}>
            {point ? `✔ Точка отмечена: ${point[0].toFixed(5)}, ${point[1].toFixed(5)}` : "Нажмите на карту, чтобы отметить место"}
          </span>
          <button type="button" className="btn btn-sm btn-outline" onClick={useMyLocation}>📍 Я сейчас здесь</button>
        </div>
        <MapView height={300} onPick={(lat, lng) => { setError(null); setPoint([lat, lng]); }} picked={point} center={point ?? undefined} zoom={point ? 15 : 12} />
        <label>Адрес или ориентир<input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Например: ул. Ахунбаева, у моста" /></label>
        <label>Район Бишкека
          <select value={districtId} onChange={(e) => setDistrictId(e.target.value)}>
            <option value="">Определить автоматически по точке</option>
            {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>

        <div className="form-step">2. Что случилось?</div>
        <label>Название<input required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: свалка у реки" /></label>
        <label>Категория
          <select required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">— выберите —</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label>Описание<textarea required minLength={10} rows={4} value={description} onChange={(e) => setDescription(e.target.value)}
          placeholder="Что именно вы увидели, насколько большая проблема, как давно" /></label>
        <label>Дата обнаружения<input type="date" value={discovered} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDiscovered(e.target.value)} /></label>

        <div className="form-step">3. Фотографии</div>
        {orig && orig.photos.length > 0 && (
          <div className="photos">{orig.photos.map((u) => <img key={u} src={u} alt="" />)}</div>
        )}
        <label>{orig?.photos.length ? "Добавить ещё фото" : <>Хотя бы одно фото — <b>обязательно</b>: по нему модератор проверит, что проблема реальна</>} <span className="muted">(JPG/PNG/WebP, до 10)</span>
          <input type="file" accept="image/*" multiple onChange={(e) => setFiles(e.target.files)} />
        </label>

        {!editing && <p className="small muted">После отправки сообщение получит статус «Ожидает проверки» и будет проверено модератором района.</p>}
        <ErrorText error={error} />
        <button className="btn btn-lg" disabled={busy}>{busy ? "Сохранение…" : editing ? "Сохранить изменения" : "Отправить сообщение"}</button>
      </form>
    </div>
  );
}
