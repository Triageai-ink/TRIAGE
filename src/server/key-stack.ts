/** Checks the model stack a user wants to save with a key, for POST and PATCH /api/v1/keys. */
import type { NextResponse } from "next/server";
import { apiError, type ApiError } from "@/lib/api";
import { EMPTY_STACK_MESSAGE, type KeyStack } from "@/lib/smart-router";
import { getCatalogue } from "@/server/models";
import { findSecret, SECRET_MESSAGES } from "@/server/secret-shield";

const NEW_KEY: KeyStack = { job: null, customPrompt: null, filters: [], routingMode: "auto", selectedModels: [] };

type Changes = { [K in keyof KeyStack]?: KeyStack[K] | null };

/** `current` with the changes applied, or a ready-to-send 400. */
export async function resolveStack(
  changes: Changes,
  current: KeyStack = NEW_KEY,
): Promise<{ stack: KeyStack } | { response: NextResponse<ApiError> }> {
  const invalid = (field: keyof KeyStack, message: string) => ({ response: apiError(400, "invalid_request", message, [{ field, message }]) });

  const job = changes.job === undefined ? current.job : changes.job;
  const customPrompt = job !== "custom" ? null : (changes.customPrompt === undefined ? current.customPrompt : changes.customPrompt) || null;
  const stack: KeyStack = {
    job,
    customPrompt,
    filters: changes.filters ?? current.filters,
    routingMode: changes.routingMode ?? current.routingMode,
    selectedModels: changes.selectedModels ?? current.selectedModels,
  };

  if (stack.routingMode === "preselected" && !stack.selectedModels.length) return invalid("selectedModels", EMPTY_STACK_MESSAGE);

  // The description is saved with the key, so it mustn't hold a seed phrase or private key.
  const secret = customPrompt && findSecret(customPrompt);
  if (secret) return { response: apiError(400, "secret_detected", SECRET_MESSAGES[secret], [{ field: "customPrompt", message: SECRET_MESSAGES[secret] }]) };

  // Models already on the key are left alone, even if OpenRouter has dropped them since.
  const added = stack.selectedModels.filter((id) => !current.selectedModels.includes(id));
  if (added.length) {
    const { source, traits } = await getCatalogue();
    const unusable = source === "openrouter" ? added.filter((id) => !traits.get(id)?.chat) : [];
    if (unusable.length) return invalid("selectedModels", `These models can't be used: ${unusable.join(", ")}. Use ids from GET /api/v1/models.`);
  }
  return { stack };
}
