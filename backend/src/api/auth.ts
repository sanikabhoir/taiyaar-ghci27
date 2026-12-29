/**
 * Sign up / log in with an email address OR a mobile number, plus a password (min 8 characters).
 * Passwords are stored only as scrypt hashes; the session is a JWT. Each user owns one founder file.
 */
import { Router } from "express";
import { z } from "zod";
import { founders, interviews, projects, users } from "../db/repositories.js";
import { hashPassword, issueJwt, langOf, requireAuth, verifyPassword } from "../lib/auth.js";
import { ah, HttpError } from "../lib/http.js";
import { createDemo, removeOldDemos, translateDemo } from "../services/demo.js";

export const router = Router();

/** "name@example.com" -> {email}; "98765 43210" / "+91-9876543210" -> {phone: "9876543210"}. */
export function parseLogin(raw: string): { email: string } | { phone: string } | null {
  const s = raw.trim();
  if (s.includes("@")) return z.email().safeParse(s.toLowerCase()).success ? { email: s.toLowerCase() } : null;
  const digits = s.replace(/[\s\-()]/g, "").replace(/^(\+91|0091|91(?=\d{10}$)|0(?=\d{10}$))/, "");
  return /^[6-9]\d{9}$/.test(digits) ? { phone: digits } : null;
}

const Login = z.string().trim().min(3).max(120);
const Password = z.string().min(8, { message: "password_too_short" }).max(200);
const SignupSchema = z.object({
  login: Login,
  password: Password,
  lang: z.enum(["hi", "en"]).default("hi"),
  consent: z.literal(true, { message: "consent_required" }),
});
const LoginSchema = z.object({ login: Login, password: z.string().min(1).max(200) });
const LangSchema = z.object({ lang: z.enum(["hi", "en"]) });

router.post(
  "/auth/signup",
  ah(async (req, res) => {
    const body = SignupSchema.parse(req.body);
    const login = parseLogin(body.login);
    if (!login) throw new HttpError(400, "invalid_login", "enter a valid email address or 10-digit mobile number");
    if (await users.byLogin(login)) throw new HttpError(409, "account_exists", "an account with this email or mobile number already exists");
    const passwordHash = await hashPassword(body.password);
    const founder = await founders.create(body.lang);
    const user = await users.create({ ...login, passwordHash, lang: body.lang, founderId: founder._id }).catch(async (err: { code?: number }) => {
      await founders.deleteAll(founder._id); // no founder file without an account
      // the same login was signed up at the same moment (e.g. a double tap)
      throw err.code === 11000 ? new HttpError(409, "account_exists", "an account with this email or mobile number already exists") : err;
    });
    res.status(201).json({ token: issueJwt(user._id, founder._id), user: { id: user._id, founderId: founder._id, lang: user.lang, ...login } });
  }),
);

router.post(
  "/auth/login",
  ah(async (req, res) => {
    const body = LoginSchema.parse(req.body);
    const login = parseLogin(body.login);
    const user = login ? await users.byLogin(login) : null;
    // same answer for "no such user" and "wrong password"
    if (!user || !(await verifyPassword(body.password, user.passwordHash))) throw new HttpError(401, "bad_credentials", "wrong login or password");
    res.json({ token: issueJwt(user._id, user.founderId), user: { id: user._id, founderId: user.founderId, lang: user.lang, email: user.email, phone: user.phone } });
  }),
);

/** "Try the demo": a private copy of the fictional founder, already filled in. No sign-up. */
router.post(
  "/auth/demo",
  ah(async (req, res) => {
    const { lang } = LangSchema.parse(req.body);
    const user = await createDemo(lang);
    void removeOldDemos().catch((err: Error) => console.warn("removing old demo accounts failed:", err.message));
    res.status(201).json({ token: issueJwt(user._id, user.founderId), user: { id: user._id, founderId: user.founderId, lang } });
  }),
);

/** Dashboard state: who she is, her language, and how far registration has got. */
router.get(
  "/me",
  requireAuth,
  ah(async (req, res) => {
    const { userId, founderId } = req.auth!;
    const [user, founder, state, file] = await Promise.all([users.byId(userId), founders.get(founderId), interviews.get(founderId), projects.get(founderId)]);
    res.json({
      user: { id: userId, email: user?.email ?? null, phone: user?.phone ?? null, lang: langOf(req) },
      /** The fictional "Try the demo" founder. */
      demo: founder.isSample,
      founder: { id: founderId, name: founder.name || (state?.values.name?.value as string | undefined) || "" },
      registered: file !== null,
      draftStarted: Boolean(state && Object.keys(state.values).length),
      verdict: file?.verdict ?? null,
      plan: file?.plan ?? null,
    });
  }),
);

router.patch(
  "/me",
  requireAuth,
  ah(async (req, res) => {
    const { lang } = LangSchema.parse(req.body);
    await users.setLang(req.auth!.userId, lang);
    if ((await founders.get(req.auth!.founderId)).isSample) await translateDemo(req.auth!.founderId, lang);
    res.json({ lang });
  }),
);

/** Delete my account and every record and generated file. */
router.delete(
  "/me",
  requireAuth,
  ah(async (req, res) => {
    await founders.deleteAll(req.auth!.founderId);
    await users.remove(req.auth!.userId);
    res.json({ deleted: true });
  }),
);
