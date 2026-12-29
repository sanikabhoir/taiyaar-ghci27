/**
 * Authentication: passwords hashed with scrypt (Node crypto, random 16-byte salt), sessions as
 * HS256 JSON Web Tokens signed with JWT_SECRET. No password or token is ever logged.
 */
import crypto from "node:crypto";
import { promisify } from "node:util";
import type { NextFunction, Request, Response } from "express";
import { users } from "../db/repositories.js";
import { getSettings } from "../settings.js";
import { HttpError } from "./http.js";
import type { Lang } from "./lang.js";

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 } as const;

/** Off the main thread, so one login never holds up the other visitors. */
const scrypt = promisify<string, Buffer, number, crypto.ScryptOptions, Buffer>(crypto.scrypt);

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, hashB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(actual, expected);
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (data: string) => crypto.createHmac("sha256", getSettings().jwtSecret).update(data).digest();

export interface TokenClaims {
  sub: string;
  fid: string;
  iat: number;
  exp: number;
}

export function issueJwt(userId: string, founderId: string, nowSec = Math.floor(Date.now() / 1000)): string {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({ sub: userId, fid: founderId, iat: nowSec, exp: nowSec + getSettings().jwtTtlHours * 3600 }));
  return `${header}.${payload}.${b64url(sign(`${header}.${payload}`))}`;
}

export function verifyJwt(token: string, nowSec = Math.floor(Date.now() / 1000)): TokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, payload, sig] = parts;
  try {
    const h = JSON.parse(Buffer.from(header, "base64url").toString()) as { alg?: string };
    if (h.alg !== "HS256") return null;
    const given = Buffer.from(sig, "base64url");
    const expected = sign(`${header}.${payload}`);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString()) as TokenClaims;
    return typeof claims.exp === "number" && claims.exp > nowSec && claims.sub && claims.fid ? claims : null;
  } catch {
    return null;
  }
}

export interface AuthInfo {
  userId: string;
  founderId: string;
  lang: Lang;
}

declare module "express-serve-static-core" {
  interface Request {
    auth?: AuthInfo;
  }
}

/** Requires a valid Bearer token whose user still exists; sets req.auth (with her current language). */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const h = req.headers.authorization ?? "";
    const claims = h.startsWith("Bearer ") ? verifyJwt(h.slice(7)) : null;
    if (!claims) throw new HttpError(401, "unauthorized", "please log in");
    const user = await users.byId(claims.sub);
    if (!user || user.founderId !== claims.fid) throw new HttpError(401, "unauthorized", "please log in");
    req.auth = { userId: user._id, founderId: user.founderId, lang: user.lang };
    next();
  } catch (err) {
    next(err);
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Every founder id in the URL (or body.founderId) must be her own: no one can open another founder's file. */
export function requireOwnFounder(req: Request, _res: Response, next: NextFunction) {
  const own = req.auth?.founderId;
  const ids = [...(req.path.match(UUID) ?? []), ...(typeof req.body?.founderId === "string" ? [req.body.founderId] : [])];
  if (!own || ids.some((id) => id.toLowerCase() !== own.toLowerCase())) return next(new HttpError(403, "forbidden", "not your file"));
  next();
}

/**
 * The language on her screen. The app sends it with every request (X-Taiyaar-Lang), so a page loaded just
 * after she switches language is never answered in the old one; her saved language is the fallback.
 */
export const LANG_HEADER = "x-taiyaar-lang";
export const langOf = (req: Request): Lang => {
  const h = req.headers[LANG_HEADER];
  if (h === "hi" || h === "en") return h;
  return req.auth?.lang ?? "hi";
};
