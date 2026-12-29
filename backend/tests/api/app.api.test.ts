import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { Founder, Interview, ProjectFile, User } from "../../src/db/models.js";
import { parseLogin } from "../../src/api/auth.js";
import { issueJwt, verifyJwt, hashPassword, verifyPassword } from "../../src/lib/auth.js";
import { isPureLanguage } from "../../src/lib/lang.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { chatViaApi, personaForm } from "../helpers/persona.js";

const app = createApp();
beforeAll(startTestDb);
afterAll(stopTestDb);

describe("passwords and tokens", () => {
  it("hashes passwords (never stored as given) and verifies them", async () => {
    const h = await hashPassword("secret123");
    expect(h).not.toContain("secret123");
    expect(await verifyPassword("secret123", h)).toBe(true);
    expect(await verifyPassword("secret124", h)).toBe(false);
    expect(await hashPassword("secret123")).not.toBe(h); // salted
  });
  it("tokens are signed and expire", () => {
    const t = issueJwt("u1", "f1");
    expect(verifyJwt(t)).toMatchObject({ sub: "u1", fid: "f1" });
    const [a, b, c] = t.split(".");
    const forged = `${a}.${Buffer.from(JSON.stringify({ sub: "u2", fid: "f2", iat: 0, exp: 9e9 })).toString("base64url")}.${c}`;
    expect(verifyJwt(forged)).toBeNull();
    expect(verifyJwt(`${a}.${b}`)).toBeNull();
    expect(verifyJwt(issueJwt("u1", "f1", 1000))).toBeNull();
  });
  it("login is an email address or an Indian mobile number", () => {
    expect(parseLogin("Meena@Example.com")).toEqual({ email: "meena@example.com" });
    expect(parseLogin("+91 98765-43210")).toEqual({ phone: "9876543210" });
    expect(parseLogin("09876543210")).toEqual({ phone: "9876543210" });
    expect(parseLogin("12345")).toBeNull();
    expect(parseLogin("5876543210")).toBeNull();
  });
});

describe("sign up, log in, me", () => {
  it("signs up with a mobile number and logs in again", async () => {
    const r = await request(app).post("/api/auth/signup").send({ login: "98765 43210", password: "secret123", lang: "en", consent: true });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ phone: "9876543210", lang: "en" });
    const stored = await User.findOne({ phone: "9876543210" }).lean();
    expect(stored!.passwordHash).not.toContain("secret123");
    const dup = await request(app).post("/api/auth/signup").send({ login: "+919876543210", password: "other1234", consent: true });
    expect(dup.status).toBe(409);
    const ok = await request(app).post("/api/auth/login").send({ login: "9876543210", password: "secret123" });
    expect(ok.status).toBe(200);
    const me = await request(app).get("/api/me").set({ Authorization: `Bearer ${ok.body.token}` });
    expect(me.body).toMatchObject({ registered: false, draftStarted: false, user: { lang: "en" } });
  });
  it("refuses bad sign-ups and wrong passwords with one message", async () => {
    expect((await request(app).post("/api/auth/signup").send({ login: "a@b.co", password: "short", consent: true })).status).toBe(400);
    expect((await request(app).post("/api/auth/signup").send({ login: "a@b.co", password: "longenough" })).status).toBe(400);
    expect((await request(app).post("/api/auth/signup").send({ login: "nobody", password: "longenough", consent: true })).body.error).toBe("invalid_login");
    await signUp(app, { login: "rani@example.com" });
    const wrong = await request(app).post("/api/auth/login").send({ login: "rani@example.com", password: "nottheone" });
    const unknown = await request(app).post("/api/auth/login").send({ login: "ghost@example.com", password: "nottheone" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });
  it("remembers the language per user", async () => {
    const u = await signUp(app, { lang: "hi" });
    expect((await request(app).patch("/api/me").set(u.h).send({ lang: "en" })).body.lang).toBe("en");
    expect((await request(app).get("/api/me").set(u.h)).body.user.lang).toBe("en");
    const again = await request(app).post("/api/auth/login").send({ login: u.login, password: "secret123" });
    expect(again.body.user.lang).toBe("en");
    expect((await request(app).patch("/api/me").set(u.h).send({ lang: "fr" })).status).toBe(400);
  });
  it("every private endpoint needs a valid token", async () => {
    expect((await request(app).get("/api/me")).status).toBe(401);
    expect((await request(app).get("/api/me").set({ Authorization: "Bearer nonsense" })).status).toBe(401);
    const u = await signUp(app);
    expect((await request(app).get(`/api/business/${u.fid}`)).status).toBe(401);
    expect((await request(app).get(`/api/project/${u.fid}`)).status).toBe(401);
  });
  it("one founder cannot read or change another founder's data", async () => {
    const a = await signUp(app, { persona: "meena" });
    const b = await signUp(app);
    for (const path of [`/api/business/${a.fid}`, `/api/project/${a.fid}`, `/api/interview/${a.fid}`, `/api/rehearsal/${a.fid}`]) {
      expect((await request(app).get(path).set(b.h)).status, path).toBe(403);
    }
    expect((await request(app).put(`/api/business/${a.fid}`).set(b.h).send({ values: { name: "X" } })).status).toBe(403);
    expect((await request(app).get(`/api/business/not-a-uuid`).set(b.h)).status).toBe(400);
  });
});

