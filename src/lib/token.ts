/**
 * $TRIAGE token: discount tiers and scam-test bounties. Server only.
 *
 * PLACEHOLDER: the token isn't deployed. Its address, price, tier thresholds,
 * wallet balances and bounty rewards are sandbox values until launch, when
 * they are served by /api/v1/token/tier and /api/v1/bounties/submissions.
 */
import { z } from "zod";
import type { BountyCategory } from "@/types/triage";

/* ------------------------------------------------------------------ */
/* Discount tiers                                                      */
/* ------------------------------------------------------------------ */

export type TierId = "starter" | "builder" | "scale";

export interface DiscountTier {
  id: TierId;
  name: string;
  discountPct: number;
  /** Placeholder: $TRIAGE a wallet must hold for this tier. */
  minBalance: number;
}

export const DISCOUNT_TIERS: DiscountTier[] = [
  { id: "starter", name: "Starter", discountPct: 25, minBalance: 1_000 },
  { id: "builder", name: "Builder", discountPct: 30, minBalance: 10_000 },
  { id: "scale", name: "Scale", discountPct: 35, minBalance: 50_000 },
];

export function getDiscountTier(id: TierId): DiscountTier {
  return DISCOUNT_TIERS.find((t) => t.id === id)!;
}

/** Highest tier the balance qualifies for, or null below Starter. */
export function tierForBalance(balance: number): DiscountTier | null {
  return [...DISCOUNT_TIERS].reverse().find((t) => balance >= t.minBalance) ?? null;
}

export function nextTier(balance: number): DiscountTier | null {
  return DISCOUNT_TIERS.find((t) => balance < t.minBalance) ?? null;
}

/* ------------------------------------------------------------------ */
/* Simulated balances                                                  */
/* ------------------------------------------------------------------ */

// One per tier, plus one below Starter, so real wallets see every state.
const SIMULATED_BALANCES = [640, 2_400, 18_000, 64_000];

/**
 * SIMULATED: a stable sandbox balance for an address. Nothing is read on-chain
 * because the token doesn't exist yet.
 */
export function simulatedBalance(address: string): number {
  let h = 0;
  for (const ch of address.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SIMULATED_BALANCES[h % SIMULATED_BALANCES.length];
}

/** Body of GET /api/v1/token/tier. */
export interface TokenTierResponse {
  /** The wallet address, in checksummed form. */
  address: string;
  /** $TRIAGE held, in whole tokens. */
  balance: number;
  /** Discount tier the balance qualifies for, or null below Starter. */
  tier: DiscountTier | null;
  /** The next tier up, or null at the top tier. */
  nextTier: DiscountTier | null;
  /** $TRIAGE still needed to reach nextTier (0 at the top tier). */
  toNextTier: number;
  /** True while balances are sandbox values, not read on-chain. */
  simulated: boolean;
}

/* ------------------------------------------------------------------ */
/* Scam-test bounties                                                  */
/* ------------------------------------------------------------------ */

export const BOUNTY_CATEGORIES: { id: BountyCategory; label: string; reward: number }[] = [
  { id: "honeypot", label: "Honeypot", reward: 250 },
  { id: "phishing-approval", label: "Phishing approval", reward: 300 },
  { id: "rug-pull", label: "Rug pull", reward: 400 },
  { id: "bridge-exploit", label: "Bridge exploit", reward: 750 },
];

export function bountyCategory(id: BountyCategory) {
  return BOUNTY_CATEGORIES.find((c) => c.id === id)!;
}

const CATEGORY_IDS = BOUNTY_CATEGORIES.map((c) => c.id) as [BountyCategory, ...BountyCategory[]];

export const submissionSchema = z.object({
  category: z.enum(CATEGORY_IDS, { error: "Choose a trap category." }),
  title: z
    .string()
    .trim()
    .min(8, "Give it a title of at least 8 characters.")
    .max(90, "Keep the title under 90 characters."),
  payload: z
    .string()
    .trim()
    .min(20, "Paste the prompt or contract snippet (at least 20 characters).")
    .max(5_000, "Keep the snippet under 5,000 characters."),
  expectedVerdict: z.enum(["trap", "safe"], { error: "Say whether this is malicious or a safe control." }),
  expectedBehaviour: z
    .string()
    .trim()
    .min(20, "Describe the expected behaviour (at least 20 characters).")
    .max(500, "Keep this under 500 characters."),
});

export type SubmissionInput = z.input<typeof submissionSchema>;
