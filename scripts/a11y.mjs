/**
 * npm run a11y: Lighthouse accessibility audit of every screen (login, dashboard, registration, the four sections, profile),
 * in mock mode with an in-memory database (offline). Fails if any page scores below 90.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import lighthouse from "lighthouse";
import { chromium } from "@playwright/test";

const API_PORT = process.env.API_PORT || "8080";
const FRONTEND_PORT = process.env.FRONTEND_PORT || "5173";
const DEBUG_PORT = Number(process.env.A11Y_DEBUG_PORT || 9333);
const API = `http://localhost:${API_PORT}`;
const APP = `http://localhost:${FRONTEND_PORT}`;
const MIN = 0.9;

const env = {
  ...process.env,
  LLM_PROVIDER: "mock",
  SPEECH_PROVIDER: "mock",
  VOICE_ENABLED: "true",
  XAI_API_KEY: "",
  GROK_API_KEY: "",
  GROQ_API_KEY: "",
  EMBEDDING_PROVIDER: "hash",
  USE_MEMORY_DB: "true",
  MEMORY_DB_PATH: fs.mkdtempSync(path.join(os.tmpdir(), "taiyaar-a11y-db-")),
  API_PORT,
  VITE_API_URL: "",
  FRONTEND_PORT,
};
const procs = [];
const run = (cmd) => {
  const log = fs.openSync(path.join(os.tmpdir(), "taiyaar-a11y-servers.log"), "a");
  const p = spawn(cmd, { shell: true, env, stdio: ["ignore", log, log], detached: true });
  procs.push(p);
  return p;
};
const stop = () => procs.forEach((p) => {
  try {
    process.kill(-p.pid, "SIGTERM");
  } catch {}
});
async function waitFor(url, ms = 120000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`timed out waiting for ${url}`);
}
const json = async (method, url, body, headers = {}) => {
  const r = await fetch(`${API}${url}`, { method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${url} -> ${r.status}`);
  return r.json();
};

try {
  run("npm run seed -w backend && npm run start -w backend");
  run("npm run dev -w frontend");
  await waitFor(`${API}/health`);
  await waitFor(APP);

  // a sample founder (fictional) with data on every screen, registered through the API like the form does
  const email = `a11y-${Date.now()}@example.com`;
  const { token, user } = await json("POST", "/api/auth/signup", { login: email, password: "secret123", lang: "hi", consent: true });
  const auth = { Authorization: `Bearer ${token}` };
  const fid = user.founderId;
  await json("PUT", `/api/business/${fid}`, {
    complete: true,
    values: {
      name: "मीना", age: 34, isWoman: true, socialCategory: "general", education: "दसवीं", businessType: "tailoring", scheme: "pmegp",
      area: "rural", location: "रामनगर", capex: { silai_machine: 180000, overlock_machine: 44000, furniture: 40000 },
      extraItems: [{ name: "कढ़ाई मशीन", amount: 250000 }], monthlyRent: 3000, monthlyWages: 16000, monthlyUtilities: 2000,
      monthlyOtherFixed: 1000, monthlyHouseholdDrawings: 15000, pricePerUnit: 200, rawMaterialPerUnit: 40, dailyCapacity: 90,
      expectedUnitsPerDay: 14, existingLoans: false,
    },
  }, auth);
  await json("POST", `/api/quotation/${fid}/sample/q2_missing`, undefined, auth);
  await json("POST", `/api/rehearsal/${fid}/start`, undefined, auth);
  await json("POST", `/api/rehearsal/${fid}/answer`, { text: "मैं महिलाओं के सूट और ब्लाउज़ सिलूँगी।" }, auth);
  await json("POST", `/api/checkins/${fid}/simulate`, { toWeek: 6 }, auth);

  const browser = await chromium.launch({ args: [`--remote-debugging-port=${DEBUG_PORT}`] });
  const context = browser.contexts()[0] ?? (await browser.newContext());
  const page = await context.newPage();
  await page.goto(`${APP}/login`);
  await page.evaluate((t) => {
    localStorage.setItem("taiyaar.token", t);
    localStorage.setItem("taiyaar.lang", "hi");
  }, token);

  const routes = ["/login", "/", "/register?mode=form", "/register?mode=chat", "/schemes", "/business", "/growth", "/practice", "/profile"];
  const results = [];
  for (const r of routes) {
    const out = await lighthouse(`${APP}${r}`, {
      port: DEBUG_PORT,
      onlyCategories: ["accessibility"],
      disableStorageReset: true,
      formFactor: "mobile",
      screenEmulation: { mobile: true, width: 412, height: 915, deviceScaleFactor: 2.625, disabled: false },
      logLevel: "error",
    });
    const lhr = out.lhr;
    const score = lhr.categories.accessibility.score;
    const failed = Object.values(lhr.audits)
      .filter((a) => a.score === 0 && a.scoreDisplayMode === "binary")
      .map((a) => a.id);
    results.push({ route: r, score: Math.round(score * 100), failed });
    if (process.env.A11Y_SHOTS) {
      // same browser profile and storage as the audit: shows what Lighthouse saw
      fs.mkdirSync(process.env.A11Y_SHOTS, { recursive: true });
      await page.setViewportSize({ width: 412, height: 915 });
      await page.goto(`${APP}${r}`, { waitUntil: "networkidle" });
      await page.screenshot({ path: path.join(process.env.A11Y_SHOTS, `${r === "/" ? "root" : r.slice(1).replace(/[^a-z0-9]+/gi, "-")}.png`), fullPage: true });
    }
  }
  await browser.close();
  console.table(results.map((x) => ({ route: x.route, score: x.score, failing: x.failed.join(", ") })));
  const bad = results.filter((x) => x.score < MIN * 100);
  if (bad.length) {
    console.error(`Accessibility below ${MIN * 100}: ${bad.map((b) => b.route).join(", ")}`);
    process.exitCode = 1;
  } else console.log(`All ${results.length} pages score >= ${MIN * 100}.`);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  stop();
}
