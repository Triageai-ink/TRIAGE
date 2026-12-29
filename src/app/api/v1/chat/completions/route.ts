/**
 * POST /api/v1/chat/completions: the OpenAI-compatible gateway.
 *
 * Auth: "Authorization: Bearer trg_sk_…", a key from /api/v1/keys.
 * Model: "triage/auto", "auto" or none uses the stack saved with the key: only
 * its chosen models ("preselected"), or the best ones for its job and filters
 * ("auto"). Any OpenRouter id, e.g. "openai/gpt-4o-mini", runs exactly that model.
 * Free models are the exception: a ":free" id, and anything on a free key, moves
 * on to other free models if the first one fails. Every answer says which model
 * was asked for, which one answered and why, in X-Triage-* headers and `triage`.
 *
 * Error messages never name the upstream provider.
 *
 * Optional headers:
 *   X-Triage-Policy    lowest-cost | balanced | max-security. Only for keys saved
 *                      without a job, filters or chosen models
 *   X-Triage-Fallback  "false" is strict mode: only the first choice is tried, and
 *                      its error is returned. Same as "fallback": false in the body
 *   X-OpenRouter-Key   run on the user's own OpenRouter key. It is never stored
 *                      or logged, no usage log is written, and the request
 *                      costs the Triage key nothing.
 *
 * Prompts and answers are never stored or logged in any mode. Every string in
 * the request passes the secret shield before anything is sent on.
 */
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { API_KEY_RE, ROUTER_MODEL, type ApiKeyRecord, type PolicyHeaderValue } from "@/lib/integrations";
import { countInMemory, countShared, type Count } from "@/server/counters";
import { DailyCapError } from "@/server/daily-cap";
import { db } from "@/server/db";
import { isAutoModel, planRoute, runGateway, type GatewayResult, type GatewayRoute } from "@/server/gateway";
import { CORS_HEADERS, openAiError } from "@/server/openai-errors";
import { ProviderError, type CompletionAnswer } from "@/server/providers";
import { findSecret, SECRET_MESSAGES } from "@/server/secret-shield";

/** Seconds. Room for every attempt to time out, plus storage. */
export const maxDuration = 150;

/** Requests per minute for one key. The proxy also limits each IP address. */
export const KEY_LIMIT = 60;
const MINUTE_MS = 60_000;
/** Text the server's key will pay to send, in characters (about 50,000 tokens). */
export const HOSTED_INPUT_MAX = 200_000;

const POLICIES: Record<PolicyHeaderValue, string> = {
  "lowest-cost": "lowest-cost",
  balanced: "balanced-default",
  "max-security": "max-security",
};

/* ------------------------------------------------------------------ */
/* Request                                                             */
/* ------------------------------------------------------------------ */

const contentPart = z.looseObject({ type: z.string(), text: z.string().optional() });
const message = z.looseObject({
  role: z.enum(["system", "developer", "user", "assistant", "tool"]),
  content: z.union([z.string(), z.array(contentPart)]).nullish(),
});
const maxTokens = z.number().int().positive().nullish();

/** Unknown fields are dropped; the ones here are sent on to the model. */
const requestSchema = z.object({
  model: z
    .string()
    .trim()
    .max(120, "That isn't a valid model id.")
    .regex(/^(auto|~?[\w.-]+\/[\w.-]+(:[\w.-]+)?)?$/, `Use "${ROUTER_MODEL}" or a full id from GET /api/v1/models, e.g. "openai/gpt-4o-mini".`)
    .nullish(),
  messages: z.array(message).min(1, "Send at least one message."),
  /** Triage's own: false turns fallback off. Not sent on. */
  fallback: z.boolean().nullish(),
  max_tokens: maxTokens,
  max_completion_tokens: maxTokens,
  stream: z.boolean().nullish(),
  stream_options: z.looseObject({ include_usage: z.boolean().optional() }).nullish(),
  n: z.literal(1, "Only one answer per request is supported.").nullish(),
  temperature: z.number().min(0).max(2).nullish(),
  top_p: z.number().min(0).max(1).nullish(),
  frequency_penalty: z.number().min(-2).max(2).nullish(),
  presence_penalty: z.number().min(-2).max(2).nullish(),
  seed: z.number().int().nullish(),
  stop: z.union([z.string(), z.array(z.string()).max(4)]).nullish(),
  // Only the caller's own functions: OpenRouter's built-in tools cost extra.
  tools: z.array(z.looseObject({ type: z.literal("function") })).nullish(),
  tool_choice: z.union([z.string(), z.looseObject({})]).nullish(),
  parallel_tool_calls: z.boolean().nullish(),
  response_format: z.looseObject({ type: z.string() }).nullish(),
  reasoning_effort: z.string().nullish(),
  // For models that answer with pictures or sound. Asked for automatically if left out.
  modalities: z.array(z.enum(["text", "image", "audio"])).nullish(),
  audio: z.looseObject({}).nullish(),
  image_config: z.looseObject({}).nullish(),
});
type Message = z.output<typeof message>;

