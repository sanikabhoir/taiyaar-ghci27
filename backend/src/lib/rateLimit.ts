/**
 * Request limits for the public demo, in memory (one server process). RATE_LIMIT=off turns them off (tests).
 *  - every API call:    per IP
 *  - log in / sign up:  per IP
 *  - AI and voice:      per IP AND per account
 * The total spend is capped separately, see budget.ts.
 */
import type { Request, RequestHandler } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { getSettings } from "../settings.js";

const MIN = 60_000;

/**
 * The visitor's IP. Cloudflare (both the quick tunnel and Render's edge) sets CF-Connecting-IP itself, replacing
 * any value the visitor sends. It is read only when TRUST_PROXY=true; otherwise anyone could fake it.
 */
export function clientIp(req: Request): string {
  const cf = req.headers["cf-connecting-ip"];
  const ip = getSettings().trustProxy && typeof cf === "string" && cf ? cf : (req.ip ?? "unknown");
  return ip.includes(":") ? ipKeyGenerator(ip) : ip;
}

function limiter(windowMs: number, limit: number, key: (req: Request) => string, extra: { skipSuccessfulRequests?: boolean } = {}): RequestHandler {
  return rateLimit({
    windowMs,
    limit,
    keyGenerator: key,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ error: "rate_limited", message: "Too many requests. Please wait a few minutes and try again." });
    },
    ...extra,
  });
}

/** Requests that can spend AI or voice credits. */
const AI_POST = /^\/(interview\/[^/]+\/(start|answer)|schemes\/ask|rehearsal\/[^/]+\/answer|checkins\/[^/]+(\/simulate)?|quotation\/[^/]+(\/sample\/[^/]+)?|speech\/[^/]+)\/?$/;
const AI_GET = /^\/outputs\/[^/]+\/summary(\.wav)?\/?$/;
export const spendsCredits = (method: string, path: string) =>
  method === "POST" ? AI_POST.test(path) : method === "PUT" ? path.startsWith("/business/") : method === "GET" && AI_GET.test(path);

const onlyAi =
  (h: RequestHandler): RequestHandler =>
  (req, res, next) =>
    spendsCredits(req.method, req.path) ? h(req, res, next) : next();

export function publicLimits(): RequestHandler[] {
  if (!getSettings().rateLimit) return [];
  const login = limiter(15 * MIN, 20, clientIp, { skipSuccessfulRequests: true });
  const signup = limiter(60 * MIN, 20, clientIp);
  const demo = limiter(60 * MIN, 40, clientIp); // several judges may share one office network
  return [
    limiter(5 * MIN, 600, clientIp),
    (req, res, next) => (req.path === "/auth/login" ? login(req, res, next) : req.path === "/auth/signup" ? signup(req, res, next) : req.path === "/auth/demo" ? demo(req, res, next) : next()),
    onlyAi(limiter(10 * MIN, getSettings().aiLimitPerIp, clientIp)),
  ];
}

/** After the login check: the account's own allowance, whatever IP she comes from. */
export function accountLimits(): RequestHandler[] {
  if (!getSettings().rateLimit) return [];
  return [onlyAi(limiter(10 * MIN, getSettings().aiLimitPerAccount, (req) => req.auth!.userId))];
}
