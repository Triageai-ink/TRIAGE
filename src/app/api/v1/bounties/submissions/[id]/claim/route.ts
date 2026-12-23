/**
 * POST /api/v1/bounties/submissions/{id}/claim   body: { "address": "0x…" }
 *
 * Claims a verified submission's $TRIAGE reward for a wallet: the row moves
 * to "claimed" and the reward is credited to that wallet, which
 * /api/v1/token/tier then adds to its balance. A row with a submitter can
 * only be claimed by that wallet.
 *
 * SANDBOX: nothing is sent on-chain; credits live in server memory.
 *
 * Answers 404 unless NEXT_PUBLIC_ENABLE_PHASE2_TOKEN is "true".
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import type { ClaimSubmissionResponse } from "@/types/triage";
import { apiError, parseJsonBody, walletAddress, whenEnabled } from "@/lib/api";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { db } from "@/server/db";

type Ctx = { params: Promise<{ id: string }> };

const claimSchema = z.object({ address: walletAddress });

async function post(req: Request, { params }: Ctx) {
  const { id } = await params;
  const parsed = await parseJsonBody(req, claimSchema);
  if ("response" in parsed) return parsed.response;
  const { address } = parsed.data;

  const result = await db.submissions.claim(id, address);
  if (!result.ok) {
    switch (result.reason) {
      case "not_found":
        return apiError(404, "not_found", "No submission with that id.");
      case "not_verified":
        return apiError(
          409,
          "not_claimable",
          `Only verified submissions can be claimed. This one is ${result.submission!.status}.`,
        );
      case "not_submitter":
        return apiError(403, "not_submitter", "Only the wallet that submitted this test can claim its reward.");
    }
  }

  const reward = result.submission.rewardTriage;
  await db.rewards.credit(address, reward);
  const body: ClaimSubmissionResponse = {
    submission: result.submission,
    creditedTriage: reward,
    totalCreditedTriage: await db.rewards.creditedTo(address),
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}

export const POST = whenEnabled(PHASE2_TOKEN_ENABLED, post);
