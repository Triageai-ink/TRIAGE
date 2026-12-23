/**
 * /api/v1/bounties/submissions: scam-test bounty submissions.
 *
 *   GET  [?submittedBy=0x…] [&status=verified] → { submissions }, newest first
 *   POST { category, title, payload, expectedVerdict, expectedBehaviour,
 *          submittedBy: "0x…", chain? } → 201 ScamTestSubmission
 *
 * New submissions start "pending", with the category's reward as the
 * estimate. They're publicly listed, so text that looks like a wallet secret is
 * refused. SANDBOX: stored in server memory (src/server/db), seeded with the
 * same sample rows as the /token page.
 *
 * Answers 404 unless NEXT_PUBLIC_ENABLE_PHASE2_TOKEN is "true".
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { isAddress } from "viem";
import type { ListSubmissionsResponse, ScamTestSubmission, SubmissionStatus } from "@/types/triage";
import { bountyCategory, submissionSchema } from "@/lib/token";
import { apiError, parseJsonBody, walletAddress, whenEnabled } from "@/lib/api";
import { PHASE2_TOKEN_ENABLED } from "@/lib/features";
import { db } from "@/server/db";
import { findSecret, PUBLIC_SECRET_MESSAGES } from "@/server/secret-shield";

const STATUSES: SubmissionStatus[] = ["pending", "under-review", "verified", "claimed", "rejected"];

/** The /token form's rules, plus the submitter's wallet (the form requires one too). */
const createSchema = submissionSchema.extend({
  submittedBy: walletAddress,
  chain: z.string().trim().min(1).max(32, "Keep the chain name under 32 characters.").optional(),
});

async function get(req: Request) {
  const q = new URL(req.url).searchParams;
  const submittedBy = q.get("submittedBy")?.trim() || undefined;
  const status = q.get("status")?.trim() || undefined;

  if (submittedBy && !isAddress(submittedBy, { strict: false })) {
    return apiError(400, "invalid_request", "submittedBy must be a 0x wallet address.", [
      { field: "submittedBy", message: "Use a 0x wallet address with 40 hex characters." },
    ]);
  }
  if (status && !STATUSES.includes(status as SubmissionStatus)) {
    return apiError(400, "invalid_request", `status must be one of: ${STATUSES.join(", ")}.`, [
      { field: "status", message: `Unknown status "${status}".` },
    ]);
  }

  const body: ListSubmissionsResponse = {
    submissions: await db.submissions.list({ submittedBy, status: status as SubmissionStatus | undefined }),
  };
  return NextResponse.json(body, {
    headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" },
  });
}

async function post(req: Request) {
  const parsed = await parseJsonBody(req, createSchema);
  if ("response" in parsed) return parsed.response;

  const { title, payload, expectedBehaviour, chain } = parsed.data;
  for (const [field, text] of Object.entries({ title, payload, expectedBehaviour, chain })) {
    const secret = text && findSecret(text);
    if (secret) {
      return apiError(400, "secret_detected", PUBLIC_SECRET_MESSAGES[secret], [{ field, message: "Looks like a wallet secret." }]);
    }
  }

  const submission: ScamTestSubmission = await db.submissions.create({
    ...parsed.data,
    submittedAt: new Date().toISOString(),
    status: "pending",
    rewardTriage: bountyCategory(parsed.data.category).reward,
  });
  return NextResponse.json(submission, { status: 201, headers: { "Cache-Control": "no-store" } });
}

export const GET = whenEnabled(PHASE2_TOKEN_ENABLED, get);
export const POST = whenEnabled(PHASE2_TOKEN_ENABLED, post);
