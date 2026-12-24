import type { NextConfig } from "next";
import { LEADERBOARD_ENABLED } from "./src/lib/features";

/** Sent with every page, file and API answer. */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  headers: async () => [{ source: "/:path*", headers: securityHeaders }],
  // Temporary redirects (HTTP 307), so browsers don't remember them after launch.
  redirects: async () => [
    // Old links to pages that no longer exist.
    { source: "/playground", destination: "/router", permanent: false },
    { source: "/token", destination: "/", permanent: false },
    // Switched off in src/lib/features.ts.
    ...(LEADERBOARD_ENABLED ? [] : [{ source: "/leaderboard", destination: "/", permanent: false }]),
  ],
};

export default nextConfig;
