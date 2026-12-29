/**
 * Sends one prompt to one model at an AI provider.
 *
 * Zero-log rule: never log or return the key, the prompt or the provider's
 * raw error text (some providers repeat part of the key in it). Failures come
 * back as a ProviderError that only says what kind of problem it was.
 */
import { z } from "zod";
import type { ByokProvider } from "@/types/triage";

export type FailureKind = "bad_key" | "no_credit" | "rate_limited" | "timeout" | "unavailable" | "no_answer";

export class ProviderError extends Error {
  constructor(
    readonly kind: FailureKind,
    /** The provider's HTTP status, if it answered. */
    readonly status?: number,
  ) {
    super(kind);
    this.name = "ProviderError";
  }
}

export const PROVIDER_LABELS: Record<ByokProvider, string> = {
  openrouter: "OpenRouter",
  openai: "OpenAI",
  anthropic: "Anthropic",
  google: "Google",
  xai: "xAI",
};

/** These share OpenAI's request and response format. */
const CHAT_URLS: Record<Exclude<ByokProvider, "anthropic">, string> = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  openai: "https://api.openai.com/v1/chat/completions",
  google: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
  xai: "https://api.x.ai/v1/chat/completions",
};
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

/** Caps the cost of one answer. Includes a reasoning model's hidden thinking. */
export const MAX_OUTPUT_TOKENS = 4096;

const chatAnswer = z.object({
  model: z.string().optional(),
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});
const anthropicAnswer = z.object({
  model: z.string().optional(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
});

function buildRequest(provider: ByokProvider, key: string, model: string, prompt: string): { url: string; headers: Record<string, string>; body: object } {
  const messages = [{ role: "user", content: prompt }];
  if (provider === "anthropic") {
    return {
      url: ANTHROPIC_URL,
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: { model, max_tokens: MAX_OUTPUT_TOKENS, messages },
    };
  }
  // OpenAI's newer models only accept max_completion_tokens.
  const cap = provider === "openai" || provider === "xai" ? "max_completion_tokens" : "max_tokens";
  return {
    url: CHAT_URLS[provider],
    headers: { Authorization: `Bearer ${key}` },
    body: { model, [cap]: MAX_OUTPUT_TOKENS, messages },
  };
}

function kindForStatus(status: number): FailureKind {
  if (status === 401) return "bad_key";
  if (status === 402) return "no_credit";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  return "unavailable";
}

/**
 * OpenRouter doesn't always use a 402 when credit runs out: a key that hits its
 * own limit gets a 403, and some errors arrive inside a 200.
 */
const outOfCreditBody = z.object({
  error: z.union([
    z.object({ code: z.literal(402) }),
    z.object({ message: z.string().regex(/insufficient credits|requires more credits|key limit exceeded/i) }),
  ]),
});

const errorBody = z.object({ error: z.object({ code: z.number().int().min(400).max(599) }) });

export interface ProviderCall {
  provider: ByokProvider;
  key: string;
  /** The model's name as this provider writes it. */
  model: string;
  prompt: string;
  /** Aborts when the user goes away. */
  signal: AbortSignal;
  timeoutMs: number;
}

/** POSTs to a provider and returns its JSON, or throws a ProviderError. */
async function send(
  { url, headers, body }: { url: string; headers: Record<string, string>; body: object },
  provider: ByokProvider,
  signal: AbortSignal,
  timeoutMs: number,
  read: (res: Response) => Promise<unknown> = (res) => res.json(),
): Promise<{ data: unknown; status: number }> {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), timeoutMs);

  let res: Response;
  let data: unknown;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      cache: "no-store",
      // A redirect could carry the key and prompt to another host.
      redirect: "error",
      signal: AbortSignal.any([signal, timeout.signal]),
    });
    data = await read(res).catch((err) => {
      if (timeout.signal.aborted || signal.aborted) throw err;
      return null;
    });
  } catch {
    // The original error is dropped on purpose: it could quote the key.
    throw new ProviderError(timeout.signal.aborted ? "timeout" : "unavailable");
  } finally {
    clearTimeout(timer);
  }
  if (provider === "openrouter" && res.status !== 401 && outOfCreditBody.safeParse(data).success) {
    throw new ProviderError("no_credit", res.status);
  }
  if (!res.ok) {
    // Google reports a bad key as a 400.
    const badKey = res.status === 400 && /api[ _]key (not valid|invalid)|API_KEY_INVALID|incorrect api key/i.test(JSON.stringify(data));
    throw new ProviderError(badKey ? "bad_key" : kindForStatus(res.status), res.status);
  }
  return { data, status: res.status };
}

