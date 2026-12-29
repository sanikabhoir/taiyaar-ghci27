/**
 * The whole interface is either Hindi (Devanagari) or English, never mixed. Every string lives in
 * src/i18n/hi.json and src/i18n/en.json (same keys; tests check both files).
 */
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import en from "../i18n/en.json";
import hi from "../i18n/hi.json";

export type Lang = "hi" | "en";
export type StringKey = keyof typeof en;
// eslint-disable-next-line react-refresh/only-export-components
export const STRINGS: Record<Lang, Record<StringKey, string>> = { en, hi: hi as Record<StringKey, string> };
const LANG_KEY = "taiyaar.lang";

// eslint-disable-next-line react-refresh/only-export-components
export function translate(lang: Lang, key: StringKey, vars?: Record<string, string | number>): string {
  let s = STRINGS[lang][key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}

interface I18n {
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: StringKey, vars?: Record<string, string | number>) => string;
  /** Pick the right one of a {hi, en} pair coming from the API. */
  pick: <T>(hiValue: T, enValue: T) => T;
}

const Ctx = createContext<I18n>({ lang: "hi", setLang: () => {}, t: (k, v) => translate("hi", k, v), pick: (h) => h });

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Lang }) {
  const [lang, setLangState] = useState<Lang>(() => initial ?? (localStorage.getItem(LANG_KEY) === "en" ? "en" : "hi"));
  const setLang = useCallback((l: Lang) => {
    localStorage.setItem(LANG_KEY, l);
    setLangState(l);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = translate(lang, "app.name");
  }, [lang]);
  const value = useMemo<I18n>(
    () => ({ lang, setLang, t: (k, v) => translate(lang, k, v), pick: (h, e) => (lang === "hi" ? h : e) }),
    [lang, setLang],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useI18n = () => useContext(Ctx);
