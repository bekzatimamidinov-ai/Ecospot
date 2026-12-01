import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { api, tokenStore, UNAUTHORIZED_EVENT } from "./api";
import { Category, District, User } from "./types";

interface Ctx {
  user: User | null;
  /** Пользователь выбрал «Продолжить как гость» (запоминается до входа или выхода). */
  guest: boolean;
  ready: boolean;
  districts: District[];
  categories: Category[];
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  continueAsGuest: () => void;
  logout: () => void;
  setUser: (u: User) => void;
}

const GUEST_KEY = "ecospot_guest";

const guestStore = {
  get: () => {
    try { return localStorage.getItem(GUEST_KEY) === "1"; } catch { return false; }
  },
  set: (v: boolean) => {
    try { v ? localStorage.setItem(GUEST_KEY, "1") : localStorage.removeItem(GUEST_KEY); } catch { /* ignore */ }
  },
};

const AuthContext = createContext<Ctx>(null!);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [guest, setGuest] = useState(guestStore.get);
  const [ready, setReady] = useState(false);
  const [districts, setDistricts] = useState<District[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);

  useEffect(() => {
    api<District[]>("/districts").then(setDistricts).catch(() => {});
    api<Category[]>("/categories").then(setCategories).catch(() => {});
    if (tokenStore.get()) {
      api<User>("/auth/me").then(setUser).catch(() => setUser(null)).finally(() => setReady(true));
    } else setReady(true);
  }, []);

  // Сессия истекла (сервер ответил 401) — показываем пользователя как вышедшего
  useEffect(() => {
    const onUnauthorized = () => setUser(null);
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const handle = (r: { access_token: string; user: User }) => {
    tokenStore.set(r.access_token);
    guestStore.set(false);
    setGuest(false);
    setUser(r.user);
  };

  const login = useCallback(async (email: string, password: string) => {
    handle(await api("/auth/login", { method: "POST", body: { email, password } }));
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    handle(await api("/auth/register", { method: "POST", body: { name, email, password } }));
  }, []);

  const continueAsGuest = useCallback(() => {
    guestStore.set(true);
    setGuest(true);
  }, []);

  const logout = useCallback(() => {
    tokenStore.set(null);
    guestStore.set(false);
    setGuest(false);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, guest, ready, districts, categories, login, register, continueAsGuest, logout, setUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
