import { FormEvent, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import { api, tokenStore } from "../api";
import { ErrorText } from "../components/common";

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ message: string }>("/auth/forgot-password", { method: "POST", body: { email } });
      setMsg(r.message);
    } catch (x) {
      setError((x as Error).message);
    }
  };

  return (
    <div className="container narrow">
      <form className="card form" onSubmit={submit}>
        <h2>Восстановление пароля</h2>
        <p className="small muted">Укажите почту, указанную при регистрации, — мы отправим ссылку для смены пароля.</p>
        <label>Электронная почта<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <ErrorText error={error} />
        {msg ? <p className="alert ok">{msg}</p> : <button className="btn">Отправить ссылку</button>}
        <p className="small muted">В режиме разработки письма сохраняются в папку backend/outbox.</p>
        <Link to="/login" className="small">← Вернуться ко входу</Link>
      </form>
    </div>
  );
}

export function ResetPassword() {
  const [sp] = useSearchParams();
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (password !== password2) return setError("Пароли не совпадают");
    try {
      const r = await api<{ access_token: string }>("/auth/reset-password", { method: "POST", body: { token: sp.get("token"), password } });
      tokenStore.set(r.access_token);
      window.location.href = "/profile";
    } catch (x) {
      setError((x as Error).message);
    }
  };

  if (!sp.get("token")) return <Navigate to="/forgot-password" replace />;
  return (
    <div className="container narrow">
      <form className="card form" onSubmit={submit}>
        <h2>Новый пароль</h2>
        <label>Пароль<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <label>Повторите пароль<input type="password" required value={password2} onChange={(e) => setPassword2(e.target.value)} /></label>
        <ErrorText error={error} />
        <button className="btn">Сохранить пароль</button>
      </form>
    </div>
  );
}
