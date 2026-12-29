/** "Try the demo", uploads, sign-up races, speech files and starting before the database is ready. */
import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { Founder, User } from "../../src/db/models.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { removeOldDemos } from "../../src/services/demo.js";
import { getSettings } from "../../src/settings.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);

const demo = async (lang: "hi" | "en" = "en") => {
  const r = await request(app).post("/api/auth/demo").send({ lang });
  expect(r.status).toBe(201);
  return { fid: r.body.user.founderId as string, h: { Authorization: `Bearer ${r.body.token}` } };
};

describe("try the demo", () => {
  it("one call gives a founder with every section filled in, with the figures of the demo video", async () => {
    const { fid, h } = await demo();
    const me = await request(app).get("/api/me").set(h);
    expect(me.body).toMatchObject({ demo: true, registered: true, founder: { name: "Sunita" }, user: { email: null, phone: null } });
    const p = (await request(app).get(`/api/project/${fid}`).set(h)).body;
    expect(p.isSample).toBe(true);
    expect(p.facts).toMatchObject({ scheme: "PMEGP", verdict: "READY", projectCost: 136000, loan: 129200, emi: 3044, unitsNeededPerDay: 47 });
    expect(p.facts.risks).toHaveLength(1);
    const weeks = (await request(app).get(`/api/checkins/${fid}`).set(h)).body.weeks;
    expect(weeks).toHaveLength(4);
    expect(weeks.every((w: { simulated: boolean }) => w.simulated)).toBe(true);
    const practice = (await request(app).get(`/api/rehearsal/${fid}`).set(h)).body;
    expect(practice.state.turns.map((t: { rating: string }) => t.rating)).toEqual(["clear", "needs_detail"]);
    expect(practice.state.question).toBeTruthy();
    const q = (await request(app).get(`/api/quotation/${fid}`).set(h)).body;
    expect(q.quotations).toHaveLength(1);
    expect(q.quotations[0].sample).toBe(true);
    for (const f of ["report", "brief"]) expect((await request(app).get(`/api/outputs/${fid}/${f}.pdf`).set(h)).status, f).toBe(200);
  });
  it("Hindi is Hindi everywhere, and switching the language switches her made-up words too", async () => {
    const { fid, h } = await demo("hi");
    const hi = { ...h, "X-Taiyaar-Lang": "hi" };
    const en = { ...h, "X-Taiyaar-Lang": "en" };
    expect((await request(app).get("/api/me").set(hi)).body.founder.name).toBe("सुनीता");
    const turns = async (head: Record<string, string>) => (await request(app).get(`/api/rehearsal/${fid}`).set(head)).body.state.turns as Array<{ answer: string }>;
    for (const t of await turns(hi)) expect(isPureLanguage(t.answer, "hi")).toBe(true);
    await request(app).patch("/api/me").set(en).send({ lang: "en" });
    expect((await request(app).get("/api/me").set(en)).body.founder.name).toBe("Sunita");
    for (const t of await turns(en)) expect(isPureLanguage(t.answer, "en")).toBe(true);
    const p = (await request(app).get(`/api/project/${fid}`).set(en)).body;
    expect(isPureLanguage(p.explanation, "en")).toBe(true);
    expect(p.facts.loan).toBe(129200);
  });
  it("a name the visitor typed is never translated", async () => {
    const { fid, h } = await demo("en");
    await request(app).put(`/api/business/${fid}`).set(h).send({ values: { name: "Asha" } });
    await request(app).patch("/api/me").set(h).send({ lang: "hi" });
    expect((await request(app).get(`/api/business/${fid}`).set(h)).body.values).toMatchObject({ name: "Asha", location: "नासिक" });
  });
  it("visitors never share an account, and no password opens one", async () => {
    const [a, b] = await Promise.all([demo(), demo()]);
    expect(a.fid).not.toBe(b.fid);
    expect((await request(app).get(`/api/project/${b.fid}`).set(a.h)).status).toBe(403);
    expect((await request(app).post("/api/auth/login").send({ login: "sunita.demo@example.com", password: "none" })).status).toBe(401);
  });
  it("demo accounts are deleted after a day; real accounts never are", async () => {
    const d = await demo();
    const real = await signUp(app);
    const old = new Date(Date.now() - 25 * 60 * 60_000);
    await Founder.collection.updateMany({ _id: { $in: [d.fid, real.fid] } } as object, { $set: { createdAt: old } });
    expect(await removeOldDemos()).toBe(1);
    expect(await User.countDocuments({ founderId: d.fid })).toBe(0);
    expect((await request(app).get("/api/me").set(d.h)).status).toBe(401);
    expect((await request(app).get("/api/me").set(real.h)).status).toBe(200);
  });
});

describe("sign-up", () => {
  it("two sign-ups with the same login at once: one account, one clear 409, no leftovers", async () => {
    const before = await Founder.countDocuments();
    const body = { login: "race@example.com", password: "secret123", lang: "en", consent: true };
    const codes = (await Promise.all([1, 2, 3].map(() => request(app).post("/api/auth/signup").send(body)))).map((r) => r.status).sort();
    expect(codes).toEqual([201, 409, 409]);
    expect(await Founder.countDocuments()).toBe(before + 1);
  });
});

describe("uploads", () => {
  it("too large is 413 and a file that is not a picture is 415, whatever it says it is", async () => {
    const { fid, h } = await demo();
    const send = (b: Buffer) => request(app).post(`/api/quotation/${fid}`).set(h).attach("photo", b, { filename: "q.jpg", contentType: "image/jpeg" });
    const big = await send(Buffer.alloc(9 * 1024 * 1024));
    expect(big.status).toBe(413);
    expect(big.body.error).toBe("file_too_large");
    expect((await send(Buffer.from("<script>alert(1)</script>"))).status).toBe(415);
  });
});

describe("speech files", () => {
  it("are kept in her own folder and deleted with her data", async () => {
    const { fid, h } = await signUp(app);
    expect((await request(app).post("/api/speech/synthesize").set(h).send({ text: "Sunita, your loan is ready", lang: "en" })).status).toBe(200);
    const dir = path.join(getSettings().outputDir, fid);
    expect(fs.readdirSync(path.join(dir, "tts"))).toHaveLength(1);
    await request(app).delete("/api/me").set(h);
    expect(fs.existsSync(dir)).toBe(false);
  });
});

describe("starting up", () => {
  it("the health check answers before the database is ready; other calls wait for it", async () => {
    let open = () => {};
    const slow = createApp({ ready: new Promise<void>((r) => (open = r)) });
    const health = await request(slow).get("/api/health");
    expect(health.body).toEqual({ ok: true });
    expect(health.headers["x-content-type-options"]).toBe("nosniff");
    let done = false;
    const config = request(slow).get("/api/config").then((r) => ((done = true), r));
    await new Promise((r) => setTimeout(r, 60));
    expect(done).toBe(false);
    open();
    expect((await config).status).toBe(200);
  });
});
