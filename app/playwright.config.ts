import { defineConfig, devices } from "@playwright/test";

const port = 3100;

export default defineConfig({
  testDir: "./e2e",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? `http://localhost:${port}`,
    trace: "off",
  },
  projects: [{ name: "mobile", use: { ...devices["Pixel 7"] } }],
  // E2E_BASE_URL を渡したときは、そのサーバー（プレビュー URL など）に対して動かす
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: `npm run db:migrate:local && npm run dev -- -p ${port}`,
        port,
        timeout: 180_000,
        reuseExistingServer: true,
      },
});
