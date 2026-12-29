import { Router } from "express";
import { requireAuth, requireOwnFounder } from "../lib/auth.js";
import { accountLimits, publicLimits } from "../lib/rateLimit.js";
import { router as auth } from "./auth.js";
import { router as business } from "./business.js";
import { router as checkinsApi } from "./checkins.js";
import { router as config } from "./config.js";
import { router as interview } from "./interview.js";
import { router as project } from "./project.js";
import { publicRouter as quotationPublic, router as quotation } from "./quotation.js";
import { router as rehearsal } from "./rehearsal.js";
import { router as schemes } from "./schemes.js";
import { router as speech } from "./speech.js";
import { router as util } from "./util.js";

/** All API routers, mounted under /api. Everything except sign-up, log-in, config and sample images needs a login. */
export function apiRouter(): Router {
  const r = Router();
  r.use(...publicLimits(), auth, config, quotationPublic);
  const secured = Router();
  secured.use(requireAuth, requireOwnFounder, ...accountLimits());
  for (const sub of [business, interview, speech, schemes, quotation, project, rehearsal, checkinsApi, util]) secured.use(sub);
  r.use(secured);
  return r;
}
