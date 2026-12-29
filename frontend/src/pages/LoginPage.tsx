/** Sign up / log in with a mobile number or email and a password. Language switch is right here. */
import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { LangSwitch } from "../components/Layout";
import { Button, Field, inputClass, Notice } from "../components/ui";
import { api, ApiError } from "../lib/api";
import { type Lang, type StringKey, useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";
import { useServerWaking } from "../lib/useServerWaking";

interface AuthReply {
  token: string;
  user: { lang: Lang };
}

const ERRORS: Record<string, StringKey> = {
  bad_credentials: "login.errBadCredentials",
  account_exists: "login.errExists",
  invalid_login: "login.errInvalidLogin",
  rate_limited: "common.rateLimited",
};

export function LoginPage() {
  const { t, lang } = useI18n();
  const { token, signIn } = useSession();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const waking = useServerWaking();

  if (token) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const raw = login.trim();
    const okLogin = raw.includes("@") ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) : /^[6-9]\d{9}$/.test(raw.replace(/[\s\-()]/g, "").replace(/^(\+91|0)/, ""));
    if (!okLogin) errs.login = t("login.errInvalidLogin");
    if (password.length < (mode === "signup" ? 8 : 1)) errs.password = t("login.errPassword");
    if (mode === "signup" && !consent) errs.consent = t("login.errConsent");
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const r =
        mode === "signup"
          ? await api.post<AuthReply>("/api/auth/signup", { login: raw, password, lang, consent: true })
          : await api.post<AuthReply>("/api/auth/login", { login: raw, password });
      await signIn(r.token, mode === "signup" ? lang : r.user.lang);
      navigate("/", { replace: true });
    } catch (err) {
      const key = err instanceof ApiError ? ERRORS[err.code] : undefined;
      setErrors({ form: key ? t(key) : t("common.loadFailed") });
    } finally {
      setBusy(false);
    }
  };

  const tryDemo = async () => {
    setBusy(true);
    setErrors({});
    try {
      const r = await api.post<AuthReply>("/api/auth/demo", { lang });
      await signIn(r.token, lang);
      navigate("/", { replace: true });
    } catch (err) {
      const key = err instanceof ApiError ? ERRORS[err.code] : undefined;
      setErrors({ demo: key ? t(key) : t("common.loadFailed") });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-paper">
      <header className="bg-brand text-white">
        <div className="mx-auto flex max-w-md items-center justify-between px-4 py-3">
          <span className="text-2xl font-bold">{t("app.name")}</span>
          <LangSwitch />
        </div>
      </header>
      <main className="mx-auto max-w-md px-4 py-6">
        <p className="mb-5 text-lg">{t("login.tagline")}</p>
        {waking && (
          <div className="mb-5" data-testid="server-waking">
            <Notice kind="info">{t("login.waking")}</Notice>
          </div>
        )}
        <section className="mb-5 rounded-2xl border-2 border-brand bg-white p-4" data-testid="try-demo">
          <Button className="w-full" onClick={() => void tryDemo()} disabled={busy}>
            {busy ? t("common.loading") : t("login.tryDemo")}
          </Button>
          <p className="mt-2 text-sm text-ink/80">{t("login.tryDemoText")}</p>
          {errors.demo && <Notice kind="risk">{errors.demo}</Notice>}
        </section>
        <div data-testid="demo-note" className="mb-5">
          <Notice kind="warn">
            <strong>{t("login.demoTitle")}:</strong> {t("login.demoNote")}
          </Notice>
        </div>
        <div role="tablist" className="mb-4 grid grid-cols-2 gap-2">
          {(["login", "signup"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              type="button"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setErrors({});
              }}
              className={`min-h-12 rounded-xl text-lg font-bold ${mode === m ? "bg-brand text-white" : "border-2 border-brand text-brand"}`}
            >
              {m === "login" ? t("login.tabLogin") : t("login.tabSignup")}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl bg-white p-4 shadow-sm" noValidate>
          <Field id="login" label={t("login.loginLabel")} hint={t("login.loginHint")} error={errors.login}>
            <input id="login" className={inputClass} value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" inputMode="email" aria-invalid={Boolean(errors.login)} />
          </Field>
          <Field id="password" label={t("login.password")} hint={mode === "signup" ? t("login.passwordHint") : undefined} error={errors.password}>
            <input
              id="password"
              type="password"
              className={inputClass}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              aria-invalid={Boolean(errors.password)}
            />
          </Field>
          {mode === "signup" && (
            <div>
              <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg py-1 text-base">
                <input type="checkbox" className="mt-0.5 h-6 w-6 shrink-0 cursor-pointer accent-brand" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-invalid={Boolean(errors.consent)} />
                <span>{t("login.consent")}</span>
              </label>
              {errors.consent && (
                <p className="text-sm font-semibold text-risk" role="alert">
                  {errors.consent}
                </p>
              )}
            </div>
          )}
          {errors.form && <Notice kind="risk">{errors.form}</Notice>}
          <Button type="submit" disabled={busy}>
            {mode === "login" ? t("login.submitLogin") : t("login.submitSignup")}
          </Button>
        </form>
        <p className="mt-4 text-sm text-ink/70">{t("login.privacy")}</p>
      </main>
    </div>
  );
}
