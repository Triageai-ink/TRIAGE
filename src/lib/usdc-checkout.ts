/**
 * Paying for a key from the browser: one USDC transfer on Base, sent by the
 * user's own wallet with eth_sendTransaction. The server checks it afterwards
 * (POST /api/v1/keys) before it makes the key.
 */
import { decodeFunctionResult, encodeFunctionData, erc20Abi, numberToHex, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { ApiClientError, createKey } from "@/lib/api-client";
import { PAYMENT_PENDING, USDC_ADDRESS, formatDollars, usdcTransferData, type PaymentQuote } from "@/lib/payments";
import type { CreateKeyResponse } from "@/lib/integrations";
import { walletErrorCodes } from "@/lib/wallet";

/** The part of EIP-1193 used here. */
export interface WalletProvider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

/** A message that is safe to show as it is. */
export class CheckoutError extends Error {}

const BASE_HEX = numberToHex(base.id);
const RECEIPT_EVERY_MS = 2_000;
const RECEIPT_WAIT_MS = 180_000;
const CREATE_ATTEMPTS = 8;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** wagmi's connected wallet if there is one, otherwise window.ethereum. */
export async function checkoutProvider(connector?: { getProvider?: () => Promise<unknown> }): Promise<WalletProvider> {
  const connected = await connector?.getProvider?.().catch(() => null);
  const provider = connected ?? (window as { ethereum?: unknown }).ethereum;
  if (!provider) throw new CheckoutError("Your wallet isn’t available in this browser. Reconnect it, then try again.");
  return provider as WalletProvider;
}

async function ensureBase(wallet: WalletProvider) {
  const current = async () => Number(await wallet.request({ method: "eth_chainId" }));
  if ((await current()) === base.id) return;
  try {
    await wallet.request({ method: "wallet_switchEthereumChain", params: [{ chainId: BASE_HEX }] });
  } catch (err) {
    if (!walletErrorCodes(err).includes(4902)) throw err;
    await wallet.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: BASE_HEX,
          chainName: base.name,
          nativeCurrency: base.nativeCurrency,
          rpcUrls: base.rpcUrls.default.http,
          blockExplorerUrls: [base.blockExplorers.default.url],
        },
      ],
    });
  }
  // Never send on another network, where the same address could be anything.
  if ((await current()) !== base.id) throw new CheckoutError("Switch your wallet to Base, then try again. Nothing was charged.");
}

/** USDC held, or null if the wallet can't say. */
async function usdcBalance(wallet: WalletProvider, owner: Address): Promise<bigint | null> {
  try {
    const data = encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [owner] });
    const result = (await wallet.request({ method: "eth_call", params: [{ to: USDC_ADDRESS, data }, "latest"] })) as Hex;
    return decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: result });
  } catch {
    return null;
  }
}

/** Asks the wallet to send the payment and returns its transaction hash. `from` is the signed-in wallet. */
export async function sendUsdc(wallet: WalletProvider, p: { from: string; treasury: Address; quote: PaymentQuote }): Promise<Hex> {
  const accounts = (await wallet.request({ method: "eth_requestAccounts" })) as Address[];
  const from = accounts.find((a) => a.toLowerCase() === p.from.toLowerCase());
  if (!from) throw new CheckoutError("Your wallet is on a different account. Switch to the one you signed in with, then try again.");
  await ensureBase(wallet);
  const balance = await usdcBalance(wallet, from);
  if (balance !== null && balance < p.quote.atomic) {
    const have = formatDollars(Number(balance) / 1e6);
    throw new CheckoutError(`You need ${formatDollars(p.quote.totalUsd)} USDC on Base, and this wallet has ${have}. Nothing was charged.`);
  }
  const hash = await wallet.request({
    method: "eth_sendTransaction",
    params: [{ from, to: USDC_ADDRESS, value: "0x0", data: usdcTransferData(p.treasury, p.quote.atomic) }],
  });
  if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new CheckoutError("Your wallet didn’t return a transaction. Check its activity before trying again.");
  return hash as Hex;
}

export type Settled = "confirmed" | "failed" | "waiting";

/** Waits for the transaction to land. "waiting" means it hasn't within three minutes. */
export async function waitForPayment(wallet: WalletProvider, txHash: Hex): Promise<Settled> {
  await ensureBase(wallet); // the wallet only looks on its current network
  const until = Date.now() + RECEIPT_WAIT_MS;
  for (;;) {
    const receipt = (await wallet.request({ method: "eth_getTransactionReceipt", params: [txHash] }).catch(() => null)) as { status?: Hex } | null;
    if (receipt?.status) return Number(receipt.status) === 1 ? "confirmed" : "failed";
    if (Date.now() >= until) return "waiting";
    await sleep(RECEIPT_EVERY_MS);
  }
}

/** Makes a paid key, waiting for the server's Base node to catch up with the wallet's. */
export async function createPaidKey(body: Parameters<typeof createKey>[0] & { txHash: Hex }, waitMs = 3_000): Promise<CreateKeyResponse> {
  for (let i = 1; ; i++) {
    try {
      const made = await createKey(body);
      if ("quote" in made) throw new CheckoutError("The server didn’t see your payment. Try again; you won’t be charged twice.");
      return made;
    } catch (err) {
      const again = err instanceof ApiClientError && (err.code === PAYMENT_PENDING || err.status === 0 || err.status >= 500);
      if (!again || i >= CREATE_ATTEMPTS) throw err;
      await sleep(waitMs);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Payments in progress                                                */
/* ------------------------------------------------------------------ */

/** Kept in this browser from the moment the wallet sends it, so closing the page can't lose a payment. */
export interface PendingPayment {
  txHash: Hex;
  /** What was sent, fee included. */
  totalUsd: number;
}

const storeKey = (owner: string) => `triage:payments:${owner.toLowerCase()}`;

export function pendingPayments(owner: string | null): PendingPayment[] {
  if (!owner) return [];
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(storeKey(owner)) ?? "[]");
    return Array.isArray(value) ? value.filter((p) => typeof p?.txHash === "string" && typeof p.totalUsd === "number") : [];
  } catch {
    return [];
  }
}

/** Adds or updates one payment, or removes it when `payment` is null. Returns what is left. */
export function savePending(owner: string, txHash: Hex, payment: PendingPayment | null): PendingPayment[] {
  const next = [...pendingPayments(owner).filter((p) => p.txHash !== txHash), ...(payment ? [payment] : [])];
  try {
    window.localStorage.setItem(storeKey(owner), JSON.stringify(next));
  } catch {
    /* private mode: it still works until the page is closed */
  }
  return next;
}
