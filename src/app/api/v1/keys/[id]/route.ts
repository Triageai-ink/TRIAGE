/**
 * /api/v1/keys/{id}: one of your API keys.
 *
 *   GET    → the key (ApiKeyRecord, never the key itself or its hash)
 *   DELETE → revokes it and returns the updated key. The gateway refuses it
 *            from then on. Revoking twice is harmless.
 *
 * Needs a signed-in wallet (401 wallet_required otherwise); other wallets'
 * keys answer 404.
 */
import { NextResponse } from "next/server";
import type { ApiKeyRecord } from "@/lib/integrations";
import { apiError, storageError } from "@/lib/api";
import { requireWallet } from "@/server/auth";
import { db } from "@/server/db";

type Ctx = { params: Promise<{ id: string }> };

async function respond(req: Request, { params }: Ctx, run: (wallet: string, id: string) => Promise<ApiKeyRecord | null>) {
  const owner = requireWallet(req);
  if ("response" in owner) return owner.response;
  try {
    const key = await run(owner.wallet, (await params).id);
    if (!key) return apiError(404, "not_found", "No key with that id.");
    return NextResponse.json(key, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return storageError(err);
  }
}

export const GET = (req: Request, ctx: Ctx) => respond(req, ctx, (owner, id) => db.apiKeys.get(owner, id));
export const DELETE = (req: Request, ctx: Ctx) => respond(req, ctx, (owner, id) => db.apiKeys.revoke(owner, id));
