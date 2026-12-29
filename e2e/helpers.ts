import fs from "node:fs";
import path from "node:path";
import { expect, type Page } from "@playwright/test";
import YAML from "yaml";

type Strings = Record<string, string>;
const read = (l: string): Strings => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "frontend", "src", "i18n", `${l}.json`), "utf8"));
export const STR: Record<"hi" | "en", Strings> = { hi: read("hi"), en: read("en") };
export const tr = (lang: "hi" | "en", key: string, vars: Record<string, string | number> = {}) =>
  Object.entries(vars).reduce((s, [k, v]) => s.split(`{${k}}`).join(String(v)), STR[lang][key]);

const ALLOWED = new Set("PMEGP EMI FSSAI PDF Rs DIC DSCR SHG EDP GST KVIC CSC SC ST OBC MSME ID UPI OTP PAN JPG PNG WebP PMMY".split(" "));

/** The visible text of <main> is entirely in one language (her own typed words excepted). */
export async function expectPureLanguage(page: Page, lang: "hi" | "en", allow: string[] = []) {
  let text = await page.locator("main").innerText();
  for (const a of allow) text = text.split(a).join(" ");
  if (lang === "hi") {
    const latin = (text.match(/[A-Za-z][A-Za-z']*/g) ?? []).filter((w) => !ALLOWED.has(w));
    expect(latin, "Latin words on a Hindi page").toEqual([]);
  } else {
    expect(text.match(/[ऀ-ॿ]+/g) ?? [], "Devanagari on an English page").toEqual([]);
  }
}

export async function signUp(page: Page, lang: "hi" | "en") {
  await page.goto("/login");
  if (lang === "en") await page.getByRole("button", { name: "English" }).click();
  await page.getByRole("tab", { name: tr(lang, "login.tabSignup") }).click();
  const email = `e2e-${lang}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
  await page.getByLabel(tr(lang, "login.loginLabel")).fill(email);
  await page.getByLabel(tr(lang, "login.password")).fill("secret123");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: tr(lang, "login.submitSignup") }).click();
  await expect(page.getByTestId("register-cta")).toBeVisible();
  return email;
}

/** Open a section from the top bar; on phone and tablet the sections sit behind the Menu button (F23). */
export async function goTo(page: Page, label: string) {
  const menu = page.getByTestId("nav-menu");
  if ((await menu.isVisible()) && (await menu.getAttribute("aria-expanded")) !== "true") await menu.click();
  await page.getByRole("navigation").getByRole("link", { name: label, exact: true }).click();
}

/** Meena's scripted chat answers (fictional persona), by field. */
export function personaScript(id: string): Array<{ field: string; answer: string }> {
  const doc = YAML.parse(fs.readFileSync(path.join(__dirname, "..", "data", "personas", `${id}.yaml`), "utf8"));
  return doc.script;
}
