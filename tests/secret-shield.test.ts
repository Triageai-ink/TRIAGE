import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STARTER_PROMPTS } from "./starter-prompts";
import { findSecret } from "@/server/secret-shield";

// Public throwaway values from wallet documentation and test suites.
const P12 = "legal winner thank year wave sausage worth useful legal winner thank yellow";
const P24 = `${"abandon ".repeat(23)}art`;
const KEY = "ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const HASH = "5c504ed432cb51138bcf09aa5e8a410dd4a1e204ef84bfed1be16dfba1b22060";
const XPRV =
  "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi";
/** Made up: right length and alphabet, not a real key. */
const SOL = "4Z7cXSyeFR8wNGMVXUE1TwtKn5D5Vu7FzEv69dokLv7KrQk7h6pu4LF8ZRR9yQBhc7uSM6RTTZtU1fmaxiNrxXrs";
const BYTES = Array.from({ length: 64 }, (_, i) => (i * 37) % 256);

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
    ["Bitcoin WIF, uncompressed", "5HueCGU8rMjxEXxiPuD5BDku4MkFqeZyd4dZ1jvhTVqvbTLvyTJ"],
    ["Bitcoin WIF, compressed", "import KwDiBf89QgGbjEhKnhXJuH7LrciVrZi3qYjgd9M7rFU73sVHnoWn please"],
    ["Solana, 87 characters", `solana: ${SOL.slice(0, 87)}`],
    ["Solana, 88 characters", SOL],
    ["a 64-byte JSON array", JSON.stringify(BYTES)],
    ["a 64-byte array over several lines", `[\n  ${BYTES.join(",\n  ")}\n]`],
    ["xprv", XPRV],
    ["yprv", XPRV.replace("x", "y")],
    ["zprv", `key=${XPRV.replace("x", "z")}`],
    ["private_key=", "private_key=a8Fk29sLq0ZxPw71"],
    ["secretKey in JSON", '{"secretKey": "a8Fk29sLq0ZxPw71mm=="}'],
    ["seed=", "WALLET_SEED=9f86d081884c7d659a2feaa0c55ad015"],
    ["a labelled key that ends a sentence", "It is private_key=a8Fk29sLq0ZxPw71."],
    ["a decimal key", `privateKey: ${"77194726158210796949047323339125271902179989777093709359638389338608753093290"}`],
    ["next to a hash word that isn't about it", `my private key for that transaction: 0x${KEY}`],
    ["a key named tx_key", `tx_key ${KEY}`],
    ["a key before a labelled hash", `0x${KEY} tx: 0x${HASH}`],
    ["a hash word too far away", `This transaction ${"was very slow ".repeat(5)} ${KEY}`],
  ])("blocks a private key: %s", (_, text) => expect(findSecret(text)).toBe("private_key"));

  it("blocks part of a seed phrase when it's labelled", () => {
    expect(findSecret("seed=legal winner thank year wave sausage")).toBe("seed_phrase");
  });

  it.each([
    ["a transaction hash", `Explain transaction 0x${HASH}`],
    ["a tx link", `https://etherscan.io/tx/0x${HASH}`],
    ["a hash named afterwards", `0x${HASH} <- what does this tx do?`],
    ["txHash=", `txHash=0x${HASH}`],
    ["two labelled hashes", `Compare tx 0x${HASH} with tx 0x${KEY}`],
    ["a checksum", `The checksum is ${HASH}`],
    ["sha256sum output", `sha256: ${HASH}  wallet.dmg`],
    ["a seed in contract code", "uint256 seed = uint256(keccak256(abi.encodePacked(block.timestamp)));"],
    ["a key read from settings", "const privateKey = process.env.PRIVATE_KEY_V2_PRODUCTION"],
    ["a placeholder", 'private_key="YOUR_PRIVATE_KEY_HERE"'],
    ["a question about labels", "What does private_key= mean, and is seed: the same?"],
    ["a public extended key", XPRV.replace("xprv", "xpub")],
    ["a short number list", "[12, 34, 56]"],
    ["64 numbers that aren't bytes", JSON.stringify(BYTES.map((b) => b + 300))],
  ])("allows %s", (_, text) => expect(findSecret(text)).toBeNull());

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
