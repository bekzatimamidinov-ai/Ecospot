import { FormEvent, useState } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth";
import { ErrorText } from "../components/common";

type Mode = "login" | "register";

/** Стартовый экран: вход, регистрация или продолжение без аккаунта (роль «Гость», п. 6.1 ТЗ). */
export default function AuthPage() {
  const { user, ready, login, register, continueAsGuest } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [sp] = useSearchParams();
  const next = sp.get("next") || "/";
  const [mode, setMode] = useState<Mode>(loc.pathname === "/register" ? "register" : "login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && user) return <Navigate to={next} replace />;

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    nav({ pathname: m === "login" ? "/login" : "/register", search: loc.search }, { replace: true });
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === "register") {
      if (password.length < 6) return setError("Пароль должен быть не короче 6 символов");
      if (password !== password2) return setError("Пароли не совпадают");
    }
    setBusy(true);
    try {
      if (mode === "login") await login(email, password);
      else await register(name, email, password);
      nav(mode === "register" && next === "/" ? "/profile" : next, { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const asGuest = () => {
    continueAsGuest();
    nav(next, { replace: true });
  };

  return (
    <div className="auth-screen">
      <div className="auth-box">
        <div className="auth-brand">
          <div className="auth-logo"><img src="/icon.svg" alt="" />EcoSpot</div>
          <p>Экологическая карта Бишкека: сообщайте о проблемах, участвуйте в уборках и поддерживайте мероприятия.</p>
        </div>

        <div className="auth-tabs" role="tablist">
          <button role="tab" aria-selected={mode === "login"} className={mode === "login" ? "active" : ""} onClick={() => switchMode("login")}>Вход</button>
          <button role="tab" aria-selected={mode === "register"} className={mode === "register" ? "active" : ""} onClick={() => switchMode("register")}>Регистрация</button>
        </div>

        <form className="form" onSubmit={submit}>
          {mode === "register" && (
            <label>Имя<input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>
          )}
          <label>Электронная почта<input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>Пароль
            <input type="password" required autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {mode === "register" && (
            <label>Повторите пароль<input type="password" required autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} /></label>
          )}
          <ErrorText error={error} />
          <button className="btn btn-lg" disabled={busy}>
            {busy ? "Подождите…" : mode === "login" ? "Войти" : "Зарегистрироваться"}
          </button>
          {mode === "login"
            ? <p className="small center"><Link to="/forgot-password">Забыли пароль?</Link></p>
            : <p className="small muted center">Уже есть аккаунт? <button type="button" className="link-btn" onClick={() => switchMode("login")}>Войти</button></p>}
        </form>

        <div className="auth-divider"><span>или</span></div>

        <button className="btn btn-outline btn-lg auth-guest" onClick={asGuest}>Продолжить как гость</button>
        <p className="small muted center">
          Гость может смотреть карту, сообщения о проблемах (непроверенные помечены), мероприятия и статистику.
          Чтобы сообщить о проблеме, записаться или поддержать мероприятие, нужен аккаунт.
        </p>
      </div>
    </div>
  );
}
