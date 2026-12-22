/**
 * /api/v1/keys/{id}: one of your API keys.
 *
 *   GET    → the key (ApiKeyRecord, no secret)
 *   DELETE → revokes it and returns the updated key. Revoking twice is
 *            harmless: the original revokedAt is kept.
 *
 * Needs the X-Triage-Owner header; other owners' keys answer 404.
 */
import { NextResponse } from "next/server";
import { apiError, readOwner } from "@/lib/api";
import { db } from "@/server/db";

type Ctx = { params: Promise<{ id: string }> };

const NO_STORE = { "Cache-Control": "no-store" };
const notFound = () => apiError(404, "not_found", "No key with that id.");

export async function GET(req: Request, { params }: Ctx) {
  const owner = readOwner(req);
  if ("response" in owner) return owner.response;
  const key = await db.apiKeys.get(owner.ownerId, (await params).id);
  return key ? NextResponse.json(key, { headers: NO_STORE }) : notFound();
}

export async function DELETE(req: Request, { params }: Ctx) {
  const owner = readOwner(req);
  if ("response" in owner) return owner.response;
  const key = await db.apiKeys.revoke(owner.ownerId, (await params).id, new Date().toISOString());
  return key ? NextResponse.json(key, { headers: NO_STORE }) : notFound();
}
