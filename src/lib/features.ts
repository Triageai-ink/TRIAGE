/**
 * Launch switches. Both are off unless set to exactly "true".
 *
 * Next.js copies NEXT_PUBLIC_ values into the build, so rebuild (or redeploy)
 * after changing one. Keep the full `process.env.NEXT_PUBLIC_…` names here:
 * they aren't filled in for the browser when read any other way.
 */

/** Leaderboard page, and every link to or mention of it. */
export const LEADERBOARD_ENABLED = process.env.NEXT_PUBLIC_ENABLE_LEADERBOARD === "true";

/** Phase 2 API routes: token tiers, scam-test bounties and x402 quotes. Server only: they have no pages yet. */
export const PHASE2_TOKEN_ENABLED = process.env.NEXT_PUBLIC_ENABLE_PHASE2_TOKEN === "true";
