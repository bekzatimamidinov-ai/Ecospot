import { useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth";
import { AuthorTrust, ProblemCard } from "../components/common";
import MapView from "../components/MapView";
import { ModerationItem } from "../types";

export default function Moderation() {
  const { user, districts } = useAuth();
  const [queue, setQueue] = useState<ModerationItem[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api<ModerationItem[]>("/problems/moderation/queue").then(setQueue).finally(() => setLoaded(true));
  }, []);

  const myDistricts = user?.role === "admin" ? "все районы" : districts.filter((d) => user?.district_ids.includes(d.id)).map((d) => d.name).join(", ");

  return (
    <div className="container">
      <h2>Модерация сообщений</h2>
      <p className="muted">Закреплённые районы: <b>{myDistricts || "не назначены"}</b>. Сообщений на проверке: {queue.length}</p>
      <div className="grid-2">
        <div>
          {loaded && queue.length === 0 && <p className="muted">Очередь пуста 🎉</p>}
          {queue.map((p) => (
            <div key={p.id} className="queue-item">
              <ProblemCard p={p} />
              <div className="queue-meta small">
                <AuthorTrust name={p.author.name} stats={p.author_stats} />
                <span className={p.photos_count ? "muted" : "warn-text"}>📷 {p.photos_count ? `фото: ${p.photos_count}` : "без фото"}</span>
                <span className="muted" title="Другие жители подтвердили, что видели проблему">👍 поддержали: {p.supports_count}</span>
              </div>
            </div>
          ))}
        </div>
        <MapView problems={queue} height={480} />
      </div>
    </div>
  );
}
