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

/** The handler, or a plain 404 while the feature it belongs to is switched off (src/lib/features.ts). */
export const whenEnabled = <A extends unknown[], R extends Response | Promise<Response>>(enabled: boolean, handler: (...args: A) => R) =>
  enabled ? handler : (..._: A) => apiError(404, "not_found", "Not found.");

/** For routes whose storage can fail. Logs the reason and keeps it out of the answer. */
export function storageError(err: unknown) {
  console.error(err instanceof Error ? err.message : "Storage failed");
  return apiError(503, "storage_unavailable", "Saved data can't be reached right now. Try again in a minute.");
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
