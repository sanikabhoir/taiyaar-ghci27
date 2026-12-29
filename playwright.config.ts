import os from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const apiPort = process.env.API_PORT || "8080";
const webPort = process.env.FRONTEND_PORT || "5173";
const memDb = path.join(os.tmpdir(), `taiyaar-e2e-${Date.now()}`);

// End-to-end tests always run in mock mode with an embedded database: no API keys, no internet, never Atlas.
const mockEnv = {
  LLM_PROVIDER: "mock",
  SPEECH_PROVIDER: "mock",
  VOICE_ENABLED: "true",
  // never the real AI or the Atlas database from .env
  XAI_API_KEY: "",
  GROK_API_KEY: "",
  GROQ_API_KEY: "",
  EMBEDDING_PROVIDER: "hash",
  USE_MEMORY_DB: "true",
  RATE_LIMIT: "off",
  MEMORY_DB_PATH: memDb,
  API_PORT: apiPort,
  FRONTEND_PORT: webPort,
  VITE_API_URL: "", // through the Vite proxy, whatever the ports
};

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${webPort}`,
    ...devices["Pixel 7"],
    locale: "hi-IN",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "npm run seed -w backend && npm run start -w backend",
      url: `http://localhost:${apiPort}/health`,
      env: mockEnv,
      timeout: 180_000,
      reuseExistingServer: false,
    },
    {
      command: "npm run dev -w frontend",
      url: `http://localhost:${webPort}`,
      env: mockEnv,
      timeout: 120_000,
      reuseExistingServer: false,
    },
  ],
});
