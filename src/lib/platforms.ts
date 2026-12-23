/** The Integrations page: how to plug a Triage key into each kind of app. */
import { API_BASE_URL, ROUTER_MODEL, quickstartSnippet } from "@/lib/integrations";

export type PlatformId = "cursor" | "python" | "typescript" | "bots" | "rest" | "preview";

export interface PlatformStep {
  title: string;
  text: string;
  /** Things to copy, in order. */
  copy?: { label: string; code: string }[];
}
export interface Platform {
  id: PlatformId;
  label: string;
  title: string;
  /** Empty for the preview tab, which has its own content. */
  steps: PlatformStep[];
  note?: string;
}

const KEY_ENV = 'export TRIAGE_API_KEY="trg_sk_..."';
const keyStep = (text = "Paste your key from the Router page in place of trg_sk_... and run this in your terminal."): PlatformStep => ({
  title: "Set your key",
  text,
  copy: [{ label: "Terminal", code: KEY_ENV }],
});

const TELEGRAM_BOT = `import os
from openai import AsyncOpenAI
from telegram import Update
from telegram.ext import Application, ContextTypes, MessageHandler, filters

triage = AsyncOpenAI(
    api_key=os.environ["TRIAGE_API_KEY"],
    base_url="${API_BASE_URL}",
)

async def reply(update: Update, context: ContextTypes.DEFAULT_TYPE):
    answer = await triage.chat.completions.create(
        model="${ROUTER_MODEL}",
        messages=[
            {"role": "system", "content": "You are a careful crypto trading assistant."},
            {"role": "user", "content": update.message.text},
        ],
    )
    await update.message.reply_text(answer.choices[0].message.content)

app = Application.builder().token(os.environ["TELEGRAM_BOT_TOKEN"]).build()
app.add_handler(MessageHandler(filters.TEXT & ~filters.COMMAND, reply))
app.run_polling()
`;

export const PLATFORMS: Platform[] = [
  {
    id: "cursor",
    label: "Cursor & AI Editors",
    title: "Cursor & AI editors",
    steps: [
      { title: "Open the model settings", text: "In Cursor, go to Settings → Models and find the API Keys section." },
      {
        title: "Add your key and base URL",
        text: "Paste your trg_sk_... key as the OpenAI API key. Turn on “Override OpenAI Base URL” and paste this URL.",
        copy: [{ label: "Base URL", code: API_BASE_URL }],
      },
      {
        title: "Add the model",
        text: "Add a custom model with this name, turn it on, and pick it in the chat.",
        copy: [{ label: "Model name", code: ROUTER_MODEL }],
      },
    ],
    note: "Using Cline, Continue, Zed or another editor? Choose its “OpenAI compatible” provider and enter the same key, base URL and model.",
  },
  {
    id: "python",
    label: "Python",
    title: "Python (OpenAI SDK)",
    steps: [
      { title: "Install the SDK", text: "Triage works with the official OpenAI package.", copy: [{ label: "Terminal", code: "pip install openai" }] },
      keyStep(),
      { title: "Make your first request", text: "Only the key and base URL differ from normal OpenAI code.", copy: [{ label: "triage.py", code: quickstartSnippet("python", null) }] },
    ],
  },
  {
    id: "typescript",
    label: "TypeScript / Node",
    title: "TypeScript / Node (OpenAI SDK)",
    steps: [
      { title: "Install the SDK", text: "Triage works with the official OpenAI package.", copy: [{ label: "Terminal", code: "npm install openai" }] },
      keyStep(),
      { title: "Make your first request", text: "Run it on your server, so your key never reaches a browser.", copy: [{ label: "triage.ts", code: quickstartSnippet("typescript", null) }] },
    ],
  },
  {
    id: "bots",
    label: "Telegram & Trading Bots",
    title: "Telegram & trading bots",
    steps: [
      {
        title: "Install the packages",
        text: "This example is a Telegram bot. Create one with @BotFather to get its token.",
        copy: [{ label: "Terminal", code: "pip install openai python-telegram-bot" }],
      },
      {
        title: "Set your keys",
        text: "Your Triage key from the Router page, and the bot token from @BotFather.",
        copy: [{ label: "Terminal", code: `${KEY_ENV}\nexport TELEGRAM_BOT_TOKEN="123456:ABC..."` }],
      },
      { title: "Run the bot", text: "Every message is answered by the best model saved with your key.", copy: [{ label: "bot.py", code: TELEGRAM_BOT }] },
    ],
    note: "Building a trading bot? Use the same triage client for analysis and signals. Never put a wallet’s seed phrase or private key in a prompt: Triage blocks requests that contain one. AI answers can be wrong and aren’t financial advice.",
  },
  {
    id: "rest",
    label: "cURL / Any REST App",
    title: "cURL / any REST app",
    steps: [
      keyStep(),
      { title: "Send a request", text: "Any tool that can send an HTTP POST works, such as Zapier, n8n, Make or Postman.", copy: [{ label: "Terminal", code: quickstartSnippet("curl", null) }] },
      {
        title: "Or fill in your app’s settings",
        text: "If your app asks for an OpenAI base URL and model, use these.",
        copy: [
          { label: "Base URL", code: API_BASE_URL },
          { label: "Model", code: ROUTER_MODEL },
        ],
      },
    ],
  },
  { id: "preview", label: "MCP & x402 Preview", title: "MCP Server & x402 Preview", steps: [] },
];

export type PreviewTab = "mcp" | "x402";

/** Which platform (and preview) ?tab= opens. "mcp" and "x402" are also links from before this page existed. */
export function readTab(param: string | null): { platform: PlatformId; preview: PreviewTab } {
  if (param === "mcp" || param === "x402") return { platform: "preview", preview: param };
  return { platform: PLATFORMS.find((p) => p.id === param)?.id ?? "cursor", preview: "mcp" };
}
