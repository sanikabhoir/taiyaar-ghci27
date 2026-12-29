/** Public deployment: one-port app, PORT, config guards, rate limits per IP and account, daily AI/voice budget. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { SchemeChunk } from "../../src/db/models.js";
import { budgetedFetch } from "../../src/lib/budget.js";
import { HashEmbedder } from "../../src/rag/embed.js";
import { ensureIngested } from "../../src/rag/ingest.js";
import { LocalCosineStore } from "../../src/rag/store.js";
import { loadSettings, productionProblems, resetSettings } from "../../src/settings.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";

const saved = { ...process.env };
const withEnv = (env: Record<string, string>) => {
  Object.assign(process.env, env);
  resetSettings();
};
afterEach(() => {
  process.env = { ...saved };
  resetSettings();
});
beforeAll(startTestDb);
afterAll(stopTestDb);

describe("one port: the API also serves the built web app", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "taiyaar-web-"));
  fs.mkdirSync(path.join(dir, "assets"));
  fs.writeFileSync(path.join(dir, "index.html"), "<html>TAIYAAR APP</html>");
  fs.writeFileSync(path.join(dir, "assets", "app-abc.js"), "1");
  const app = createApp({ webDir: dir });
  it("serves index.html for / and for every React Router page", async () => {
    for (const p of ["/", "/login", "/schemes", "/register?mode=form"]) {
      const r = await request(app).get(p);
      expect(r.status, p).toBe(200);
      expect(r.text).toContain("TAIYAAR APP");
      expect(r.headers["cache-control"]).toBe("no-cache");
    }
    expect((await request(app).get("/assets/app-abc.js")).headers["cache-control"]).toContain("immutable");
  });
  it("never answers an API path or a missing asset with the web page", async () => {
    expect((await request(app).get("/api/config")).body.voiceEnabled).toBe(true);
    const unknown = await request(app).get("/api/nope");
    expect(unknown.status).toBe(401);
    expect(unknown.text).not.toContain("TAIYAAR APP");
    expect((await request(app).get("/assets/old.js")).status).toBe(404);
    expect((await request(app).get("/health")).body).toEqual({ status: "ok" });
  });
});

describe("API and website on two addresses", () => {
  it("answers the health check without a login", async () => {
    const r = await request(createApp()).get("/api/health");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ ok: true });
  });
  it("lets the deployed website and localhost:5173 call the API, and no other site", async () => {
    withEnv({ FRONTEND_URL: "https://web.example.com/" });
    const app = createApp();
    const allowed = async (origin: string) => (await request(app).get("/api/health").set("Origin", origin)).headers["access-control-allow-origin"];
    expect(await allowed("https://web.example.com")).toBe("https://web.example.com");
    expect(await allowed("http://localhost:5173")).toBe("http://localhost:5173");
    expect(await allowed("https://other.example.com")).toBeUndefined();
  });
});

describe("production settings", () => {
  it("PORT from the host wins over API_PORT", () => {
    withEnv({ PORT: "10000", API_PORT: "8080" });
    expect(loadSettings().port).toBe(10000);
  });
  it("production refuses to start without a database or a real login secret", () => {
    withEnv({ NODE_ENV: "production", MONGODB_URI: "", JWT_SECRET: "", SECRET_KEY: "", USE_MEMORY_DB: "false" });
    expect(productionProblems(loadSettings()).join(" ")).toMatch(/MONGODB_URI.*JWT_SECRET/);
    withEnv({ MONGODB_URI: "mongodb://db/x", JWT_SECRET: "x".repeat(40) });
    expect(productionProblems(loadSettings())).toEqual([]);
  });
});

describe("rate limits", () => {
  it("AI routes: limited per account; another account on another IP is unaffected; other pages still work", async () => {
    withEnv({ RATE_LIMIT: "on", TRUST_PROXY: "true", AI_LIMIT_PER_ACCOUNT: "3", AI_LIMIT_PER_IP: "100" });
    const app = createApp();
    const a = await signUp(app);
    const b = await signUp(app);
    const ask = (h: Record<string, string>, ip: string) => request(app).post("/api/schemes/ask").set(h).set("CF-Connecting-IP", ip).send({});
    for (let i = 0; i < 3; i++) expect((await ask(a.h, `10.0.0.${i}`)).status).toBe(400); // changing IP does not reset the account
    const over = await ask(a.h, "10.0.0.9");
    expect(over.status).toBe(429);
    expect(over.body.error).toBe("rate_limited");
    expect(over.headers["retry-after"]).toBeDefined();
    expect((await request(app).post("/api/speech/synthesize").set(a.h).send({})).status).toBe(429);
    expect((await request(app).get("/api/me").set(a.h)).status).toBe(200);
    expect((await ask(b.h, "10.0.0.50")).status).toBe(400);
  });
  it("AI routes: limited per IP, so new accounts do not help", async () => {
    withEnv({ RATE_LIMIT: "on", TRUST_PROXY: "true", AI_LIMIT_PER_ACCOUNT: "100", AI_LIMIT_PER_IP: "3" });
    const app = createApp();
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) {
      const { h } = await signUp(app);
      codes.push((await request(app).post("/api/schemes/ask").set(h).set("CF-Connecting-IP", "10.1.1.1").send({})).status);
    }
    expect(codes).toEqual([400, 400, 400, 429]);
  });
  it("the visitor IP header is ignored unless the app is behind a trusted proxy", async () => {
    withEnv({ RATE_LIMIT: "on", TRUST_PROXY: "false", AI_LIMIT_PER_IP: "1" });
    const app = createApp();
    const { h } = await signUp(app);
    const codes = [];
    for (let i = 0; i < 2; i++) codes.push((await request(app).post("/api/schemes/ask").set(h).set("CF-Connecting-IP", `10.2.0.${i}`).send({})).status);
    expect(codes).toEqual([400, 429]);
  });
  it("wrong passwords are limited per IP", async () => {
    withEnv({ RATE_LIMIT: "on", TRUST_PROXY: "true" });
    const app = createApp();
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await request(app).post("/api/auth/login").set("CF-Connecting-IP", "10.3.0.1").send({ login: "a@example.com", password: "wrong" })).status;
    expect(last).toBe(429);
  });
});

describe("daily budget (all visitors together)", () => {
  it("stops paid calls at the limit and does not count model-list reads", async () => {
    let sent = 0;
    const fake = (async () => {
      sent++;
      return new Response("{}");
    }) as typeof fetch;
    const f = budgetedFetch("test", 2, fake);
    await f("https://x/models");
    await f("https://x", { method: "POST" });
    await f("https://x", { method: "POST" });
    await expect(f("https://x", { method: "POST" })).rejects.toMatchObject({ status: 429, code: "daily_limit" });
    expect(sent).toBe(3);
  });
});

describe("scheme search: servers with different embedding models can share one database", () => {
  it("keeps each model's chunks apart", async () => {
    const chunk = { docId: "mudra_faq", docTitle: "t", text: "other model", embedding: [1, 0], embeddingModel: "other", section: "s" };
    await SchemeChunk.create(chunk);
    const e = new HashEmbedder();
    const store = new LocalCosineStore(e.name);
    expect(await ensureIngested(e, store)).not.toBeNull();
    expect(await ensureIngested(e, store)).toBeNull();
    expect(await SchemeChunk.countDocuments({ embeddingModel: "other" })).toBe(1);
    const hits = await store.search("mudra loan", (await e.embed(["mudra loan"]))[0], 50);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((h) => h.chunk.embeddingModel === e.name)).toBe(true);
  });
});
