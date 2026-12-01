import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../auth";
import { useUnread } from "../unread";
import { loginHref } from "./common";

/** Нижняя панель разделов — как в мобильном приложении (видна только на узких экранах). */
export default function BottomNav() {
  const { user } = useAuth();
  const { count } = useUnread();
  const loc = useLocation();

  return (
    <nav className="bottom-nav" aria-label="Разделы">
      <NavLink to="/" end><span className="bn-icon">🗺️</span><span>Карта</span></NavLink>
      <NavLink to="/events"><span className="bn-icon">🧹</span><span>События</span></NavLink>
      <NavLink to="/funding"><span className="bn-icon">💰</span><span>Сбор</span></NavLink>
      {user ? (
        <>
          <NavLink to="/notifications">
            <span className="bn-icon">🔔{count > 0 && <span className="badge-count">{count > 99 ? "99+" : count}</span>}</span>
            <span>Уведомления</span>
          </NavLink>
          <NavLink to="/profile"><span className="bn-icon">👤</span><span>Профиль</span></NavLink>
        </>
      ) : (
        <>
          <NavLink to="/stats"><span className="bn-icon">📊</span><span>Статистика</span></NavLink>
          <NavLink to={loginHref(loc.pathname + loc.search)}><span className="bn-icon">👤</span><span>Войти</span></NavLink>
        </>
      )}
    </nav>
  );
}
