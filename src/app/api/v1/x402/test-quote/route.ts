/**
 * GET /api/v1/x402/test-quote?asset=usdc (or triage, once Phase 2 is on)
 *
 * Answers like a paid x402 endpoint that hasn't been paid yet: HTTP 402
 * Payment Required, a PAYMENT-REQUIRED header (base64 JSON, x402 v2) and a
 * JSON body with the quote for the asset asked for (USDC if none).
 *
 * SANDBOX: nothing is signed or settled. The pay-to address and the $TRIAGE
 * token address are stand-ins until launch (see src/lib/x402.ts).
 */
import { NextResponse } from "next/server";
import type { X402TestQuoteResponse } from "@/types/triage";
import { PAY_ASSETS, buildQuote, encodeHeader, newSession, paymentRequired, type PayAsset } from "@/lib/x402";
import { apiError } from "@/lib/api";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  // Lets browser apps on other sites read the x402 header.
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED",
};

export function GET(req: Request) {
  const asked = new URL(req.url).searchParams.get("asset")?.toLowerCase() ?? "usdc";
  if (!PAY_ASSETS.includes(asked as PayAsset)) {
    return apiError(400, "invalid_request", `asset must be one of: ${PAY_ASSETS.join(", ")}.`, [
      { field: "asset", message: `Unknown asset "${asked}".` },
    ]);
  }

  const session = newSession();
  const offer = paymentRequired(session);
  const body: X402TestQuoteResponse = {
    quote: buildQuote(asked as PayAsset, session),
    paymentRequired: offer,
    sandbox: true,
  };

  return NextResponse.json(body, {
    status: 402,
    headers: {
      ...CORS,
      "PAYMENT-REQUIRED": encodeHeader(offer),
      "Cache-Control": "no-store",
    },
  });
}
