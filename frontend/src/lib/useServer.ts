import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "./api";
/** Ignore obsolete responses after a route change, unmount or a newer refresh. */
export function useServer<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    setLoading(true);
    try {
      const x = await api<T>(path);
      if (id === generation.current) {
        setData(x);
        setError("");
      }
    } catch (e) {
      if (id === generation.current) setError(String(e));
    } finally {
      if (id === generation.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => {
    setData(null);
    setError("");
    void refresh();
    return () => {
      generation.current++;
    };
  }, [refresh]);
  return { data, error, refresh, loading };
}