/** Text parts joined, so a phrase split over several parts is still seen whole. */
function messageText({ content }: Message): string {
  if (typeof content === "string") return content;
  return (content ?? []).map((p) => p.text ?? "").join(" ");
}

/** Random image data can look like a key, so inline images aren't scanned. */
const INLINE_IMAGE = /^data:image\/[\w.+-]+;base64,[A-Za-z0-9+/=\s]+$/;

function allStrings(value: unknown): string[] {
  if (typeof value === "string") return INLINE_IMAGE.test(value) ? [] : [value];
  if (value && typeof value === "object") return Object.values(value).flatMap(allStrings);
  return [];
}

/* ------------------------------------------------------------------ */
/* Response                                                            */
/* ------------------------------------------------------------------ */

/** How the request was routed, in the answer's body. */
interface Routing {
  requested_model: string;
  routed_model: string;
  /** True only if the model asked for by name failed and another one answered. */
  fallback: boolean;
  reason: string | null;
}

function routingOf(requested: string, result: GatewayResult): Routing {
  // With "auto" no model was asked for, so none was replaced.
  const reason = isAutoModel(requested) ? null : result.fallbackReason;
  return { requested_model: requested, routed_model: result.routedModel, fallback: reason !== null, reason };
}

function completion(result: GatewayResult, triage: Routing) {
  const { answer, promptTokens, completionTokens } = result;
  return {
    id: `chatcmpl-${crypto.randomUUID().replace(/-/g, "")}`,
    object: "chat.completion" as const,
    created: Math.floor(Date.now() / 1000),
    model: result.routedModel,
    choices: answer.choices.slice(0, 1).map((c) => ({
      index: 0,
      message: { ...c.message, role: "assistant", content: c.message.content ?? null },
      logprobs: null,
      finish_reason: c.finish_reason ?? "stop",
    })),
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
    triage,
  };
}

/**
 * The finished answer in OpenAI's streaming format, for apps such as Cursor
 * that always ask to stream. It arrives in one piece, not word by word.
 */
function eventStream(body: ReturnType<typeof completion>, includeUsage: boolean): string {
  const { choices, usage, ...rest } = body;
  const [{ message: full, finish_reason }] = choices;
  const toolCalls = (full as CompletionAnswer["choices"][0]["message"]).tool_calls;
  const delta = { ...full, ...(toolCalls ? { tool_calls: toolCalls.map((t, index) => ({ ...t, index })) } : {}) };
  const base = { ...rest, object: "chat.completion.chunk" };
  const chunks: object[] = [
    { ...base, choices: [{ index: 0, delta, finish_reason: null }] },
    { ...base, choices: [{ index: 0, delta: {}, finish_reason }] },
  ];
  if (includeUsage) chunks.push({ ...base, choices: [], usage });
  return [...chunks.map((c) => JSON.stringify(c)), "[DONE]"].map((d) => `data: ${d}\n\n`).join("");
}

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

const storageDown = () => openAiError(503, "storage_unavailable", "API keys can't be checked right now. Try again in a minute.");

function failure(err: unknown, own: boolean, { auto, stack, cascade, strict }: GatewayRoute) {
  if (err instanceof DailyCapError) {
    const res =
      err.kind === "reached"
        ? openAiError(429, "daily_cap_reached", "Today's shared credit is used up. Use your own upstream model provider key to keep going (see the docs), or come back after midnight UTC.")
        : openAiError(503, "live_unavailable", "The gateway is unavailable for now. Try again in a minute, or use your own upstream model provider key (see the docs).");
    res.headers.set("Retry-After", String(err.retryAfterSeconds));
    return res;
  }
  if (!(err instanceof ProviderError)) throw err;

  switch (err.kind) {
    case "bad_key":
      return own
        ? openAiError(401, "byok_rejected", "The upstream model provider didn't accept your own key.")
        : openAiError(502, "provider_bad_key", "The AI provider rejected the server's key. The gateway is unavailable for now.");
    case "no_credit":
      return own
        ? openAiError(402, "byok_no_credit", "Your upstream model provider account is out of credit.")
        : openAiError(502, "provider_no_credit", stack ? "The server is out of credit for the models saved with this key. Add a free model to it on the Router page, or use your own upstream model provider key (see the docs)." : `The server is out of credit for this model. Try "${ROUTER_MODEL}", or use your own upstream model provider key (see the docs).`);
    case "rate_limited":
      return openAiError(429, "provider_rate_limited", cascade && !strict ? "Every free model is busy right now. Try again in a minute." : "The model is busy or its rate limit was reached. Try again in a minute.");
    case "timeout":
      return openAiError(504, "provider_timeout", "The model took too long to answer. Try again, or use a shorter prompt.");
    case "no_answer":
      return openAiError(502, "provider_no_answer", "The model returned an empty answer. Try again.");
    case "unavailable":
      if (err.status === 404 && !auto && !stack) {
        return openAiError(404, "model_not_found", "Triage can't run that model. Use an id from GET /api/v1/models.", "model");
      }
      if (err.status === 400 || err.status === 413 || err.status === 422) {
        return openAiError(400, "provider_rejected_request", "The model refused this request. Check the model id, and that the model supports your settings and the length of your messages.");
      }
      return openAiError(502, "provider_unavailable", "The model couldn't be reached. Try again in a minute.");
  }
}

