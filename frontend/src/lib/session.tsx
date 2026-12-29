/** Who is logged in, her dashboard state (/api/me) and the app's feature flags (/api/config). */
import { QueryClientProvider } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, LOGOUT_EVENT, tokenStore } from "./api";
import { type Lang, useI18n } from "./i18n";
import { makeQueryClient, refreshPages } from "./queries";

export interface Me {
  user: { id: string; email: string | null; phone: string | null; lang: Lang };
  founder: { id: string; name: string };
  registered: boolean;
  draftStarted: boolean;
  verdict: "READY" | "READY_WITH_SMALLER_LOAN" | "NOT_YET" | null;
  plan: "full" | "suggested" | null;
  /** The fictional "Try the demo" founder. */
  demo?: boolean;
}
export interface AppConfig {
  voiceEnabled: boolean;
  quotationPhotoEnabled: boolean;
}

interface Session {
  token: string | null;
  me: Me | null;
  config: AppConfig;
  loading: boolean;
  /** Her details could not be loaded (no network, server asleep): offer "try again", never an endless wait. */
  failed: boolean;
  fid: string;
  signIn: (token: string, lang: Lang) => Promise<void>;
  signOut: () => void;
  /** Her profile, plan or details changed: ask again who she is and refresh the pages. */
  refresh: () => Promise<void>;
  changeLang: (l: Lang) => void;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const { lang, setLang } = useI18n();
  const [qc] = useState(makeQueryClient);
  const [token, setToken] = useState<string | null>(() => tokenStore.get());
  const [me, setMe] = useState<Me | null>(null);
  const [config, setConfig] = useState<AppConfig>({ voiceEnabled: false, quotationPhotoEnabled: false });
  const [loading, setLoading] = useState<boolean>(() => Boolean(tokenStore.get()));
  const [failed, setFailed] = useState(false);

  const signOut = useCallback(() => {
    tokenStore.set(null);
    setToken(null);
    setMe(null);
    qc.clear(); // nothing of hers stays for the next person on this phone
  }, [qc]);

  const loadMe = useCallback(async () => {
    if (!tokenStore.get()) return;
    setFailed(false);
    try {
      setMe(await qc.fetchQuery({ queryKey: ["me"], queryFn: () => api.get<Me>("/api/me") }));
    } catch (err) {
      setFailed(true);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [qc]);
  const refresh = useCallback(async () => {
    await qc.cancelQueries({ queryKey: ["me"] }); // an answer already on its way may be older than the change
    refreshPages(qc);
    await loadMe();
  }, [qc, loadMe]);

  useEffect(() => {
    qc.fetchQuery({ queryKey: ["config"], queryFn: () => api.get<AppConfig>("/api/config"), staleTime: Infinity, retry: 3 }).then(setConfig).catch(() => {});
    const onLogout = () => signOut();
    window.addEventListener(LOGOUT_EVENT, onLogout);
    return () => window.removeEventListener(LOGOUT_EVENT, onLogout);
  }, [signOut, qc]);

  useEffect(() => {
    if (token) void loadMe().catch(() => {});
  }, [token, loadMe]);

  // her saved language wins after login
  useEffect(() => {
    if (me && me.user.lang !== lang) setLang(me.user.lang);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.user.id]);

  const signIn = useCallback(
    async (t: string, l: Lang) => {
      tokenStore.set(t);
      setLang(l);
      setLoading(true);
      setToken(t);
    },
    [setLang],
  );

  const changeLang = useCallback(
    (l: Lang) => {
      setLang(l);
      if (tokenStore.get()) {
        setMe((m) => (m ? { ...m, user: { ...m.user, lang: l } } : m));
        void api
          .patch("/api/me", { lang: l })
          .then(() => (me?.demo ? refresh() : undefined)) // the demo founder's name is in the other script now
          .catch(() => {});
      }
    },
    [setLang, me?.demo, refresh],
  );

  const value = useMemo<Session>(
    () => ({ token, me, config, loading, failed, fid: me?.founder.id ?? "", signIn, signOut, refresh, changeLang }),
    [token, me, config, loading, failed, signIn, signOut, refresh, changeLang],
  );
  return (
    <QueryClientProvider client={qc}>
      <Ctx.Provider value={value}>{children}</Ctx.Provider>
    </QueryClientProvider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession outside SessionProvider");
  return s;
}