export async function callProvider(call: ProviderCall): Promise<{ reply: string; model: string }> {
  const request = buildRequest(call.provider, call.key, call.model, call.prompt);
  const { data, status } = await send(request, call.provider, call.signal, call.timeoutMs);

  let reply: string | undefined;
  let model: string | undefined;
  if (call.provider === "anthropic") {
    const a = anthropicAnswer.safeParse(data).data;
    reply = a?.content.map((b) => (b.type === "text" ? (b.text ?? "") : "")).join("");
    model = a?.model;
  } else {
    // OpenRouter can answer 200 with an error inside; that has no choices.
    const a = chatAnswer.safeParse(data).data;
    reply = a?.choices[0].message.content;
    model = a?.model;
  }
  if (!reply?.trim()) throw new ProviderError("no_answer", status);
  return { reply: reply.trim(), model: model || call.model };
}

/* ------------------------------------------------------------------ */
/* Whole conversations, for the OpenAI-compatible gateway              */
/* ------------------------------------------------------------------ */

const tokenCount = z.number().int().nonnegative();
/** The message is passed on as it came, so tool calls and refusals survive. */
const completionAnswer = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.looseObject({
          content: z.string().nullish(),
          tool_calls: z.array(z.looseObject({})).nullish(),
        }),
        finish_reason: z.string().nullish(),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: tokenCount,
      completion_tokens: tokenCount,
      /** What OpenRouter charged, in USD. */
      cost: z.number().nonnegative().nullish(),
    })
    .nullish()
    .catch(undefined),
});
export type CompletionAnswer = z.output<typeof completionAnswer>;

const audioChunk = z.object({
  model: z.string().optional(),
  error: z.looseObject({}).optional(),
  choices: z
    .array(
      z.object({
        delta: z
          .object({
            content: z.string().nullish(),
            audio: z.object({ data: z.string().optional(), transcript: z.string().optional() }).nullish(),
          })
          .nullish(),
        finish_reason: z.string().nullish(),
      }),
    )
    .optional(),
  usage: z.unknown().optional(),
});

/** OpenRouter only sends sound as a stream. This puts it back together as one ordinary answer. */
async function readAudioStream(res: Response): Promise<unknown> {
  // Errors that happen before the stream starts are plain JSON.
  if (!res.headers.get("content-type")?.includes("text/event-stream")) return res.json();
  const sound: Buffer[] = [];
  let [content, transcript, model, usage, finish_reason]: [string, string, string | undefined, unknown, string | undefined] = ["", "", undefined, undefined, undefined];
  for (const line of (await res.text()).split("\n")) {
    const data = line.startsWith("data:") ? line.slice(5).trim() : "";
    if (!data || data === "[DONE]") continue;
    const chunk = audioChunk.parse(JSON.parse(data));
    if (chunk.error) return { error: chunk.error };
    model ??= chunk.model;
    usage = chunk.usage ?? usage;
    const choice = chunk.choices?.[0];
    finish_reason = choice?.finish_reason ?? finish_reason;
    content += choice?.delta?.content ?? "";
    transcript += choice?.delta?.audio?.transcript ?? "";
    // Each piece is base64 of its own, so joining the text would corrupt the sound.
    if (choice?.delta?.audio?.data) sound.push(Buffer.from(choice.delta.audio.data, "base64"));
  }
  if (!sound.length && !content) return null;
  const audio = sound.length ? { audio: { data: Buffer.concat(sound).toString("base64"), transcript } } : {};
  return { model, choices: [{ message: { role: "assistant", content: content || null, ...audio }, finish_reason }], usage };
}

/** Sends an OpenAI-format request body to OpenRouter. */
export async function callOpenRouterChat(
  key: string,
  body: { model: string } & Record<string, unknown>,
  signal: AbortSignal,
  timeoutMs: number,
): Promise<CompletionAnswer> {
  const audio = Array.isArray(body.modalities) && body.modalities.includes("audio");
  const request = { url: CHAT_URLS.openrouter, headers: { Authorization: `Bearer ${key}` }, body: audio ? { ...body, stream: true } : body };
  const { data, status } = await send(request, "openrouter", signal, timeoutMs, audio ? readAudioStream : undefined);
  const answer = completionAnswer.safeParse(data);
  if (!answer.success) {
    // OpenRouter can send a model's error, e.g. a rate limit, inside a 200.
    const code = errorBody.safeParse(data).data?.error.code;
    throw code ? new ProviderError(kindForStatus(code), code) : new ProviderError("no_answer", status);
  }
  return answer.data;
}
