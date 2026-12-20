import {artifactConfig} from './scripts/playwright-artifacts';
import { defineConfig } from "@playwright/test";

export default defineConfig(artifactConfig('atlas',{
  testDir: "./e2e",
  testMatch: "atlas.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  reporter: [["list"], ["html", { outputFolder: "output/playwright/atlas/report", open: "never" }]],
  outputDir: "output/playwright/atlas/results",
  use: {
    baseURL: "http://127.0.0.1:3104",
    channel: "chromium",
    trace: "on",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "atlas-desktop", use: { viewport: { width: 1448, height: 1086 }, deviceScaleFactor: 1 } },
    { name: "atlas-mobile", use: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } },
  ],
}));
