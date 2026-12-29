import os from "node:os";
import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 30000,
    hookTimeout: 120000,
    // API tests share one in-memory MongoDB; run files sequentially for determinism.
    fileParallelism: false,
    // Automated tests always use the mock providers, whatever keys are in .env.
    env: { LLM_PROVIDER: "mock", SPEECH_PROVIDER: "mock", VOICE_ENABLED: "true", EMBEDDING_PROVIDER: "hash", NODE_ENV: "test", RATE_LIMIT: "off", AI_REWRITES: "true", OUTPUT_DIR: path.join(os.tmpdir(), "taiyaar-test-output") },
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/scripts/**", "src/server.ts"],
      reporter: ["text-summary", "text"],
      thresholds: {
        "src/engine/**": { lines: 95, statements: 95, functions: 95, branches: 85 },
      },
    },
  },
});