/* ------------------------------------------------------------------ */
/* Steps                                                               */
/* ------------------------------------------------------------------ */

async function authenticate(req: Request): Promise<{ key: ApiKeyRecord } | { response: NextResponse }> {
  const invalid = (message: string) => ({ response: openAiError(401, "invalid_api_key", message) });
  const token = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
  if (!token) return invalid("Send your Triage API key in the header: Authorization: Bearer trg_sk_...");
  if (!API_KEY_RE.test(token)) return invalid("That isn't a valid Triage API key. Create one on the Router page.");

  let key: ApiKeyRecord | null;
  try {
    key = await db.apiKeys.findByHash(createHash("sha256").update(token).digest("hex"));
  } catch (err) {
    console.error(err instanceof Error ? err.message : "API key lookup failed");
    return { response: storageDown() };
  }
  if (!key) return invalid("That isn't a valid Triage API key. Create one on the Router page.");
  if (key.revoked) return invalid("This Triage API key was revoked. Create a new one on the Router page.");
  // A $0 cap is a free key: it never runs out, but only runs free models.
  if (key.spendCapUsd > 0 && key.spentUsd >= key.spendCapUsd) {
    return { response: openAiError(402, "spend_cap_reached", "This Triage API key has used its full allowance. Create a new key on the Router page.") };
  }
  return { key };
}

async function countForKey(keyId: string): Promise<Count> {
  const name = `rate:key:${keyId}`;
  try {
    return await countShared(name, MINUTE_MS);
  } catch {
    return countInMemory(name, MINUTE_MS);
  }
}

/** Never throws: a paid answer still reaches the user if saving its cost fails. */
async function record(writes: Promise<void>[]) {
  for (const r of await Promise.allSettled(writes)) {
    if (r.status === "rejected") console.error("Usage not saved:", r.reason instanceof Error ? r.reason.message : "unknown error");
  }
}

