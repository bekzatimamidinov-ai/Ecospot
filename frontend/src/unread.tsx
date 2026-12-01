import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { api } from "./api";
import { useAuth } from "./auth";

/** Число непрочитанных уведомлений — общее для шапки и нижней панели разделов. */
const UnreadContext = createContext<{ count: number; refresh: () => void }>({ count: 0, refresh: () => {} });

const POLL_MS = 30_000;

export function UnreadProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const loc = useLocation();
  const [count, setCount] = useState(0);

  const refresh = useCallback(() => {
    if (!user) return setCount(0);
    api<{ count: number }>("/notifications/unread-count").then((r) => setCount(r.count)).catch(() => {});
  }, [user]);

  // При смене страницы и периодически, пока вкладка видима
  useEffect(() => { refresh(); }, [refresh, loc.pathname]);
  useEffect(() => {
    if (!user) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") refresh(); }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVisible); };
  }, [user, refresh]);

  return <UnreadContext.Provider value={{ count, refresh }}>{children}</UnreadContext.Provider>;
}

export const useUnread = () => useContext(UnreadContext);
