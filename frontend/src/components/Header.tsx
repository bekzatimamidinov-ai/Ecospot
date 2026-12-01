import { ReactNode, useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { ROLE } from "../labels";
import { useUnread } from "../unread";
import { loginHref } from "./common";

interface Item { to: string; icon: string; label: string; end?: boolean; badge?: number }

function SideLink({ to, icon, label, end, badge }: Item) {
  return (
    <NavLink to={to} end={end} className="side-link">
      <span className="side-icon">{icon}</span>
      <span className="grow">{label}</span>
      {!!badge && <span className="side-badge">{badge > 99 ? "99+" : badge}</span>}
    </NavLink>
  );
}

/**
 * Навигация приложения: на компьютере — боковая панель разделов,
 * на телефоне — верхняя полоса с меню «Ещё» (основные разделы в нижней панели).
 */
export default function Header() {
  const { user, logout } = useAuth();
  const { count: unread } = useUnread();
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();

  useEffect(() => { setOpen(false); }, [loc.pathname]);

  const staff = user && (user.role === "moderator" || user.role === "admin");
  const main: Item[] = [
    { to: "/", icon: "🗺️", label: "Карта", end: true },
    { to: "/events", icon: "🧹", label: "Мероприятия" },
    { to: "/funding", icon: "💰", label: "Сбор средств" },
    { to: "/stats", icon: "📊", label: "Статистика" },
  ];
  const personal: Item[] = user ? [
    { to: "/notifications", icon: "🔔", label: "Уведомления", badge: unread },
    { to: "/profile", icon: "👤", label: "Профиль" },
  ] : [];
  const work: Item[] = [
    ...(staff ? [{ to: "/moderation", icon: "🛡️", label: "Модерация" }] : []),
    ...(user?.role === "admin" ? [{ to: "/admin", icon: "⚙️", label: "Администрирование" }] : []),
  ];

  const doLogout = () => { logout(); nav("/"); };
  const account: ReactNode = user ? (
    <div className="side-user">
      <div className="avatar">{user.name.trim().charAt(0).toUpperCase()}</div>
      <div className="grow side-user-text">
        <b>{user.name}</b>
        <span className="small muted">{ROLE[user.role] ?? user.role}</span>
      </div>
      <button className="icon-btn" onClick={doLogout} title="Выйти" aria-label="Выйти">⎋</button>
    </div>
  ) : (
    <div className="side-guest">
      <Link to={loginHref(loc.pathname + loc.search)} className="btn">Войти</Link>
      <Link to="/register" className="btn btn-outline">Регистрация</Link>
    </div>
  );

  return (
    <>
      {/* Компьютер: боковая панель */}
      <aside className="sidebar">
        <Link to="/" className="logo"><img src="/icon.svg" alt="" />EcoSpot</Link>
        <nav className="side-nav">
          {main.map((i) => <SideLink key={i.to} {...i} />)}
          {personal.length > 0 && <div className="side-sep" />}
          {personal.map((i) => <SideLink key={i.to} {...i} />)}
          {work.length > 0 && <div className="side-title">Работа</div>}
          {work.map((i) => <SideLink key={i.to} {...i} />)}
        </nav>
        <Link to={user ? "/problems/new" : loginHref("/problems/new")} className="btn btn-lg side-cta">+ Сообщить о проблеме</Link>
        <div className="side-foot">{account}</div>
      </aside>

      {/* Телефон: верхняя полоса */}
      <header className="topbar">
        <Link to="/" className="logo"><img src="/icon.svg" alt="" />EcoSpot</Link>
        <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Ещё" aria-expanded={open}>{open ? "✕" : "☰"}</button>
        {open && (
          <>
            <div className="sheet-backdrop" onClick={() => setOpen(false)} />
            <div className="sheet">
              {account}
              <nav className="side-nav">
                <SideLink to="/stats" icon="📊" label="Статистика" />
                {work.map((i) => <SideLink key={i.to} {...i} />)}
              </nav>
            </div>
          </>
        )}
      </header>
    </>
  );
}
