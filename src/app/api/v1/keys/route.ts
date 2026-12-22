/**
 * /api/v1/keys: your developer API keys.
 *
 *   GET  → { keys, activeCount, maxActiveKeys }       list your keys
 *   POST { label, monthlySpendCapUsd } → 201 { key, secret }   create one
 *
 * Every request needs the X-Triage-Owner header (sandbox stand-in for
 * sign-in; see readOwner in src/lib/api.ts). The full secret is returned
 * once, at creation. Only its SHA-256 hash is stored.
 *
 * SANDBOX: keys live in server memory (src/server/db) and are test keys
 * (trg_sk_test_…). They don't unlock anything yet.
 */
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  KEY_PREFIX,
  MAX_ACTIVE_KEYS,
  createKeySchema,
  generateSecret,
  type ApiKeyRecord,
  type CreateKeyResponse,
  type ListKeysResponse,
} from "@/lib/integrations";
import { apiError, parseJsonBody, readOwner } from "@/lib/api";
import { db } from "@/server/db";

const NO_STORE = { "Cache-Control": "no-store" };

/** Same rules as the Integrations form; the cap may be sent as 250 or "250". */
const createSchema = z.object({
  label: createKeySchema.shape.label,
  monthlySpendCapUsd: z.preprocess(
    (v) => (typeof v === "number" ? String(v) : v),
    createKeySchema.shape.monthlySpendCapUsd,
  ),
});

export async function GET(req: Request) {
  const owner = readOwner(req);
  if ("response" in owner) return owner.response;

  const keys = await db.apiKeys.list(owner.ownerId);
  const body: ListKeysResponse = {
    keys,
    activeCount: keys.filter((k) => !k.revokedAt).length,
    maxActiveKeys: MAX_ACTIVE_KEYS,
  };
  return NextResponse.json(body, { headers: NO_STORE });
}

export async function POST(req: Request) {
  const owner = readOwner(req);
  if ("response" in owner) return owner.response;
  const parsed = await parseJsonBody(req, createSchema);
  if ("response" in parsed) return parsed.response;
  const { label, monthlySpendCapUsd } = parsed.data;

  const active = (await db.apiKeys.list(owner.ownerId)).filter((k) => !k.revokedAt);
  if (active.length >= MAX_ACTIVE_KEYS) {
    return apiError(409, "key_limit_reached", `You can have up to ${MAX_ACTIVE_KEYS} active keys. Revoke one to create another.`);
  }
  if (active.some((k) => k.label.toLowerCase() === label.toLowerCase())) {
    return apiError(409, "duplicate_label", "You already have an active key with this label.", [
      { field: "label", message: "You already have an active key with this label." },
    ]);
  }

  const secret = generateSecret();
  const record: ApiKeyRecord = {
    id: `key_${crypto.randomUUID()}`,
    label,
    prefix: secret.slice(0, KEY_PREFIX.length + 4),
    last4: secret.slice(-4),
    monthlySpendCapUsd,
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
    revokedAt: null,
  };
  const key = await db.apiKeys.create(owner.ownerId, {
    record,
    secretHash: createHash("sha256").update(secret).digest("hex"),
  });

  const body: CreateKeyResponse = { key, secret };
  return NextResponse.json(body, { status: 201, headers: NO_STORE });
}
