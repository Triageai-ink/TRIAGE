import type { NextConfig } from "next";
import { LEADERBOARD_ENABLED, PHASE2_TOKEN_ENABLED } from "./src/lib/features";

/** Pages switched off in src/lib/features.ts. Their code stays in the repo. */
const hiddenPages = [
  ...(LEADERBOARD_ENABLED ? [] : ["/leaderboard"]),
  ...(PHASE2_TOKEN_ENABLED ? [] : ["/token"]),
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Temporary redirects, so browsers don't remember them after launch.
  redirects: async () => hiddenPages.map((source) => ({ source, destination: "/", permanent: false })),
};

export default nextConfig;
