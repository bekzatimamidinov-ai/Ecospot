import { ReactNode } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { useAuth } from "./auth";
import Header from "./components/Header";
import BottomNav from "./components/BottomNav";
import { loginHref } from "./components/common";
import Home from "./pages/Home";
import AuthPage from "./pages/AuthPage";
import ProblemPage from "./pages/ProblemPage";
import NewProblem from "./pages/NewProblem";
import Moderation from "./pages/Moderation";
import Events from "./pages/Events";
import EventPage from "./pages/EventPage";
import NewEvent from "./pages/NewEvent";
import Notifications from "./pages/Notifications";
import Profile from "./pages/Profile";
import Funding from "./pages/Funding";
import Admin from "./pages/Admin";
import PayPage from "./pages/PayPage";
import Stats from "./pages/Stats";
import { ForgotPassword, ResetPassword } from "./pages/PasswordReset";
import { Role } from "./types";

const AUTH_PATHS = ["/login", "/register", "/forgot-password", "/reset-password"];

const loginUrl = (pathname: string, search: string) => loginHref(pathname + search);

function Protected({ children, roles }: { children: ReactNode; roles?: Role[] }) {
  const { user, ready } = useAuth();
  const loc = useLocation();
  if (!ready) return <div className="container">Загрузка…</div>;
  if (!user) return <Navigate to={loginUrl(loc.pathname, loc.search)} replace />;
  if (roles && !roles.includes(user.role)) return <div className="container"><p className="alert">Недостаточно прав для этой страницы.</p></div>;
  return <>{children}</>;
}

export default function App() {
  const { user, guest, ready } = useAuth();
  const loc = useLocation();
  const onAuthPage = AUTH_PATHS.includes(loc.pathname);

  // Стартовый экран: сначала вход, регистрация или «Продолжить как гость»
  if (ready && !user && !guest && !onAuthPage) return <Navigate to={loginUrl(loc.pathname, loc.search)} replace />;
  if (!ready && !onAuthPage) return <div className="container">Загрузка…</div>;

  // Стартовый экран входа показывается без шапки и панели разделов
  const startScreen = onAuthPage && loc.pathname !== "/reset-password" && loc.pathname !== "/forgot-password";

  return (
    <div className={startScreen ? undefined : "app-shell"}>
      {!startScreen && <Header />}
      <main className={startScreen ? undefined : "app-main"}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/register" element={<AuthPage />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/stats" element={<Stats />} />
          <Route path="/pay/:ref" element={<Protected><PayPage /></Protected>} />
          <Route path="/problems/new" element={<Protected><NewProblem /></Protected>} />
          <Route path="/problems/:id" element={<ProblemPage />} />
          <Route path="/problems/:id/edit" element={<Protected><NewProblem key="edit" /></Protected>} />
          <Route path="/moderation" element={<Protected roles={["moderator", "admin"]}><Moderation /></Protected>} />
          <Route path="/events" element={<Events />} />
          <Route path="/events/new" element={<Protected roles={["organizer", "admin"]}><NewEvent /></Protected>} />
          <Route path="/events/:id" element={<EventPage />} />
          <Route path="/events/:id/edit" element={<Protected roles={["organizer", "admin"]}><NewEvent key="edit" /></Protected>} />
          <Route path="/funding" element={<Funding />} />
          <Route path="/notifications" element={<Protected><Notifications /></Protected>} />
          <Route path="/profile" element={<Protected><Profile /></Protected>} />
          <Route path="/admin" element={<Protected roles={["admin"]}><Admin /></Protected>} />
          <Route path="*" element={<div className="container"><h2>Страница не найдена</h2></div>} />
        </Routes>
      </main>
      {!startScreen && <BottomNav />}
    </div>
  );
}
