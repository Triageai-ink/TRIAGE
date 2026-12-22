/**
 * $TRIAGE token: discount tiers, the spend calculator and scam-test bounties.
 *
 * PLACEHOLDER: the token isn't deployed. Its address, price, tier thresholds,
 * wallet balances and bounty rewards are sandbox values until launch, when
 * they come from /api/v1/token/tier and /api/v1/bounties/submissions (Step 6).
 */
import { z } from "zod";
import type { BountyCategory } from "@/types/triage";
import { ASSETS, TRIAGE_REFERENCE_PRICE_USD } from "./x402";

/** The same placeholder token the x402 inspector quotes in. */
export const TRIAGE_TOKEN = ASSETS.triage;
export const TRIAGE_PRICE_USD = TRIAGE_REFERENCE_PRICE_USD;

/* ------------------------------------------------------------------ */
/* Launch status                                                       */
/* ------------------------------------------------------------------ */

export interface LaunchStatus {
  /** Flip to true at launch: the home page switches to "Triage is Live". */
  isLive: boolean;
  /** The deployed $TRIAGE contract on Base, shown (and copyable) once live. */
  contractAddress: `0x${string}` | null;
}

export const LAUNCH_STATUS: LaunchStatus = {
  isLive: false,
  contractAddress: null,
};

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

/** The Demo Wallet sits in Builder, so the connected state shows a tier. */
export const DEMO_BALANCE = 12_500;

// One per tier, plus one below Starter, so real wallets see every state.
const SIMULATED_BALANCES = [640, 2_400, 18_000, 64_000];

/**
 * SIMULATED: a stable sandbox balance for an address. Nothing is read on-chain
 * because the token doesn't exist yet.
 */
export function simulatedBalance(address: string, isDemo: boolean): number {
  if (isDemo) return DEMO_BALANCE;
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
  isDemo: boolean;
  /** True while balances are sandbox values, not read on-chain. */
  simulated: boolean;
}

/* ------------------------------------------------------------------ */
/* Spend calculator                                                    */
/* ------------------------------------------------------------------ */

export const MAX_MONTHLY_SPEND = 1_000_000;
export const SLIDER_MAX_SPEND = 20_000;
export const DEFAULT_MONTHLY_SPEND = 2_000;

export interface Savings {
  standard: number;
  discounted: number;
  monthly: number;
  annual: number;
}

export function savingsFor(monthlySpend: number, discountPct: number): Savings {
  const monthly = (monthlySpend * discountPct) / 100;
  return { standard: monthlySpend, discounted: monthlySpend - monthly, monthly, annual: monthly * 12 };
}

/** "2,000", "1,234.5", or null when it isn't an amount in range. */
export function parseSpend(input: string): number | null {
  const cleaned = input.replace(/[\s,$]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return n <= MAX_MONTHLY_SPEND ? n : null;
}

const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Whole dollars from $10,000 up, cents below. */
export function formatMoney(v: number): string {
  return Math.abs(v) >= 10_000 ? usd0.format(v) : usd2.format(v);
}
export function formatTokens(v: number): string {
  return num.format(v);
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
