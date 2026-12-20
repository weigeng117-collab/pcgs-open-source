import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([".artifacts/**", "output/**", ".next/**", "coverage/**", "playwright-report/**", "test-results/**", "output/playwright/atlas/**"]),
]);
