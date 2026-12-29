/** Runtime settings from environment variables. Mock mode is the default (tests, e2e). */
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

export const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_DIR = path.resolve(BACKEND_DIR, "..");

dotenv.config({ path: path.join(REPO_DIR, ".env"), quiet: true } as dotenv.DotenvConfigOptions);

/** Value of an env var, without an inline "# comment" and surrounding spaces. */
const env = (name: string, fallback = ""): string => (process.env[name] ?? fallback).replace(/\s+#.*$/, "").trim();

/**
 * The Grok-compatible LLM endpoint, chosen by which key is present:
 *  XAI_API_KEY or GROK_API_KEY -> xAI Grok (https://api.x.ai/v1)
 *  GROQ_API_KEY                -> Groq     (https://api.groq.com/openai/v1)
 * Both speak the OpenAI chat-completions protocol.
 */
export interface LlmEndpoint {
  vendor: "xai" | "groq";
  baseUrl: string;
  apiKey: string;
}

export function detectLlmEndpoint(): LlmEndpoint | null {
  const xai = env("XAI_API_KEY") || env("GROK_API_KEY");
  if (xai) return { vendor: "xai", baseUrl: env("LLM_BASE_URL", "https://api.x.ai/v1"), apiKey: xai };
  const groq = env("GROQ_API_KEY");
  if (groq) return { vendor: "groq", baseUrl: env("LLM_BASE_URL", "https://api.groq.com/openai/v1"), apiKey: groq };
  return null;
}

export interface Settings {
  port: number;
  /** Address to listen on; empty = all. The share script uses 127.0.0.1 so only the tunnel can reach the app. */
  host: string;
  production: boolean;
  /** True only behind Cloudflare/Render: the visitor IP then comes from their header. */
  trustProxy: boolean;
  rateLimit: boolean;
  /** AI and voice requests per 10 minutes. */
  aiLimitPerAccount: number;
  aiLimitPerIp: number;
  /** Paid provider calls per day, all visitors together. */
  llmDailyLimit: number;
  speechDailyLimit: number;
  webDir: string;
  frontendPort: number;
  corsOrigins: string[];
  mongodbUri: string;
  useMemoryDb: boolean;
  /** mock | grok */
  llmProvider: string;
  llmEndpoint: LlmEndpoint | null;
  llmModel: string;
  /** Empty = the provider is not used for photos; the quotation check then works by typing amounts. */
  llmVisionModel: string;
  /** Models of the same provider used while LLM_MODEL is over its rate or daily limit. */
  llmBackupModels: string[];
  /** The longest anything waits for the LLM (ms), retries included; then the template text is used. */
  llmTimeoutMs: number;
  /** Let the AI reword the verdict and the summary. Off: she reads the texts written by code, which are always exact. */
  aiRewrites: boolean;
  speechProvider: string;
  voiceEnabled: boolean;
  embeddingProvider: string;
  vectorStore: string;
  sarvamApiKey: string;
  sarvamSttModel: string;
  sarvamTtsModel: string;
  sarvamTtsSpeaker: string;
  jwtSecret: string;
  jwtTtlHours: number;
  dataDir: string;
  outputDir: string;
}

export function loadSettings(): Settings {
  const frontendPort = Number(env("FRONTEND_PORT", "5173"));
  return {
    port: Number(env("PORT") || env("API_PORT", "8080")),
    host: env("HOST"),
    production: env("NODE_ENV") === "production",
    trustProxy: env("TRUST_PROXY", "false") === "true",
    rateLimit: env("RATE_LIMIT", "on") !== "off",
    aiLimitPerAccount: Number(env("AI_LIMIT_PER_ACCOUNT", "80")),
    aiLimitPerIp: Number(env("AI_LIMIT_PER_IP", "160")),
    llmDailyLimit: Number(env("LLM_DAILY_LIMIT", "1500")),
    speechDailyLimit: Number(env("SPEECH_DAILY_LIMIT", "300")),
    webDir: path.join(REPO_DIR, "frontend", "dist"),
    frontendPort,
    // FRONTEND_URL is the deployed website; the local addresses always work too
    corsOrigins: `${env("FRONTEND_URL")},${env("CORS_ORIGINS", `http://localhost:5173,http://localhost:${frontendPort},http://127.0.0.1:${frontendPort}`)}`
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter(Boolean),
    mongodbUri: env("MONGODB_URI", `mongodb://localhost:${env("MONGODB_PORT", "27017")}/taiyaar`),
    useMemoryDb: env("USE_MEMORY_DB", "false") === "true",
    llmProvider: env("LLM_PROVIDER", "mock"),
    llmEndpoint: detectLlmEndpoint(),
    llmModel: env("LLM_MODEL"),
    llmVisionModel: env("LLM_VISION_MODEL"),
    llmBackupModels: env("LLM_BACKUP_MODELS", detectLlmEndpoint()?.vendor === "groq" ? "openai/gpt-oss-20b,qwen/qwen3.8-27b" : "").split(",").map((m) => m.trim()).filter(Boolean),
    aiRewrites: env("AI_REWRITES", "false") === "true",
    llmTimeoutMs: Number(env("LLM_TIMEOUT_MS", "8000")),
    speechProvider: env("SPEECH_PROVIDER", "mock"),
    voiceEnabled: env("VOICE_ENABLED", "true") === "true",
    embeddingProvider: env("EMBEDDING_PROVIDER", "auto"),
    vectorStore: env("VECTOR_STORE", "local"),
    sarvamApiKey: env("SARVAM_API_KEY"),
    sarvamSttModel: env("SARVAM_STT_MODEL", "saaras:v4"),
    sarvamTtsModel: env("SARVAM_TTS_MODEL", "bulbul:v3"),
    sarvamTtsSpeaker: env("SARVAM_TTS_SPEAKER", "priya"),
    jwtSecret: env("JWT_SECRET") || env("SECRET_KEY") || "dev-only-not-secret",
    jwtTtlHours: Number(env("JWT_TTL_HOURS", "168")),
    dataDir: env("DATA_DIR", path.join(REPO_DIR, "data")),
    outputDir: env("OUTPUT_DIR", path.join(BACKEND_DIR, "output")),
  };
}

/** What must be fixed before a public server may start (names only, never values). */
export function productionProblems(s: Settings): string[] {
  if (!s.production) return [];
  const out: string[] = [];
  if (!s.useMemoryDb && !env("MONGODB_URI")) out.push("MONGODB_URI is not set");
  // the fallback secret is in the source code: with it anyone could forge a login
  if (s.jwtSecret === "dev-only-not-secret" || s.jwtSecret.length < 32) out.push("JWT_SECRET is missing or shorter than 32 characters");
  return out;
}

let cached: Settings | null = null;
export function getSettings(): Settings {
  if (!cached) cached = loadSettings();
  return cached;
}
/** For tests: re-read the environment. */
export function resetSettings(): void {
  cached = null;
}
