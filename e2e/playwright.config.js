import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  retries: 1,
  use: {
    baseURL: "http://localhost:5173",
    headless: true,
  },
  webServer: [
    {
      command: "npm start",
      cwd: "../server",
      port: 4000,
      reuseExistingServer: !process.env.CI,
      env: {
        PORT: "4000",
        CLIENT_ORIGIN: "http://localhost:5173",
      },
    },
    {
      command: "npm run dev -- --port 5173",
      cwd: "../client",
      port: 5173,
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_SERVER_URL: "http://localhost:4000",
      },
    },
  ],
});