describe("register your business: form and chat save the same profile", () => {
  it("the form registers Meena and the engine gives her verdict", async () => {
    const u = await signUp(app);
    const form = await personaForm("meena");
    const r = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: form, complete: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ complete: true, registered: true, verdict: "READY_WITH_SMALLER_LOAN" });
    const me = await request(app).get("/api/me").set(u.h);
    expect(me.body).toMatchObject({ registered: true, verdict: "READY_WITH_SMALLER_LOAN", founder: { name: "Meena" } });
  });

  it("activity and education may be left empty", async () => {
    const u = await signUp(app);
    const form = { ...(await personaForm("sunita")) } as Record<string, unknown>;
    delete form.activity;
    delete form.education;
    const r = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: form, complete: true });
    expect(r.status).toBe(200);
    expect(r.body.registered).toBe(true);
  });

  it("validates the form section by section", async () => {
    const u = await signUp(app);
    const form = await personaForm("lata");
    const bad = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: { ...form, age: 7 }, complete: true });
    expect(bad.status).toBe(400);
    const missing = { ...form } as Record<string, unknown>;
    delete missing.pricePerUnit;
    expect((await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: missing, complete: true })).status).toBe(400);
    const noKit = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: { ...form, capex: {}, extraItems: [] }, complete: true });
    expect(noKit.status).toBe(400);
    const wrongItem = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: { businessType: "tailoring", capex: { oven: 5 } } });
    expect(wrongItem.status).toBe(400);
  });

  it("a draft from the form is continued in the chat, and the form shows what the chat collected", async () => {
    const u = await signUp(app);
    await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: { name: "Sunita", businessType: "snacks" } });
    const chat = await request(app).post(`/api/interview/${u.fid}/start`).set(u.h);
    expect(chat.body.reply.field).toBe("area"); // never "scheme": Taiyaar recommends it
    expect(chat.body.reply.text).toContain("वापस आने का शुक्रिया");
    await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ text: "गाँव में" });
    const f = await request(app).get(`/api/business/${u.fid}`).set(u.h);
    expect(f.body.values).toMatchObject({ name: "Sunita", businessType: "snacks", area: "rural" });
    expect(f.body.catalog.snacks.items.length).toBeGreaterThan(0);
    expect((await request(app).get("/api/me").set(u.h)).body).toMatchObject({ registered: false, draftStarted: true });
  });

  it("the chat registers Lata in English and edits later through the form rebuild the file", async () => {
    const u = await signUp(app, { lang: "en" });
    const res = await chatViaApi(app, u.h, u.fid, "lata");
    expect(res.body.done).toBe(true);
    expect(res.body.verdict).toBeTruthy();
    const t = await request(app).get(`/api/interview/${u.fid}`).set(u.h);
    for (const line of t.body.transcript.filter((x: { role: string }) => x.role === "taiyaar")) expect(isPureLanguage(line.text, "en"), line.text).toBe(true);
    const form = (await request(app).get(`/api/business/${u.fid}`).set(u.h)).body.values;
    const units = async () => ((await ProjectFile.findOne({ founderId: u.fid }).lean()) as unknown as { input: { expectedUnitsPerDay: number } }).input.expectedUnitsPerDay;
    const before = await units();
    const edited = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: { ...form, expectedUnitsPerDay: form.expectedUnitsPerDay * 3 }, complete: true });
    expect(edited.body.registered).toBe(true);
    expect(await units()).toBe(before * 3);
  });

  it("restarting the chat starts from the first question", async () => {
    const u = await signUp(app);
    await request(app).post(`/api/interview/${u.fid}/start`).set(u.h);
    await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ text: "Sunita" });
    await request(app).post(`/api/interview/${u.fid}/restart`).set(u.h);
    expect((await request(app).post(`/api/interview/${u.fid}/start`).set(u.h)).body.reply.field).toBe("name");
    expect((await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ text: "" })).status).toBe(400);
  });
});

