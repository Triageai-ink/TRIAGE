/**
 * Small helpers shared by the /api/v1 route handlers.
 *
 * Every error has the same shape, so apps and agents only need one check:
 *   { "error": { "code": "invalid_request", "message": "...", "issues": [...] } }
 */
import { NextResponse } from "next/server";
import type { z } from "zod";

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
