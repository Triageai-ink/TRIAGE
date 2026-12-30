/**
 * "Use Triage in your coding tool": the setup steps for Cursor, Cline and
 * Continue, with the values to copy. Setting names follow each tool's docs:
 *   https://cursor.com/docs/settings/api-keys
 *   https://docs.cline.bot/provider-config/openai-compatible
 *   https://docs.continue.dev/reference
 */
import { API_BASE_URL, KEY_PREFIX, ROUTER_MODEL } from "@/lib/integrations";
import type { PlatformStep } from "@/lib/platforms";

export const KEY_PLACEHOLDER = "YOUR_TRIAGE_KEY";
/** Smart Router, by its short name. */
export const AUTO_MODEL = "auto";

export type CodingToolId = "cursor" | "cline" | "continue";
export interface CodingTool {
  id: CodingToolId;
  label: string;
  docs: string;
  steps: PlatformStep[];
  note: string;
}

/** What is on screen while a key is hidden: the start that the keys table also shows, then dots. */
export const maskKey = (secret: string): string => `${secret.slice(0, KEY_PREFIX.length + 4)}${"•".repeat(12)}`;

/** One entry of `models:` in Continue's config.yaml. JSON strings are valid YAML. */
export function continueModel(key: string, model: string): string {
  return `  - name: Triage
    provider: openai
    model: ${JSON.stringify(model)}
    apiBase: ${API_BASE_URL}
    apiKey: ${JSON.stringify(key)}
    roles:
      - chat
      - edit
      - apply
`;
}

/** A whole config.yaml. name, version and schema are required. */
export function continueConfig(key: string, model: string): string {
  return `name: Triage
version: 1.0.0
schema: v1
models:
${continueModel(key, model)}`;
}

/** Every guide, with this key and model in the values to copy. */
export function codingTools(key: string, model: string): CodingTool[] {
  const baseUrl = { label: "Base URL", code: API_BASE_URL };
  const apiKey = { label: "API key", code: key };
  // Cursor has an "Auto" of its own, so there Smart Router goes by its full name.
  const cursorModel = model === AUTO_MODEL ? ROUTER_MODEL : model;
  return [
    {
      id: "cursor",
      label: "Cursor",
      docs: "https://cursor.com/docs/settings/api-keys",
      steps: [
        { title: "Open the model settings", text: "In Cursor, go to Cursor Settings → Models and find the API Keys section." },
        { title: "Add your key", text: "Paste it under OpenAI API Key and make sure the key is turned on.", copy: [apiKey] },
        { title: "Point Cursor at Triage", text: "Turn on “Override OpenAI Base URL” and paste this URL.", copy: [baseUrl] },
        { title: "Add the model", text: "Add a custom model with this exact name, turn it on, and pick it in the chat.", copy: [{ label: "Model ID", code: cursorModel }] },
      ],
      note: "Cursor uses your own key for chat models only; Tab completion stays on Cursor’s models. It sends the key through its own servers with each request. The override also affects Cursor’s built-in OpenAI models, so turn it off when you want those back.",
    },
    {
      id: "cline",
      label: "Cline",
      docs: "https://docs.cline.bot/provider-config/openai-compatible",
      steps: [
        { title: "Choose the provider", text: "Open Cline’s settings (the gear icon in the Cline panel) and set API Provider to “OpenAI Compatible”." },
        { title: "Set the Base URL", text: "Paste this into Base URL.", copy: [baseUrl] },
        { title: "Add your key", text: "Paste it into API Key.", copy: [apiKey] },
        { title: "Set the model", text: "Paste this into Model ID, save, and start a task.", copy: [{ label: "Model ID", code: model }] },
      ],
      note: "“Model not found” means the Model ID has a typo. “Invalid API key” means the key wasn’t copied in full, or was revoked.",
    },
    {
      id: "continue",
      label: "Continue",
      docs: "https://docs.continue.dev/reference",
      steps: [
        {
          title: "Open config.yaml",
          text: "In the Continue panel, open the config selector above the chat input and click the gear next to Local Config. The file is ~/.continue/config.yaml, or %USERPROFILE%\\.continue\\config.yaml on Windows.",
        },
        {
          title: "Paste the config",
          text: "If the file is empty, paste all of config.yaml. If it already has a models: list, paste only the model block at the end of that list.",
          copy: [
            { label: "config.yaml", code: continueConfig(key, model) },
            { label: "Model block only", code: continueModel(key, model) },
          ],
        },
        { title: "Save and pick Triage", text: "Continue reloads the file when you save it. Then choose Triage as the chat model." },
      ],
      note: "Your key is in this file, so don’t commit it or share it.",
    },
  ];
}
