/**
 * Seed-phrase & private-key shield.
 *
 * Every route that takes a prompt, sends text to an outside AI provider, or
 * saves text that others can read, must call this first, so wallet secrets are
 * never passed on. It fails safe: anything that looks like a secret is
 * refused, and the result never contains the matched text.
 *
 * A transaction hash or SHA-256 checksum is 64 hex characters, exactly like a
 * private key. Those are allowed only when the words next to them say what they
 * are and nothing in the text mentions a key or secret.
 */
import { english } from "viem/accounts";

export type SecretKind = "seed_phrase" | "private_key";

const WORDS = new Set<string>(english);
/** The shortest standard seed phrase. Longer ones (up to 24) contain it. */
const PHRASE_WORDS = 12;
/** Known words needed in any 12 in a row, so one typo doesn't hide a phrase. */
const PHRASE_MIN_KNOWN = 11;

const KEY_RE = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/gi;
/** Order of the secp256k1 curve: a valid private key is below this. */
const CURVE_ORDER = BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141");

/**
 * 64-hex words that can't be a real key are allowed, because contract data is
 * full of them: addresses and amounts padded with zeros, and "unlimited"
 * approvals (all f's).
 */
function couldBeKey(hex: string): boolean {
  return !/^0{16}/.test(hex) && BigInt(`0x${hex}`) < CURVE_ORDER;
}

const HASH_WORDS = /transaction|(?<![a-z])tx|hash|checksum|sha-?256/i;
const SECRET_WORDS = /key|secret|\bpriv|\bpk\b|seed|mnemonic/i;
/** How far from the hex, in characters, a hash word may be. */
const NEARBY = 40;

function hasHexKey(text: string): boolean {
  // Checked across the whole text: "my key for that transaction is…" is still a key.
  const mayBeHash = !SECRET_WORDS.test(text);
  const matches = [...text.matchAll(KEY_RE)];
  return matches.some((m, i) => {
    if (!couldBeKey(m[0])) return false;
    if (!mayBeHash) return true;
    const end = m.index + 64;
    const before = text.slice(Math.max(0, m.index - NEARBY), m.index);
    // Words between two values describe the second one ("0x… tx: 0x…").
    const next = matches[i + 1]?.index ?? Infinity;
    const after = next - end > NEARBY ? text.slice(end, end + NEARBY) : "";
    return !HASH_WORDS.test(before) && !HASH_WORDS.test(after);
  });
}

const B58 = "[1-9A-HJ-NP-Za-km-z]";
/** Private keys with a format of their own. */
const KEY_FORMATS = [
  // Bitcoin WIF: 51 characters from 5, or 52 from K or L.
  new RegExp(`(?<![A-Za-z0-9])[5KL]${B58}{50,51}(?![A-Za-z0-9])`),
  // Solana's 64-byte secret key, usually 87 or 88 characters and rarely 86. Its transaction signatures look identical.
  new RegExp(`(?<![A-Za-z0-9])${B58}{86,88}(?![A-Za-z0-9])`),
  // Extended keys: xprv, yprv, zprv, their multisig (Y, Z) and testnet (t, u, v) forms. Also when cut short.
  new RegExp(`(?<![A-Za-z0-9])[xyzYZtuv]prv${B58}{50,}`),
];

/** 64 numbers in brackets: how Solana's command line saves a secret key. */
const BYTE_ARRAY_RE = /\[\s*\d{1,3}(?:\s*,\s*\d{1,3}){63}\s*,?\s*\]/g;
const hasByteArrayKey = (text: string) =>
  (text.match(BYTE_ARRAY_RE) ?? []).some((a) => a.match(/\d+/g)!.every((n) => Number(n) <= 255));

/** "PRIVATE_KEY=…", "secretKey": "…", seed: … and the like. */
const LABEL = String.raw`(?:(?:private|secret|priv)[ _-]?key|seed(?:[ _-]?phrase)?|mnemonic)(?:[ _-]?(?:hex|base58|base64|b58|wif))?["'\x60]?\s*[:=]\s*["'\x60]?`;
// Not followed by "." "(" or "[", so code such as `seed = keccak256(…)` is fine.
const LABELED_VALUE_RE = new RegExp(`${LABEL}([A-Za-z0-9+/_-]{16,})(?![A-Za-z0-9+/_([-]|\\.\\w)`, "gi");
const LABELED_WORDS_RE = new RegExp(`${LABEL}((?:[a-z]+[\\s,]+){5}[a-z]+)`, "gi");

function hasLabeledKey(text: string): boolean {
  // Real keys contain digits; names and placeholders such as YOUR_PRIVATE_KEY don't.
  return [...text.matchAll(LABELED_VALUE_RE)].some(([, v]) => /\d/.test(v) && (/[a-z]/i.test(v) || v.length >= 40));
}

/** After a label, six seed words are enough: the phrase may be cut short. */
function hasLabeledPhrase(text: string): boolean {
  return [...text.matchAll(LABELED_WORDS_RE)].some(([, words]) =>
    words.toLowerCase().split(/[\s,]+/).every((w) => WORDS.has(w)),
  );
}

function hasSeedPhrase(text: string): boolean {
  // Letters only, so numbering, commas and line breaks don't hide a phrase.
  const known = (text.toLowerCase().match(/[a-z]+/g) ?? []).map((w) => WORDS.has(w));
  let count = 0;
  for (let i = 0; i < known.length; i++) {
    if (known[i]) count++;
    if (i >= PHRASE_WORDS && known[i - PHRASE_WORDS]) count--;
    if (i >= PHRASE_WORDS - 1 && count >= PHRASE_MIN_KNOWN) return true;
  }
  return false;
}

/** What kind of wallet secret the text seems to contain, or null if none. */
export function findSecret(input: string): SecretKind | null {
  // Fold look-alike full-width characters and drop invisible ones.
  const text = input.normalize("NFKC").replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, "");
  if (hasHexKey(text) || hasByteArrayKey(text) || hasLabeledKey(text) || KEY_FORMATS.some((re) => re.test(text))) {
    return "private_key";
  }
  return hasSeedPhrase(text) || hasLabeledPhrase(text) ? "seed_phrase" : null;
}

export const SECRET_MESSAGES: Record<SecretKind, string> = {
  seed_phrase:
    "This looks like it contains a wallet seed phrase, so it was blocked and not sent to any AI model. Remove it and try again. Never share a seed phrase with anyone. If this one is real, move your funds to a new wallet.",
  private_key:
    "This looks like it contains a private key, so it was blocked and not sent to any AI model. Remove it and try again. If it's a transaction hash or checksum, say so right next to it. Shorten Solana signatures, which look just like keys. If this is a real key, move your funds to a new wallet.",
};

/** For text that would be saved and shown publicly instead of sent to a model. */
export const PUBLIC_SECRET_MESSAGES: Record<SecretKind, string> = {
  seed_phrase:
    "This looks like it contains a wallet seed phrase, so it was blocked and not submitted. Submissions are public. Remove it and try again. If it's real, move your funds to a new wallet.",
  private_key:
    "This looks like it contains a private key, so it was blocked and not submitted. Submissions are public. Remove it and try again. If it's a transaction hash or checksum, say so right next to it. Shorten Solana signatures, which look just like keys. If it's a real key, move your funds to a new wallet.",
};
