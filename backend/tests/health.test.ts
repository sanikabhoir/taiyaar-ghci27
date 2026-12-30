import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { getConfig } from "../src/config/schemes.js";
import { loadSettings } from "../src/settings.js";

describe("scaffold", () => {
  it("GET /health returns ok in mock mode", async () => {
    const res = await request(createApp()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("default ports are 8080 (API), 5173 (web), 27017 (MongoDB)", () => {
    const saved = { ...process.env };
    delete process.env.API_PORT;
    delete process.env.FRONTEND_PORT;
    delete process.env.MONGODB_URI;
    delete process.env.MONGODB_PORT;
    delete process.env.CORS_ORIGINS;
    const s = loadSettings();
    process.env = saved;
    expect(s.port).toBe(8080);
    expect(s.corsOrigins).toContain("http://localhost:5173");
    expect(s.mongodbUri).toBe("mongodb://localhost:27017/taiyaar");
  });

  it("AI provider: XAI/GROK key -> xAI, GROQ key -> Groq, no key -> none (mock)", async () => {
    const { detectLlmEndpoint } = await import("../src/settings.js");
    const saved = { ...process.env };
    for (const k of ["XAI_API_KEY", "GROK_API_KEY", "GROQ_API_KEY", "LLM_BASE_URL"]) delete process.env[k];
    expect(detectLlmEndpoint()).toBeNull();
    process.env.GROQ_API_KEY = "test-groq";
    expect(detectLlmEndpoint()).toMatchObject({ vendor: "groq", baseUrl: "https://api.groq.com/openai/v1" });
    process.env.XAI_API_KEY = "test-xai";
    expect(detectLlmEndpoint()).toMatchObject({ vendor: "xai", baseUrl: "https://api.x.ai/v1" });
    process.env = saved;
  });

  it("every PMEGP and Mudra rule is verified, with its place in the official document; planning assumptions are not", () => {
    const leaves = getConfig().leaves();
    expect(leaves.length).toBeGreaterThan(30);
    for (const [p, leaf] of leaves) {
      expect(leaf.source, p).toBeTruthy();
      const isRule = /^(pmegp|mudra|documents\.pmegp)\b/.test(p) && !/^Planning assumption/.test(leaf.source);
      expect(leaf.verified, p).toBe(isRule);
      // the portal notice is a web page that changes, so it has a date and a link instead
      if (isRule && p !== "pmegp.application_status" && !p.endsWith(".name")) expect(leaf.checked, p).toBeTruthy();
    }
  });
});
