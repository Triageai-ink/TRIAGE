import type { NextConfig } from "next";
import { LEADERBOARD_ENABLED, PHASE2_TOKEN_ENABLED } from "./src/lib/features";

/** Pages switched off in src/lib/features.ts. Their code stays in the repo. */
const hiddenPages = [
  ...(LEADERBOARD_ENABLED ? [] : ["/leaderboard"]),
  ...(PHASE2_TOKEN_ENABLED ? [] : ["/token"]),
];

/** Sent with every page, file and API answer. */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Next.js only writes switches that are set into the browser code. Writing "false"
  // too lets the build leave out what is switched off, such as the demo wallet.
  env: { NEXT_PUBLIC_ENABLE_PHASE2_TOKEN: String(PHASE2_TOKEN_ENABLED) },
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
  // Temporary redirects (HTTP 307), so browsers don't remember them after launch.
  redirects: async () => [
    // The playground's code also stays in the repo; the Router page took its place.
    { source: "/playground", destination: "/router", permanent: false },
    ...hiddenPages.map((source) => ({ source, destination: "/", permanent: false })),
  ],
};

export default nextConfig;
