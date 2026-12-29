/** Test helper: sign up through the real API (and optionally attach a persona's project file). */
import type { Express } from "express";
import request from "supertest";
import type { Lang } from "../../src/lib/lang.js";
import { saveSampleFile } from "../../src/services/projectFile.js";

let n = 0;

export async function signUp(app: Express, opts: { persona?: string; lang?: Lang; login?: string; password?: string } = {}) {
  const login = opts.login ?? `founder${++n}-${Date.now()}@example.com`;
  const r = await request(app)
    .post("/api/auth/signup")
    .send({ login, password: opts.password ?? "secret123", lang: opts.lang ?? "hi", consent: true });
  if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${JSON.stringify(r.body)}`);
  const fid: string = r.body.user.founderId;
  if (opts.persona) await saveSampleFile(fid, opts.persona);
  return { token: r.body.token as string, fid, login, h: { Authorization: `Bearer ${r.body.token}` } };
}
