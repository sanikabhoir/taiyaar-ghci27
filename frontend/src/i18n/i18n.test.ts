/**
 * Language rules for every interface string:
 *  - the same keys exist in both files;
 *  - Hindi is Devanagari only, apart from standard acronyms (PMEGP, EMI, FSSAI, PDF, Rs, ...);
 *  - English has no Devanagari and no Hindi words written in English letters;
 *  - every key the code uses exists.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import en from "./en.json";
import hi from "./hi.json";

// Same lists as backend/src/lib/lang.ts (the server applies them to AI replies).
const ALLOWED_LATIN_IN_HINDI = new Set(
  "PMEGP EMI FSSAI PDF Rs DIC DSCR SHG EDP GST KVIC CSC SC ST OBC MSME ID UPI OTP PAN JPG PNG WebP PMMY".split(" "),
);
const ROMANISED_HINDI = new Set(
  (
    "aap aapka aapki aapke aapko apna apni apne kitna kitni kitne kya kyun kaise kaun hai hain hoga hogi honge tha thi " +
    "nahi nahin haan haanji ji theek thik achha accha bahut kripya shukriya dhanyavaad namaste lekin aur mein mujhe " +
    "humne hum yeh woh kisht kharcha kharche paisa paise rupaye rupay yojana bikri munafa bachat karein kijiye bataiye " +
    "chahiye chahti chahte karna karni sakti sakte wala wali raha rahi gaya gayi abhi phir sirf saal mahina mahine roz " +
    "hafta hafte dukaan grahak kaam ghar silai namkeen sahi galat"
  ).split(/\s+/),
);
const PLACEHOLDER = /\{[a-zA-Z]+\}/g;
const DEVANAGARI = /\p{Script=Devanagari}/u;

describe("i18n files", () => {
  it("every key exists in both files, and placeholders match", () => {
    expect(Object.keys(hi).sort()).toEqual(Object.keys(en).sort());
    for (const k of Object.keys(en) as Array<keyof typeof en>) {
      expect((hi[k].match(PLACEHOLDER) ?? []).sort(), k).toEqual((en[k].match(PLACEHOLDER) ?? []).sort());
      expect(hi[k].trim(), k).not.toBe("");
      expect(en[k].trim(), k).not.toBe("");
    }
  });

  it("Hindi strings: Devanagari only, apart from the allowed acronyms", () => {
    for (const [k, v] of Object.entries(hi)) {
      const text = v.replace(PLACEHOLDER, "");
      const latin = (text.match(/[A-Za-z][A-Za-z']*/g) ?? []).filter((w) => !ALLOWED_LATIN_IN_HINDI.has(w));
      expect(latin, `${k}: ${v}`).toEqual([]);
      expect(DEVANAGARI.test(text), `${k} has no Hindi: ${v}`).toBe(true);
    }
  });

  it("English strings: no Devanagari, no romanised Hindi", () => {
    for (const [k, v] of Object.entries(en)) {
      expect(DEVANAGARI.test(v), `${k}: ${v}`).toBe(false);
      const words = (v.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => ROMANISED_HINDI.has(w));
      expect(words, `${k}: ${v}`).toEqual([]);
    }
  });

  it("every t(\"...\") key used in the code exists", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(f.name) && !f.name.includes(".test.")) files.push(p);
      }
    };
    walk(path.join(__dirname, ".."));
    const used = new Set<string>();
    for (const f of files) for (const m of fs.readFileSync(f, "utf8").matchAll(/\bt\(\s*"([a-zA-Z0-9_.]+)"/g)) used.add(m[1]);
    expect(used.size).toBeGreaterThan(150);
    expect([...used].filter((k) => !(k in en))).toEqual([]);
  });

  it("no visible text is hard-coded in components outside the files (except the two language names)", () => {
    const dir = path.join(__dirname, "..");
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) walk(p);
        else if (f.name.endsWith(".tsx") && !f.name.includes(".test.")) {
          const src = fs.readFileSync(p, "utf8").replace(/हिंदी/g, "");
          if (DEVANAGARI.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""))) offenders.push(p);
        }
      }
    };
    walk(dir);
    expect(offenders).toEqual([]);
  });
});
