import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { defineConfig, devices } from "@playwright/test";
import "./playwright.resolve.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const resolverFlag = `--import=${pathToFileURL(resolve(here, "playwright.resolve.mjs")).href}`;
if (!process.env.NODE_OPTIONS?.includes(resolverFlag)) {
  process.env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ""} ${resolverFlag}`.trim();
}

export default defineConfig({
  testDir: "../../e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "pnpm.cmd exec vite --port 5173 --strictPort",
    url: "http://localhost:5173",
    reuseExistingServer: !process.env.CI,
    env: {
      VITE_DATA_MODE: "mock",
    },
  },
});
