/** Express app factory (no listening, no DB connect: tests use it with Supertest). */
import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { apiRouter } from "./api/index.js";
import { HttpError } from "./lib/http.js";
import { getSettings } from "./settings.js";

/** The built React app, on the same port as the API; every page path gets index.html (React Router takes over). */
function serveWeb(app: express.Express, dir: string) {
  app.use("/assets", express.static(path.join(dir, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
  app.use(express.static(dir, { index: false, maxAge: "1h" }));
  app.get("/{*page}", (_req, res) => {
    res.set("Cache-Control", "no-cache").sendFile("index.html", { root: dir, cacheControl: false });
  });
}

export function createApp(opts: { webDir?: string } = {}) {
  const settings = getSettings();
  const app = express();
  app.disable("x-powered-by");
  if (settings.trustProxy) app.set("trust proxy", 1);
  app.use(cors({ origin: settings.corsOrigins }));
  app.use(express.json({ limit: "2mb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  // the host's health check: no login, not counted by the rate limits
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api", apiRouter());
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found" });
  });

  const webDir = opts.webDir ?? (settings.production ? settings.webDir : "");
  if (webDir && fs.existsSync(path.join(webDir, "index.html"))) serveWeb(app, webDir);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: "invalid_input", issues: err.issues });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.code, message: err.message });
      return;
    }
    // static files and the body parser report their own 4xx (missing asset, broken JSON, too large)
    const status = (err as { status?: number }).status;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: status === 404 ? "not_found" : "bad_request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "internal_error", message: "Something went wrong" });
  });
  return app;
}
