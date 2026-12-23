/**
 * /api/v1/keys: your Triage API keys.
 *
 *   GET  → { keys, activeCount, maxActiveKeys, persistent }     list your keys
 *   POST { name, spendCapUsd?, …stack } → 201 { key, secret }   create one
 *
 * spendCapUsd 0 makes a free key, which only runs free models. Left out, it is
 * $5.
 *
 * The stack is how the key picks models for "triage/auto": job, customPrompt,
 * filters, routingMode ("auto" | "preselected") and selectedModels (up to 10,
 * and at least 1 in "preselected" mode). PATCH /api/v1/keys/{id} changes it.
 *
 * Needs a signed-in wallet (401 wallet_required otherwise), and only ever
 * touches that wallet's keys. The full key is returned once, at creation. Only
 * its SHA-256 hash is stored, and the hash is never returned.
 */
import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  DEFAULT_SPEND_CAP,
  KEY_PREFIX,
  MAX_ACTIVE_KEYS,
  createKeySchema,
  type CreateKeyResponse,
  type ListKeysResponse,
} from "@/lib/integrations";
import { parseJsonBody, apiError, storageError } from "@/lib/api";
import { requireWallet } from "@/server/auth";
import { db, isPersistent } from "@/server/db";
import { stackShape } from "@/lib/smart-router";
import { resolveStack } from "@/server/key-stack";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Same rules as the Integrations form; the cap may be sent as 5 or "5".
 * Strict, so a misspelled cap is reported instead of becoming the default.
 */
const createSchema = z.strictObject({
  name: createKeySchema.shape.name,
  spendCapUsd: z.preprocess(
    (v) => String(v ?? DEFAULT_SPEND_CAP),
    createKeySchema.shape.spendCapUsd,
  ),
  ...stackShape,
});

export async function GET(req: Request) {
  const owner = requireWallet(req);
  if ("response" in owner) return owner.response;

  try {
    const keys = await db.apiKeys.list(owner.wallet);
    const body: ListKeysResponse = {
      keys,
      activeCount: keys.filter((k) => !k.revoked).length,
      maxActiveKeys: MAX_ACTIVE_KEYS,
      persistent: isPersistent(),
    };
    return NextResponse.json(body, { headers: NO_STORE });
  } catch (err) {
    return storageError(err);
  }
}

export async function POST(req: Request) {
  const owner = requireWallet(req);
  if ("response" in owner) return owner.response;
  const parsed = await parseJsonBody(req, createSchema);
  if ("response" in parsed) return parsed.response;
  const { name, spendCapUsd, ...changes } = parsed.data;
  const resolved = await resolveStack(changes);
  if ("response" in resolved) return resolved.response;

  try {
    const active = (await db.apiKeys.list(owner.wallet)).filter((k) => !k.revoked);
    if (active.length >= MAX_ACTIVE_KEYS) {
      return apiError(409, "key_limit_reached", `You can have up to ${MAX_ACTIVE_KEYS} active keys. Revoke one to create another.`);
    }
    if (active.some((k) => k.name.toLowerCase() === name.toLowerCase())) {
      const message = "You already have an active key with this name.";
      return apiError(409, "duplicate_name", message, [{ field: "name", message }]);
    }

    const secret = KEY_PREFIX + randomBytes(16).toString("hex");
    const key = await db.apiKeys.create(owner.wallet, {
      name,
      prefix: `${secret.slice(0, KEY_PREFIX.length + 4)}...`,
      hash: createHash("sha256").update(secret).digest("hex"),
      spendCapUsd,
      ...resolved.stack,
    });
    const body: CreateKeyResponse = { key, secret };
    return NextResponse.json(body, { status: 201, headers: NO_STORE });
  } catch (err) {
    return storageError(err);
  }
}
