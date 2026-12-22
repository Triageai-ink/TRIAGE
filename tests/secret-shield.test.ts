import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STARTER_PROMPTS } from "@/lib/router-mock";
import { findSecret } from "@/server/secret-shield";

// Public throwaway values from wallet documentation and test suites.
const P12 = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const P24 = `${"abandon ".repeat(23)}art`;
const KEY = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

describe("secret shield", () => {
  it.each([
    ["12 words", P12],
    ["24 words", P24],
    ["inside a sentence", `Hi, can you check my wallet? ${P12}. Thanks!`],
    ["capitals and commas", P12.toUpperCase().split(" ").join(", ")],
    ["a numbered list", P12.split(" ").map((w, i) => `${i + 1}. ${w}`).join("\n")],
    ["one typo", P12.replace("sausage", "sausgae")],
    ["invisible characters", P12.replace("winner", "win\u200bner")],
  ])("blocks a seed phrase: %s", (_, text) => expect(findSecret(text)).toBe("seed_phrase"));

  it.each([
    ["0x form", `import 0x${KEY}`],
    ["bare", KEY],
    ["upper case", KEY.toUpperCase()],
    ["in an env line", `PRIVATE_KEY="${KEY}"`],
    ["invisible characters", `0x${KEY.slice(0, 30)}\u200b${KEY.slice(30)}`],
  ])("blocks a private key: %s", (_, text) => expect(findSecret(text)).toBe("private_key"));

  it.each([
    ["a wallet address", "Is 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 safe?"],
    ["a padded address", `0x${"0".repeat(24)}7f3a9c21b0e84d56a1c9e3f2b8d47a6c05e19b3d`],
    ["an unlimited approval", `amount: 0x${"f".repeat(64)}`],
    ["talking about seed phrases", "A site asked for my 12-word seed phrase and private key. Is it a scam?"],
    ["ten words from the word list", P12.split(" ").slice(0, 10).join(" ")],
  ])("allows %s", (_, text) => expect(findSecret(text)).toBeNull());

  it("allows every starter prompt", () => {
    for (const s of STARTER_PROMPTS) expect(findSecret(s.prompt), s.id).toBeNull();
  });

  it("doesn't mistake ordinary writing for a seed phrase", () => {
    for (const f of ["README.md", "node_modules/zod/README.md", "node_modules/typescript/README.md"]) {
      const text = readFileSync(f, "utf8");
      expect(findSecret(text), f).toBeNull();
    }
  });
});