describe("chat: skip a question, then finish it in the form", () => {
  it("the skip button moves on; the form-fill of the skipped answer completes registration", async () => {
    const u = await signUp(app, { lang: "en" });
    await request(app).post(`/api/interview/${u.fid}/start`).set(u.h);
    await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ text: "Meena" });
    const r1 = await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ text: "hmm" });
    expect(r1.body.reply.kind).toBe("clarify");
    const r2 = await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ text: "hmm" });
    expect(r2.body.reply).toMatchObject({ kind: "choice", expects: "choice", formField: "businessType" });
    const r3 = await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ action: "skip" });
    expect(r3.status).toBe(200);
    expect(r3.body.reply.field).toBe("area");
    expect((await request(app).post(`/api/interview/${u.fid}/answer`).set(u.h).send({ action: "other" })).status).toBe(400);
    // the profile is not complete while the skipped business type is missing; filling it in completes it
    const form = await personaForm("meena");
    const { businessType: _skip, capex: _c, ...rest } = form;
    const draft = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: rest, complete: false });
    expect(draft.body.complete).toBe(false);
    const full = await request(app).put(`/api/business/${u.fid}`).set(u.h).send({ values: form, complete: true });
    expect(full.body, JSON.stringify(full.body).slice(0, 300)).toMatchObject({ registered: true });
  });
});

describe("delete my account", () => {
  it("removes the user, the founder and every related record", async () => {
    const u = await signUp(app, { persona: "lata" });
    expect(await ProjectFile.countDocuments({ founderId: u.fid })).toBe(1);
    expect((await request(app).delete("/api/me").set(u.h)).body.deleted).toBe(true);
    expect(await Founder.countDocuments({ _id: u.fid })).toBe(0);
    expect(await Interview.countDocuments({ founderId: u.fid })).toBe(0);
    expect(await ProjectFile.countDocuments({ founderId: u.fid })).toBe(0);
    expect(await User.countDocuments({ founderId: u.fid })).toBe(0);
    expect((await request(app).get("/api/me").set(u.h)).status).toBe(401);
  });
});

describe("growth and config", () => {
  it("growth gives 12 months and yearly totals from the engine", async () => {
    const u = await signUp(app, { persona: "meena" });
    const g = await request(app).get(`/api/project/${u.fid}/growth`).set(u.h);
    expect(g.status).toBe(200);
    expect(g.body.monthly).toHaveLength(12);
    expect(g.body.monthly[0]).toHaveProperty("cashAfterLoan");
    expect(g.body.yearly.length).toBeGreaterThan(0);
  });
  it("public config tells the app whether voice and photo reading are on", async () => {
    const c = await request(app).get("/api/config");
    expect(c.body).toMatchObject({ voiceEnabled: expect.any(Boolean), quotationPhotoEnabled: expect.any(Boolean) });
    expect(JSON.stringify(c.body)).not.toMatch(/key/i);
  });
});
