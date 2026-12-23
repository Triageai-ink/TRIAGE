/**
 * Minimal Supabase REST client. SERVER ONLY: it reads the service-role key,
 * which bypasses row-level security, so never import it from a component.
 */

const TIMEOUT_MS = 5_000;

interface SupabaseConfig {
  url: string;
  key: string;
}

/** Null when either variable is missing: storage then falls back to memory. */
export function supabaseConfig(): SupabaseConfig | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && key ? { url, key } : null;
}

/** New sb_secret_ keys are refused as a Bearer token; legacy JWT keys need it. */
export function supabaseHeaders(key: string): Record<string, string> {
  return { apikey: key, ...(key.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${key}` }) };
}

export class StorageError extends Error {
  constructor(detail: string) {
    super(`Supabase request failed: ${detail}`);
    this.name = "StorageError";
  }
}

export interface SupabaseRequest {
  method?: "GET" | "POST" | "PATCH";
  /** PostgREST filters. An array of pairs, because a column can be filtered twice. */
  query?: [string, string][];
  body?: Record<string, unknown>;
  /** Return the affected rows. Reads always do. */
  returnRows?: boolean;
}

/** Calls /rest/v1/{table}. Throws StorageError, which never quotes the key or the response. */
export async function supabaseRequest(table: string, req: SupabaseRequest = {}): Promise<unknown[]> {
  const config = supabaseConfig();
  if (!config) throw new StorageError("not configured");
  const { method = "GET", query = [], body, returnRows = method === "GET" } = req;

  let res: Response;
  let rows: unknown = [];
  try {
    const search = new URLSearchParams(query).toString();
    res = await fetch(`${config.url}/rest/v1/${table}${search && `?${search}`}`, {
      method,
      headers: {
        ...supabaseHeaders(config.key),
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(method === "GET" ? {} : { Prefer: `return=${returnRows ? "representation" : "minimal"}` }),
      },
      body: body && JSON.stringify(body),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.ok && returnRows) rows = await res.json();
  } catch {
    // The original error is dropped on purpose: it could quote the URL or key.
    throw new StorageError(`${method} ${table}, no usable answer`);
  }
  if (!res.ok) throw new StorageError(`${method} ${table}, HTTP ${res.status}`);
  if (!Array.isArray(rows)) throw new StorageError(`${method} ${table}, unexpected answer`);
  return rows;
}
