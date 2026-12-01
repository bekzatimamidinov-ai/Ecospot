import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../auth";
import { loginHref, ProblemCard } from "../components/common";
import MapView, { BISHKEK } from "../components/MapView";
import { EVENT_TYPE, fmtDateTime, PRIORITY, PROBLEM_STATUS, VERIFIED } from "../labels";
import { EventItem, ProblemItem } from "../types";

type Tab = "problems" | "events";

/** Главный экран: карта на весь экран, поверх — панель поиска, фильтров и списка. */
export default function Home() {
  const { user, districts, categories } = useAuth();
  const [problems, setProblems] = useState<ProblemItem[]>([]);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [q, setQ] = useState("");
  const [districtId, setDistrictId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [status, setStatus] = useState("");
  const [priority, setPriority] = useState("");
  const [showEvents, setShowEvents] = useState(true);
  const [showFilters, setShowFilters] = useState(false);
  const [tab, setTab] = useState<Tab>("problems");
  const [listOpen, setListOpen] = useState(false); // телефон: список поверх карты
  const [hoverId, setHoverId] = useState<number | null>(null); // подсветка точки при наведении на карточку
  const [legendOpen] = useState(() => window.innerWidth > 900);

  useEffect(() => {
    const t = setTimeout(() => {
      api<ProblemItem[]>("/problems", {
        params: { q, district_id: districtId, category_id: categoryId, status: status ? [status] : undefined, priority },
      }).then(setProblems).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [q, districtId, categoryId, status, priority]);

  useEffect(() => {
    api<EventItem[]>("/events", { params: { upcoming: true, district_id: districtId } }).then(setEvents).catch(() => {});
  }, [districtId]);

  const district = districts.find((d) => String(d.id) === districtId);
  const center: [number, number] = district ? [district.center_lat, district.center_lng] : BISHKEK;
  const activeFilters = [districtId, categoryId, status, priority].filter(Boolean).length;
  const resetFilters = () => { setDistrictId(""); setCategoryId(""); setStatus(""); setPriority(""); };
  const newProblemHref = user ? "/problems/new" : loginHref("/problems/new");

  return (
    <div className={listOpen ? "home list-open" : "home"}>
      <section className={listOpen ? "home-panel open" : "home-panel"}>
        <div className="panel-head">
          <h1>Карта проблем Бишкека</h1>
          <p className="small muted">Нажмите на точку на карте или выберите проблему в списке, чтобы открыть подробности.</p>
        </div>
        <div className="search-row">
          <input type="search" placeholder="Поиск по названию или адресу…" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className={showFilters || activeFilters ? "filter-btn on" : "filter-btn"}
            onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters}>
            Фильтры{activeFilters > 0 && <span className="side-badge">{activeFilters}</span>}
          </button>
        </div>

        {showFilters && (
          <div className="filter-grid">
            <select value={districtId} onChange={(e) => setDistrictId(e.target.value)}>
              <option value="">Все районы</option>
              {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Все категории</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">Все статусы</option>
              {["pending", "extra_check", ...VERIFIED].map((s) => <option key={s} value={s}>{PROBLEM_STATUS[s].label}</option>)}
            </select>
            <select value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="">Любой приоритет</option>
              {[1, 2, 3].map((p) => <option key={p} value={p}>{PRIORITY[p]}</option>)}
            </select>
            <label className="check"><input type="checkbox" checked={showEvents} onChange={(e) => setShowEvents(e.target.checked)} /> Мероприятия на карте</label>
            {activeFilters > 0 && <button className="link-btn small" onClick={resetFilters}>Сбросить</button>}
          </div>
        )}

        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={tab === "problems"} className={tab === "problems" ? "active" : ""} onClick={() => setTab("problems")}>
            Проблемы <span className="muted">{problems.length}</span>
          </button>
          <button role="tab" aria-selected={tab === "events"} className={tab === "events" ? "active" : ""} onClick={() => setTab("events")}>
            Мероприятия <span className="muted">{events.length}</span>
          </button>
        </div>

        <div className="panel-list">
          {tab === "problems" && (
            problems.length === 0 ? <p className="muted center">Ничего не найдено</p>
              : problems.map((p) => (
                <div key={p.id} onMouseEnter={() => setHoverId(p.id)} onMouseLeave={() => setHoverId(null)}>
                  <ProblemCard p={p} />
                </div>
              ))
          )}
          {tab === "events" && (
            events.length === 0 ? <p className="muted center">Нет запланированных мероприятий</p>
              : events.map((e) => (
                <Link to={`/events/${e.id}`} key={e.id} className="ecard">
                  <div className="pcard-title">{e.title}</div>
                  <div className="small muted">{fmtDateTime(e.starts_at)} · {EVENT_TYPE[e.type]}</div>
                  <div className="small">👥 {e.participants_count}/{e.max_participants}{e.type === "funded" && <> · 💰 {Math.round((e.collected * 100) / (e.goal_amount || 1))}% собрано</>}</div>
                </Link>
              ))
          )}
        </div>
      </section>

      <div className="home-map">
      <MapView problems={problems} events={showEvents ? events : []} center={center} zoom={district ? 13 : 12}
        height="100%" highlightId={hoverId} />

      <details className="map-legend" open={legendOpen}>
        <summary>Что означают цвета</summary>
        {Object.entries(PROBLEM_STATUS).filter(([k]) => !["rejected", "duplicate"].includes(k)).map(([k, v]) => (
          <div key={k}><i style={{ background: v.color }} />{v.label}</div>
        ))}
        <div><i className="ev" />Мероприятие</div>
      </details>

      {/* Телефон: переключатель карта/список и кнопка создания */}
      <button className="view-toggle" onClick={() => setListOpen(!listOpen)}>
        {listOpen ? "🗺️ Карта" : `☰ Список · ${tab === "problems" ? problems.length : events.length}`}
      </button>
      <Link to={newProblemHref} className="fab" aria-label="Сообщить о проблеме" title="Сообщить о проблеме">+</Link>
      </div>
    </div>
  );
}
