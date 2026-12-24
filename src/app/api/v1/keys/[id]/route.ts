/**
 * /api/v1/keys/{id}: one of your API keys.
 *
 *   GET    → the key (ApiKeyRecord, never the key itself or its hash)
 *   PATCH  { routingMode?, selectedModels?, job?, customPrompt?, filters? }
 *          → changes which models the key uses and returns the updated key.
 *            The key itself stays the same, so apps need no change.
 *   DELETE → revokes it and returns the updated key. The gateway refuses it
 *            from then on. Revoking twice is harmless.
 *
 * Works on the signed-in wallet's keys and on the free keys made in this
 * browser without one. Anyone else's answer 404, and a request with neither a
 * wallet nor this browser's cookie answers 401 wallet_required.
 */
import { NextResponse } from "next/server";
import type { ApiKeyRecord } from "@/lib/integrations";
import { z } from "zod";
import { apiError, parseJsonBody, storageError } from "@/lib/api";
import { stackShape } from "@/lib/smart-router";
import { keyOwners, walletRequired } from "@/server/auth";
import { db } from "@/server/db";
import { resolveStack } from "@/server/key-stack";
import { getCatalogue, isFreeModel } from "@/server/models";

type Ctx = { params: Promise<{ id: string }> };

async function respond(req: Request, { params }: Ctx, run: (owner: string, id: string) => Promise<ApiKeyRecord | null>) {
  const owners = keyOwners(req);
  if (!owners.length) return walletRequired();
  try {
    const { id } = await params;
    for (const owner of owners) {
      const key = await run(owner, id);
      if (key) return NextResponse.json(key, { headers: { "Cache-Control": "no-store" } });
    }
    return apiError(404, "not_found", "No key with that id.");
  } catch (err) {
    return storageError(err);
  }
}

export const GET = (req: Request, ctx: Ctx) => respond(req, ctx, (owner, id) => db.apiKeys.get(owner, id));

const patchSchema = z.strictObject(stackShape).refine((b) => Object.values(b).some((v) => v !== undefined), "Send at least one field to change.");

export async function PATCH(req: Request, { params }: Ctx) {
  const owners = keyOwners(req);
  if (!owners.length) return walletRequired();
  const parsed = await parseJsonBody(req, patchSchema);
  if ("response" in parsed) return parsed.response;

  const notFound = () => apiError(404, "not_found", "No key with that id.");
  try {
    const { id } = await params;
    let owner = "";
    let current: ApiKeyRecord | null = null;
    for (owner of owners) if ((current = await db.apiKeys.get(owner, id))) break;
    if (!current) return notFound();
    if (current.revoked) return apiError(409, "key_revoked", "This key was revoked, so it can't be changed.");
    const resolved = await resolveStack(parsed.data, current);
    if ("response" in resolved) return resolved.response;
    // A free key's stack may only name free models; the gateway wouldn't run the others.
    const { routingMode, selectedModels } = resolved.stack;
    if (current.spendCapUsd === 0 && routingMode === "preselected") {
      const catalogue = await getCatalogue();
      const paid = selectedModels.filter((m) => !isFreeModel(catalogue, m));
      if (paid.length) return apiError(402, "free_key_only", `This is a free key, so it only takes free models. These cost money: ${paid.join(", ")}. Create a paid key to use them.`);
    }
    const key = await db.apiKeys.updateStack(owner, id, resolved.stack);
    return key ? NextResponse.json(key, { headers: { "Cache-Control": "no-store" } }) : notFound();
  } catch (err) {
    return storageError(err);
  }
}

export const DELETE = (req: Request, ctx: Ctx) => respond(req, ctx, (owner, id) => db.apiKeys.revoke(owner, id));
