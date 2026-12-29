/** What the production build sends to browsers. Runs on the build the web server just made. */
import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const PLACEHOLDERS: [string, RegExp][] = [
  ["a .example address", /[\w-]+\.example\b/i],
  ["the old pay-to address", /0x8d1c4e7a/i],
  ["the old agent wallet", /0x2b7e4c91/i],
  ["the demo wallet", /0xde30a1e5/i],
  ["the old $TRIAGE token address", /0x0{30,}7a1e/i],
  ["the old sample recipient", /7f3a9c21/i],
];

/** Phase 2 and demo code that must never reach a browser. $TRIAGE may only appear as the official contract's "$TRIAGE · Robinhood Chain" label. */
const LEFTOVERS = /simulated|sandbox|not deployed|deployed yet|TRIAGE_(TOKEN|MCP)_|x402|MCP Server|demo wallet|\$TRIAGE(?!_API_KEY| (?:·|\\xb7|\\u00b7) )/i;

test("the browser code and pages have no Phase 2 or demo leftovers", () => {
  const read = (dir: string, ext: RegExp) =>
    readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => ext.test(f)).map((f) => `${dir}/${f}`);
  const files = [...read(".next/static", /\.(js|css)$/), ...read(".next/server/app", /\.(html|rsc)$/)];
  expect(files.some((f) => f.endsWith("router.html"))).toBe(true);
  for (const f of files) expect(readFileSync(f, "utf8").match(LEFTOVERS)?.[0], f).toBeUndefined();
});

test("the browser code has no placeholder hosts or wallets", () => {
  const files = readdirSync(".next/static", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".js"));
  expect(files.length).toBeGreaterThan(5);
  for (const f of files) {
    const code = readFileSync(`.next/static/${f}`, "utf8");
    for (const [what, pattern] of PLACEHOLDERS) expect(code.match(pattern)?.[0], `${what} in ${f}`).toBeUndefined();
  }
});
