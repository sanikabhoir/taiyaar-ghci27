/**
 * B6: "My name is Sunita, I am 28 years old and I want to start a namkeen making unit in Nashik city" saved only
 * the name, and the next question asked which business. B7: the chat asked her to choose the scheme.
 * B8: the progress counter did not match what is required, and "Start over" left the old results.
 */
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { checkins, interviews, projects } from "../../src/db/repositories.js";
import { handleAnswer, newState, REQUIRED_FIELDS, startInterview } from "../../src/interview/flow.js";
import { extractFacts } from "../../src/interview/ruleExtract.js";
import { getLLM } from "../../src/llm/index.js";
import { benchLookup } from "../../src/services/bench.js";
import { signUp } from "../helpers/auth.js";
import { startTestDb, stopTestDb } from "../helpers/db.js";
import { chatViaApi } from "../helpers/persona.js";

const SUNITA = "My name is Sunita, I am 28 years old and I want to start a namkeen making unit in Nashik city";

describe("B6: every fact in one message is saved", () => {
  it("rule extraction finds name, age, business, town and area", () => {
    expect(extractFacts(SUNITA)).toEqual({ name: "Sunita", age: 28, business_type: "snacks", location: "Nashik", area: "urban" });
    expect(extractFacts("मेरा नाम सुनीता है, मेरी उम्र 28 साल है और मैं नासिक शहर में चकली बनाने का काम शुरू करना चाहती हूँ")).toMatchObject({ name: "सुनीता", age: 28, business_type: "snacks", area: "urban" });
    expect(extractFacts("Mera naam Meena hai, Ramnagar gaon mein silai ka kaam")).toMatchObject({ name: "Meena", business_type: "tailoring", location: "Ramnagar", area: "rural" });
  });
  it("synonyms map to the three businesses", () => {
    for (const w of ["namkeen", "papad", "chakli", "snacks"]) expect(extractFacts(`I make ${w}`).business_type, w).toBe("snacks");
    for (const w of ["silai", "stitching", "boutique"]) expect(extractFacts(`I want to do ${w}`).business_type, w).toBe("tailoring");
    for (const w of ["parlour", "salon"]) expect(extractFacts(`I want to open a ${w}`).business_type, w).toBe("beauty_parlour");
  });
  it("the chat fills them all, confirms in one line, and skips their questions", async () => {
    const llm = await getLLM();
    const state = newState();
    await startInterview(llm, state, benchLookup);
    const reply = await handleAnswer(llm, state, SUNITA, benchLookup);
    expect(state.values.name?.value).toBe("Sunita");
    expect(state.values.age?.value).toBe(28);
    expect(state.values.business_type?.value).toBe("snacks");
    expect(state.values.location?.value).toBe("Nashik");
    expect(state.values.area?.value).toBe("urban");
    for (const f of ["name", "age", "business_type", "location", "area"]) expect(state.values[f]?.confirmed, f).toBe(true);
    const firstLine = reply.text.en.split(/(?<=\.)\s/)[0];
    expect(firstLine).toMatch(/Sunita/);
    expect(firstLine).toMatch(/28/);
    expect(firstLine).toMatch(/snack/i);
    expect(firstLine).toMatch(/Nashik/);
    expect(["name", "business_type", "age", "area", "location"]).not.toContain(reply.field);
  });
});

describe("B7: Taiyaar chooses the scheme, not her", () => {
  it("the chat never asks about the scheme and it is not required", async () => {
    expect(REQUIRED_FIELDS).not.toContain("scheme");
  });
});

describe("B8: one profile; honest progress; start over resets everything", () => {
  beforeAll(startTestDb);
  afterAll(stopTestDb);
  const app = createApp();

  it("the counter counts every question, and is full exactly when the details are complete", async () => {
    const { h, fid } = await signUp(app, { lang: "en" });
    const s = await request(app).post(`/api/interview/${fid}/start`).set(h);
    expect(s.body.progress).toEqual({ answered: 0, total: 22 });
    const a = await request(app).post(`/api/interview/${fid}/answer`).set(h).send({ text: SUNITA });
    expect(a.body.progress.answered).toBe(5); // name, business, area, age, place
    const other = await signUp(app, { lang: "en" });
    const done = await chatViaApi(app, other.h, other.fid, "meena");
    expect(done.body.done).toBe(true);
    expect(done.body.progress.answered).toBe(done.body.progress.total);
    const again = await request(app).post(`/api/interview/${other.fid}/start`).set(other.h);
    expect(again.body.reply.text).toMatch(/complete/);
    expect(again.body.progress.answered).toBe(again.body.progress.total);
  });

  it("the chat never asks for the scheme; the project file gets Taiyaar's recommendation", async () => {
    const { h, fid } = await signUp(app, { lang: "en" });
    await chatViaApi(app, h, fid, "meena");
    const st = (await interviews.get(fid))!;
    expect(st.transcript.some((t) => t.field === "scheme")).toBe(false);
    const file = (await projects.get(fid))!;
    expect(["pmegp", "mudra"]).toContain(file.input.scheme);
    expect(file.schemeChosenBy).toBe("taiyaar");
  });

  it("start over resets the profile and all its results", async () => {
    const { h, fid } = await signUp(app, { lang: "en", persona: "sunita" });
    await request(app).post(`/api/checkins/${fid}`).set(h).send({ unitsSold: 50, daysWorked: 6, problem: "none" });
    expect((await request(app).get("/api/me").set(h)).body.registered).toBe(true);
    const r = await request(app).post(`/api/interview/${fid}/restart`).set(h);
    expect(r.status).toBe(200);
    const me = (await request(app).get("/api/me").set(h)).body;
    expect(me.registered).toBe(false);
    expect(me.draftStarted).toBe(false);
    expect(await projects.get(fid)).toBeNull();
    expect(await interviews.get(fid)).toBeNull();
    expect(await checkins.list(fid)).toHaveLength(0);
    expect((await request(app).get(`/api/business/${fid}`).set(h)).body.values).toEqual({});
  });
});

describe("B6: the rules only take what she clearly said", () => {
  it("no false facts from ordinary answers", () => {
    expect(extractFacts("Mujhe silai ka paanch saal ka anubhav hai")).not.toHaveProperty("age");
    expect(extractFacts("I have 12 years experience in tailoring")).not.toHaveProperty("age");
    expect(extractFacts("सामान का नाम इस्त्री, दाम 2000")).not.toHaveProperty("name");
    expect(extractFacts("Main silai ka kaam gaon mein karungi")).toMatchObject({ area: "rural" });
    expect(extractFacts("Main silai ka kaam gaon mein karungi")).not.toHaveProperty("location");
    expect(extractFacts("Can I answer in Hindi?")).not.toHaveProperty("location");
    expect(extractFacts("I am 34")).toMatchObject({ age: 34 });
  });
});
