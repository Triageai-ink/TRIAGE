/**
 * POST /api/v1/auth/verify   { "message": "...", "signature": "0x..." }
 *
 * `message` is the EIP-4361 text from signInMessage (src/lib/auth.ts), signed
 * with personal_sign. If the signature is the wallet's, sets the session
 * cookie and returns { authenticated: true, address }.
 *
 * Works for ordinary wallets (EOAs). Smart-contract wallets sign differently
 * (ERC-1271) and would need an RPC call to check, so they are refused.
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import type { Hex } from "viem";
import { apiError, parseJsonBody } from "@/lib/api";
import type { SessionResponse } from "@/lib/auth";
import { createSession, setSessionCookie, verifySignIn } from "@/server/auth";

const verifySchema = z.object({
  message: z.string({ error: "Send the signed message as text." }).max(2000, "That message is too long."),
  signature: z
    .string({ error: "Send the signature as text." })
    .regex(/^0x[0-9a-fA-F]+$/, "That isn't a valid signature.")
    .max(4096, "That isn't a valid signature.")
    .transform((s) => s as Hex),
});

export async function POST(req: Request) {
  const parsed = await parseJsonBody(req, verifySchema);
  if ("response" in parsed) return parsed.response;

  const host = req.headers.get("host") ?? new URL(req.url).host;
  const result = await verifySignIn(parsed.data.message, parsed.data.signature, host);
  if ("problem" in result) {
    if (result.problem === "invalid" && parsed.data.signature.length !== 132) {
      return apiError(400, "unsupported_wallet", "This looks like a smart-contract wallet, which can't sign in yet. Use a standard wallet account.");
    }
    return result.problem === "expired"
      ? apiError(401, "nonce_expired", "This sign-in request expired or was already used. Try again.")
      : apiError(401, "invalid_signature", "The signature doesn't match this wallet and site. Try again.");
  }

  const body: SessionResponse = { authenticated: true, address: result.address };
  const res = NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  setSessionCookie(res, createSession(result.address));
  return res;
}
