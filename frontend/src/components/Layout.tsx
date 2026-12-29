/** Top bar: Dashboard, the four sections, Profile, language switch, Logout.
 * Phone and tablet (below 1024 px): the sections sit behind a Menu button. Wider: one row that wraps instead of overflowing. */
import { type ReactNode, useEffect, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { type StringKey, useI18n } from "../lib/i18n";
import { useSession } from "../lib/session";

// eslint-disable-next-line react-refresh/only-export-components
export const NAV: Array<{ to: string; key: StringKey }> = [
  { to: "/", key: "nav.dashboard" },
  { to: "/schemes", key: "nav.schemes" },
  { to: "/business", key: "nav.business" },
  { to: "/growth", key: "nav.growth" },
  { to: "/practice", key: "nav.practice" },
  { to: "/profile", key: "nav.profile" },
];

export function LangSwitch() {
  const { lang, t } = useI18n();
  const { changeLang } = useSession();
  return (
    <div role="group" aria-label={t("nav.language")} className="flex overflow-hidden rounded-xl border-2 border-white/70">
      {(["hi", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          aria-pressed={lang === l}
          onClick={() => changeLang(l)}
          className={`min-h-11 whitespace-nowrap px-2 font-bold sm:px-3 ${lang === l ? "bg-white text-brand" : "text-white"}`}
        >
          {l === "hi" ? "हिंदी" : "English"}
        </button>
      ))}
    </div>
  );
}

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const { signOut, me } = useSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]); // a link was chosen: close the menu
  const current = NAV.find((n) => (n.to === "/" ? pathname === "/" : pathname.startsWith(n.to)));
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 bg-brand text-white shadow">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 pt-2">
          <NavLink to="/" className="flex min-h-11 items-center text-xl font-bold sm:text-2xl">
            {t("app.name")}
          </NavLink>
          <div className="flex items-center gap-2">
            <LangSwitch />
            <button
              type="button"
              onClick={() => {
                signOut();
                navigate("/login");
              }}
              className="min-h-11 rounded-xl border-2 border-white/70 px-2 font-bold leading-tight sm:px-3"
            >
              {t("nav.logout")}
            </button>
          </div>
        </div>
        <nav aria-label={t("nav.label")} className="mx-auto max-w-5xl px-1 pb-1">
          <button
            type="button"
            className="my-1 flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-base font-bold hover:bg-white/15 lg:hidden"
            aria-expanded={open}
            aria-controls="main-nav"
            onClick={() => setOpen((o) => !o)}
            data-testid="nav-menu"
          >
            <span aria-hidden className="text-xl">
              {open ? "✕" : "☰"}
            </span>
            <span>{t("nav.menu")}</span>
            {current && <span className="ml-auto rounded-md bg-white/15 px-2 py-0.5 font-semibold">{t(current.key)}</span>}
          </button>
          <ul id="main-nav" className={`${open ? "grid" : "hidden"} grid-cols-2 gap-1 py-1 sm:grid-cols-3 lg:flex lg:flex-wrap`}>
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink
                  to={n.to}
                  end={n.to === "/"}
                  className={({ isActive }) => `flex min-h-11 items-center rounded-lg px-3 text-base font-semibold ${isActive ? "bg-white text-brand" : "text-white hover:bg-white/15"}`}
                >
                  {t(n.key)}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-5xl px-3 py-4 sm:px-4">
        {me?.demo && (
          <p className="mb-3 text-sm text-ink/80" data-testid="demo-founder">
            <span className="mr-2 inline-block rounded-md border-2 border-warn bg-amber-100 px-2 py-0.5 font-bold text-warn">{t("common.simulated")}</span>
            {t("demo.founder")}
          </p>
        )}
        {children}
      </main>
    </div>
  );
}
