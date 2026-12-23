/**
 * What the browser and the server agree on for signing in with a wallet.
 *
 * The message follows EIP-4361 ("Sign-In with Ethereum"), so wallets can warn
 * people when another site asks them to sign a message meant for this one.
 * Signing it is free: nothing is sent on-chain.
 */
import type { Address, Hex } from "viem";
import { createSiweMessage } from "viem/siwe";

/** Error code of every 401 that means "connect and verify a wallet first". */
export const WALLET_REQUIRED = "wallet_required";

export interface NonceResponse {
  nonce: string;
  expiresAt: string;
}
export interface VerifyRequest {
  message: string;
  signature: Hex;
}
/** `address` is lowercase; null when signed out. */
export interface SessionResponse {
  authenticated: boolean;
  address: string | null;
}

export function signInMessage(p: { address: Address; chainId: number; nonce: string; origin: string }): string {
  return createSiweMessage({
    address: p.address,
    chainId: p.chainId,
    domain: new URL(p.origin).host,
    uri: p.origin,
    version: "1",
    nonce: p.nonce,
    statement: "Sign in to Triage. This is free and does not start a transaction.",
  });
}
