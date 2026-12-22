/**
 * Seed-phrase & private-key shield.
 *
 * Every route that sends text to an outside AI provider, or saves text that
 * others can read, must call this first, so wallet secrets are never passed on. It fails safe: anything that looks
 * like a secret is refused, and the result never contains the matched text.
 *
 * A raw transaction hash is 64 hex characters, exactly like a private key, so
 * hashes are refused too; the error message says so.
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
  if ((text.match(KEY_RE) ?? []).some(couldBeKey)) return "private_key";
  return hasSeedPhrase(text) ? "seed_phrase" : null;
}

export const SECRET_MESSAGES: Record<SecretKind, string> = {
  seed_phrase:
    "This looks like it contains a wallet seed phrase, so it was blocked and not sent to any AI model. Remove it and try again. Never share a seed phrase with anyone. If this one is real, move your funds to a new wallet.",
  private_key:
    "This looks like it contains a private key, so it was blocked and not sent to any AI model. Remove it and try again. Transaction hashes look the same as private keys, so leave out full hashes too. If this is a real key, move your funds to a new wallet.",
};

/** For text that would be saved and shown publicly instead of sent to a model. */
export const PUBLIC_SECRET_MESSAGES: Record<SecretKind, string> = {
  seed_phrase:
    "This looks like it contains a wallet seed phrase, so it was blocked and not submitted. Submissions are public. Remove it and try again. If it's real, move your funds to a new wallet.",
  private_key:
    "This looks like it contains a private key, so it was blocked and not submitted. Submissions are public. Remove it and try again. Transaction hashes look the same, so leave out full hashes too. If it's a real key, move your funds to a new wallet.",
};
