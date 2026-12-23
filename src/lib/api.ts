/**
 * Small helpers shared by the /api/v1 route handlers.
 *
 * Every error has the same shape, so apps and agents only need one check:
 *   { "error": { "code": "invalid_request", "message": "...", "issues": [...] } }
 */
import { NextResponse } from "next/server";
import { z } from "zod";
import { getAddress, isAddress } from "viem";

export interface ApiIssue {
  /** Which field the problem is in, e.g. "prompt". Empty for the whole body. */
  field: string;
  message: string;
}

export interface ApiError {
  error: { code: string; message: string; issues?: ApiIssue[] };
}

export function apiError(status: number, code: string, message: string, issues?: ApiIssue[]) {
  const body: ApiError = { error: { code, message, ...(issues ? { issues } : {}) } };
  return NextResponse.json(body, { status });
}

/** For routes whose storage can fail. Logs the reason and keeps it out of the answer. */
export function storageError(err: unknown) {
  console.error(err instanceof Error ? err.message : "Storage failed");
  return apiError(503, "storage_unavailable", "Saved data can't be reached right now. Try again in a minute.");
}

/** Header that says whose API keys a request is about. */
export const OWNER_HEADER = "X-Triage-Owner";
const OWNER_RE = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Stand-in for sign-in: the caller names itself with an owner id (8–64
 * letters, digits, - or _), and only sees and changes its own keys. The site
 * uses a long random id kept in the browser. Anyone who has it can list and
 * revoke those keys, but never read them. Replace it with real accounts
 * (the signed-in user's id) when there are some.
 */
export function readOwner(req: Request): { ownerId: string } | { response: NextResponse<ApiError> } {
  const ownerId = req.headers.get(OWNER_HEADER)?.trim();
  if (!ownerId || !OWNER_RE.test(ownerId)) {
    return {
      response: apiError(
        401,
        "missing_owner",
        `Send an ${OWNER_HEADER} header with your owner id: 8 to 64 letters, digits, dashes or underscores.`,
      ),
    };
  }
  return { ownerId };
}

/**
 * Reads a JSON request body and checks it against a schema.
 * Returns the parsed data, or a ready-to-send 400 response.
 */
export async function parseJsonBody<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<{ data: z.output<S> } | { response: NextResponse<ApiError> }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { response: apiError(400, "invalid_json", "The request body must be valid JSON.") };
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    return { response: apiError(400, "invalid_request", "Some fields are missing or invalid.", issues) };
  }
  return { data: result.data };
}

/** A 0x wallet address in any letter case, returned in checksummed form. */
export const walletAddress = z
  .string({ error: "Send the wallet address as text." })
  .trim()
  .refine((v) => isAddress(v, { strict: false }), "Use a 0x wallet address with 40 hex characters.")
  .transform((v) => getAddress(v));