async function handle(req: Request, key: ApiKeyRecord): Promise<NextResponse> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return openAiError(400, "invalid_json", "The request body must be valid JSON.");
  }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const param = issue.path.join(".") || null;
    return openAiError(400, "invalid_request", param ? `${param}: ${issue.message}` : issue.message, param);
  }
  const { model: asked, messages, max_tokens, max_completion_tokens, stream, stream_options, n: _n, fallback, ...options } = parsed.data;
  const model = asked || ROUTER_MODEL;
  // Some models reject a null where they accept a missing field.
  const settings = Object.fromEntries(Object.entries(options).filter(([, v]) => v != null));

  const strings = allStrings({ model, messages, settings });
  for (const text of [...strings, ...messages.map(messageText)]) {
    const secret = findSecret(text);
    if (secret) return openAiError(400, "secret_detected", SECRET_MESSAGES[secret], "messages");
  }

  const policy = req.headers.get("x-triage-policy")?.trim() || "balanced";
  if (!Object.hasOwn(POLICIES, policy)) {
    return openAiError(400, "invalid_policy", `X-Triage-Policy must be one of: ${Object.keys(POLICIES).join(", ")}.`);
  }
  const fallbackHeader = req.headers.get("x-triage-fallback")?.trim().toLowerCase();
  if (fallbackHeader && fallbackHeader !== "true" && fallbackHeader !== "false") {
    return openAiError(400, "invalid_fallback", "X-Triage-Fallback must be true or false.");
  }
  const strict = fallbackHeader === "false" || fallback === false;
  const byokKey = req.headers.get("x-openrouter-key")?.trim() || undefined;
  if (byokKey && !/^sk-or-[\x21-\x7e]{4,512}$/.test(byokKey)) {
    return openAiError(400, "invalid_openrouter_key", "Your own upstream model provider key isn't valid. It must start with sk-or-.");
  }
  const inputChars = strings.reduce((sum, s) => sum + s.length, 0);
  if (!byokKey) {
    if (inputChars > HOSTED_INPUT_MAX) {
      return openAiError(400, "context_length_exceeded", `Keep the messages to ${HOSTED_INPUT_MAX.toLocaleString("en-US")} characters, or use your own upstream model provider key (see the docs).`, "messages");
    }
    if (!process.env.OPENROUTER_API_KEY?.trim()) {
      return openAiError(503, "live_unavailable", "Live AI isn't switched on for this server. Use your own upstream model provider key (see the docs).");
    }
  }

  const lastUser = messages.findLast((m) => m.role === "user") ?? messages[messages.length - 1];
  const needs = {
    prompt: messageText(lastUser),
    tools: !!options.tools?.length,
    images: messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === "image_url")),
    tokens: Math.ceil(inputChars / 4),
  };
  // On the user's own OpenRouter key they pay for the model themselves, so any will do.
  const freeOnly = key.spendCapUsd === 0 && !byokKey;
  const route = await planRoute(model, needs, POLICIES[policy as PolicyHeaderValue], key, freeOnly, strict);
  if (!route.targets.length) {
    return openAiError(402, "free_key_only", "This is a free key, so it only runs free models. Create a paid key on the Router page, or use your own upstream model provider key (see the docs).", "model");
  }

  const save = (status: "success" | "error", result?: GatewayResult) => {
    // On the user's own key, the cost is theirs and nothing about the request is logged.
    const costUsd = byokKey ? 0 : (result?.costUsd ?? 0);
    const writes = [db.apiKeys.addUsage(key.id, costUsd, new Date().toISOString())];
    if (!byokKey) {
      writes.push(
        db.usageLogs.add({
          apiKeyId: key.id,
          requestedModel: model,
          routedModel: result?.routedModel ?? route.targets[0].apiName,
          tier: route.tier,
          promptTokens: result?.promptTokens ?? 0,
          completionTokens: result?.completionTokens ?? 0,
          estimatedCostUsd: costUsd,
          status,
        }),
      );
    }
    return record(writes);
  };

  let result: GatewayResult;
  try {
    result = await runGateway({
      route,
      body: { ...settings, messages },
      maxTokens: max_completion_tokens ?? max_tokens ?? undefined,
      inputChars,
      byokKey,
      signal: req.signal,
    });
  } catch (err) {
    await save("error");
    return failure(err, !!byokKey, route);
  }
  await save("success", result);

  const routing = routingOf(model, result);
  const headers = {
    ...CORS_HEADERS,
    "x-triage-requested-model": routing.requested_model,
    "x-triage-model": result.routedModel,
    "x-triage-routed-model": result.routedModel,
    "x-triage-fallback": String(routing.fallback),
    ...(routing.reason ? { "x-triage-fallback-reason": routing.reason } : {}),
    "x-triage-tier": route.tier,
    "x-triage-savings-percent": String(result.savingsPct),
  };
  const body = completion(result, routing);
  if (!stream) return NextResponse.json(body, { headers });
  return new NextResponse(eventStream(body, !!stream_options?.include_usage), {
    headers: { ...headers, "Content-Type": "text/event-stream; charset=utf-8" },
  });
}

/* ------------------------------------------------------------------ */

export function OPTIONS(req: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      // Echoed, because OpenAI's SDK adds several x-stainless-* headers of its own.
      "Access-Control-Allow-Headers":
        req.headers.get("access-control-request-headers") ?? "Authorization, Content-Type, X-OpenRouter-Key, X-Triage-Policy, X-Triage-Fallback",
      "Access-Control-Max-Age": "86400",
      Vary: "Access-Control-Request-Headers",
    },
  });
}

export async function POST(req: Request) {
  const auth = await authenticate(req);
  if ("response" in auth) return auth.response;

  const used = await countForKey(auth.key.id);
  const seconds = Math.max(1, Math.ceil(used.resetMs / 1000));
  let res: NextResponse;
  if (used.count > KEY_LIMIT) {
    res = openAiError(429, "rate_limited", `Too many requests: the limit is ${KEY_LIMIT} per minute for each key. Try again in ${seconds}s.`);
    res.headers.set("Retry-After", String(seconds));
  } else {
    res = await handle(req, auth.key);
  }
  res.headers.set("x-ratelimit-limit-requests", String(KEY_LIMIT));
  res.headers.set("x-ratelimit-remaining-requests", String(Math.max(0, KEY_LIMIT - used.count)));
  res.headers.set("x-ratelimit-reset-requests", `${seconds}s`);
  return res;
}
