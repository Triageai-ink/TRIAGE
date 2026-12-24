/**
 * End-to-end tests in a real browser, against a production build: npm run test:e2e
 *
 * Nothing real is contacted: tests/e2e/mock-upstream.cjs stands in for the
 * upstream model list, and keys are kept in the server's memory.
 */
import { defineConfig } from "@playwright/test";

const PORT = 3123;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 20_000,
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `npx next build && NODE_OPTIONS="--require ./tests/e2e/mock-upstream.cjs" npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/v1/health`,
    timeout: 180_000,
    env: {
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      KV_REST_API_URL: "",
      KV_REST_API_TOKEN: "",
      UPSTASH_REDIS_REST_URL: "",
      UPSTASH_REDIS_REST_TOKEN: "",
      OPENROUTER_API_KEY: "",
      AUTH_SESSION_SECRET: "e2e-only",
      NEXT_PUBLIC_ENABLE_LEADERBOARD: "false",
      NEXT_PUBLIC_ENABLE_PHASE2_TOKEN: "false",
      // Any valid address: it makes paid keys available, and no test pays.
      NEXT_PUBLIC_TREASURY_WALLET: "0x52908400098527886E0F7030069857D2E4169EE7",
    },
  },
});
