/**
 * GET /api/v1/token/tier?address=0x...
 *
 * Returns a wallet's $TRIAGE balance and the fee-discount tier it earns
 * (Starter 25%, Builder 30%, Scale 35%).
 *
 * SIMULATED: the token isn't deployed, so the balance is the same stable
 * sandbox value the /token page shows, plus any bounty rewards the wallet
 * has claimed. At launch, swap simulatedBalance() for an on-chain read and
 * set `simulated` to false.
 *
 * Answers 404 unless NEXT_PUBLIC_ENABLE_PHASE2_TOKEN is "true".
 */
import { NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { nextTier, simulatedBalance, tierForBalance, type TokenTierResponse } from "@/lib/token";
import { DEMO_ADDRESS } from "@/lib/demo-wallet";
import { apiError, whenEnabled } from "@/lib/api";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { db } from "@/server/db";

async function get(req: Request) {
  const raw = new URL(req.url).searchParams.get("address")?.trim();
  if (!raw) {
    return apiError(400, "invalid_request", "Add the wallet address, e.g. ?address=0x….", [
      { field: "address", message: "The address is missing." },
    ]);
  }
  // strict: false accepts all-lowercase addresses as well as checksummed ones.
  if (!isAddress(raw, { strict: false })) {
    return apiError(400, "invalid_request", "That isn't a valid wallet address.", [
      { field: "address", message: "Use a 0x address with 40 hex characters." },
    ]);
  }

  const address = getAddress(raw);
  const isDemo = address === DEMO_ADDRESS;
  const balance = simulatedBalance(address, isDemo) + (await db.rewards.creditedTo(address));
  const next = nextTier(balance);

  const body: TokenTierResponse = {
    address,
    balance,
    tier: tierForBalance(balance),
    nextTier: next,
    toNextTier: next ? next.minBalance - balance : 0,
    isDemo,
    simulated: true,
  };
  return NextResponse.json(body, {
    headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" },
  });
}

export const GET = whenEnabled(PHASE2_TOKEN_ENABLED, get);
