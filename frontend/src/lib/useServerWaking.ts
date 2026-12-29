/** The free server sleeps when nobody uses it. Wake it as soon as the login page opens, and say so if it takes long. */
import { useEffect, useState } from "react";
import { api } from "./api";

const SLOW_MS = 2500;

export function useServerWaking(): boolean {
  const [waking, setWaking] = useState(false);
  useEffect(() => {
    let over = false;
    let timer = setTimeout(() => setWaking(true), SLOW_MS);
    const ping = async () => {
      try {
        await api.get("/api/health");
        over = true;
        clearTimeout(timer);
        setWaking(false);
      } catch {
        if (!over) timer = setTimeout(() => void ping(), SLOW_MS);
      }
    };
    void ping();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, []);
  return waking;
}
