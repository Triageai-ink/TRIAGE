/**
 * Shareable stack links: /router?stack=<encoded>.
 *
 * The value is base64url of "1|p|coding|cheaper,free|openai/gpt-5,…": version,
 * routing mode (a or p), job, priorities, model ids. It holds public ids and
 * settings only. What the user typed as a job description is never included,
 * since it could say anything. Whether the models still exist is checked by
 * checkSharedModels() in src/lib/api-client.ts.
 */
import { SITE_URL } from "@/lib/integrations";
import { FILTER_IDS, JOB_IDS, MAX_STACK, isModelId, type FilterId, type JobId, type KeyStack, type RoutingMode } from "@/lib/smart-router";

export const STACK_PARAM = "stack";
/** A full stack with the longest ids allowed needs about 1,800 characters. */
export const STACK_LINK_MAX = 2048;
const VERSION = "1";
const MODE_CODES: Record<RoutingMode, string> = { auto: "a", preselected: "p" };

export type ShareableStack = Pick<KeyStack, "job" | "filters" | "routingMode" | "selectedModels">;

export interface SharedStack {
  job: JobId;
  filters: FilterId[];
  routingMode: RoutingMode;
  /** Well-formed ids in order, without duplicates. Not yet checked against the live list or cut to MAX_STACK. */
  modelIds: string[];
  /** Entries that aren't model ids at all. */
  malformed: number;
}

/** Every field is checked against its own list or pattern, so nothing else can get into a link. */
export function encodeStack({ job, filters, routingMode, selectedModels }: ShareableStack): string {
  const text = [
    VERSION,
    MODE_CODES[routingMode],
    JOB_IDS.find((j) => j === job) ?? "custom",
    FILTER_IDS.filter((f) => filters.includes(f)).join(","),
    selectedModels.filter(isModelId).slice(0, MAX_STACK).join(","),
  ].join("|");
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const stackLink = (stack: ShareableStack): string => `${SITE_URL}/router?${STACK_PARAM}=${encodeStack(stack)}`;

/** Null when it isn't a stack link we can read. Never throws. */
export function decodeStack(value: string): SharedStack | null {
  if (value.length > STACK_LINK_MAX || !/^[\w-]+$/.test(value)) return null;
  let text: string;
  try {
    text = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return null;
  }
  const parts = text.split("|");
  if (parts.length !== 5 || parts[0] !== VERSION) return null;
  const [, modeCode, jobText, filterText, modelText] = parts;
  const routingMode = (["auto", "preselected"] as const).find((m) => MODE_CODES[m] === modeCode);
  const job = JOB_IDS.find((j) => j === jobText);
  if (!routingMode || !job) return null;

  const asked = filterText.split(",");
  const entries = modelText.split(",").filter(Boolean);
  const modelIds = entries.filter(isModelId);
  return {
    job,
    // A priority we don't know is left out: the rest of the stack still makes sense.
    filters: FILTER_IDS.filter((f) => asked.includes(f)),
    routingMode,
    modelIds: [...new Set(modelIds)],
    malformed: entries.length - modelIds.length,
  };
}

/** The stack in a page's query string: undefined without one, null when it can't be read. */
export function readStackLink(search: string): SharedStack | null | undefined {
  const value = new URLSearchParams(search).get(STACK_PARAM);
  return value === null ? undefined : decodeStack(value);
}

/** What was left out of a shared stack, in words, or null when nothing was. */
export function skippedNote(skipped: number, overLimit: number): string | null {
  const models = (n: number) => `${n} ${n === 1 ? "model was" : "models were"}`;
  const notes = [
    skipped > 0 && `${models(skipped)} skipped: unknown or no longer available.`,
    overLimit > 0 && `${models(overLimit)} left out: a key can combine up to ${MAX_STACK}.`,
  ].filter(Boolean);
  return notes.length ? notes.join(" ") : null;
}
