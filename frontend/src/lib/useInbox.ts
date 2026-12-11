import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import type { NavTab } from "./navigation";
export type Notification = {
  id: string;
  caseId: string;
  caseCode: string;
  kind: string;
  timestamp: string;
  title: string;
  target: NavTab;
  read: boolean;
};
export type Inbox = { items: Notification[]; unread: number; limit: number };
/** One account-scoped inbox for navbar and page. Ignore obsolete polling responses. */
export function useInbox() {
  const [data, setData] = useState<Inbox | null>(null),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false);
  const generation = useRef(0),
    alive = useRef(true),
    writing = useRef(false),
    polling = useRef(0);
  const refresh = useCallback(async () => {
    if (writing.current || polling.current) return;
    const id = ++generation.current;
    polling.current = id;
    try {
      const next = await api<Inbox>("/operations/notifications");
      if (alive.current && generation.current === id) {
        setData(next);
        setError("");
      }
    } catch (e) {
      if (alive.current && generation.current === id) setError(String(e));
    } finally {
      if (polling.current === id) polling.current = 0;
      if (alive.current && generation.current === id) setLoading(false);
    }
  }, []);
  const read = useCallback(async (ids: string[]) => {
    if (!ids.length || writing.current) return;
    writing.current = true;
    const id = ++generation.current;
    setBusy(true);
    try {
      const next = await api<Inbox>("/operations/notifications/read", "POST", {
        ids,
      });
      if (alive.current && generation.current === id) {
        setData(next);
        setError("");
        setLoading(false);
      }
    } catch (e) {
      if (alive.current && generation.current === id) setError(String(e));
      throw e;
    } finally {
      writing.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    return () => {
      alive.current = false;
      generation.current++;
      polling.current = 0;
      clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [refresh]);
  return { data, error, loading, busy, refresh, read };
}
