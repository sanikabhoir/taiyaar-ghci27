/// <reference types="vitest/config" />
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, "..", ""), ...process.env };
  const apiPort = env.API_PORT || "8080";
  const webPort = Number(env.FRONTEND_PORT || "5173");
  const apiTarget = env.API_URL || `http://localhost:${apiPort}`;
  return {
    plugins: [react(), tailwindcss()],
    server: { port: webPort, strictPort: true, proxy: { "/api": apiTarget } },
    preview: { port: webPort, strictPort: true, proxy: { "/api": apiTarget } },
    test: {
      environment: "jsdom",
      env: { VITE_API_URL: "" }, // tests check paths such as /api/me
      testTimeout: 20000, // a busy computer must not fail a test
      globals: true,
      setupFiles: ["./src/test/setup.ts"],
      include: ["src/**/*.test.{ts,tsx}"],
    },
  };
});
