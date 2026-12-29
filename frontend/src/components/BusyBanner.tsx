/** Shown for a few seconds when the server refuses a request because of the demo's limits (HTTP 429), on any page. */
import { useEffect, useState } from "react";
import { LIMIT_EVENT } from "../lib/api";
import { useI18n } from "../lib/i18n";

export function BusyBanner() {
  const { t } = useI18n();
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (e: Event) => {
      setCode((e as CustomEvent<string>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setCode(null), 10_000);
    };
    window.addEventListener(LIMIT_EVENT, show);
    return () => {
      window.removeEventListener(LIMIT_EVENT, show);
      clearTimeout(timer);
    };
  }, []);
  if (!code) return null;
  return (
    <p role="alert" data-testid="busy-banner" className="fixed inset-x-3 top-3 z-50 mx-auto max-w-md rounded-xl border-2 border-warn bg-white p-3 text-center font-semibold text-warn shadow-xl">
      {t(code === "daily_limit" ? "common.dailyLimit" : "common.rateLimited")}
    </p>
  );
}
