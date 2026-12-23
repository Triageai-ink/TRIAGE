/**
 * Checks USDC payments on Base. SERVER ONLY.
 *
 * Reads the transaction's receipt from a Base node (BASE_RPC_URL, or Base's
 * public one) instead of believing what the browser says was paid.
 */
import { decodeEventLog, erc20Abi, isAddressEqual, type Address, type Hex } from "viem";
import { z } from "zod";
import { USDC_ADDRESS } from "@/lib/payments";

const PUBLIC_RPC = "https://mainnet.base.org";
const TIMEOUT_MS = 8_000;

const hex = z.string().regex(/^0x[0-9a-fA-F]*$/).transform((v) => v as Hex);
const receiptReply = z.object({
  result: z
    .object({
      status: hex,
      logs: z.array(z.object({ address: hex, topics: z.array(hex), data: hex })),
    })
    .nullable(),
});

export type PaymentCheck = "confirmed" | "pending" | "failed" | "mismatch";

/** Whether `txHash` moved at least `atomic` USDC between the two wallets. Throws if the node can't be reached. */
export async function checkUsdcTransfer(p: { txHash: Hex; from: Address; to: Address; atomic: bigint }): Promise<PaymentCheck> {
  let receipt: z.output<typeof receiptReply>["result"];
  try {
    const res = await fetch(process.env.BASE_RPC_URL?.trim() || PUBLIC_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getTransactionReceipt", params: [p.txHash] }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) throw new Error();
    receipt = receiptReply.parse(await res.json()).result;
  } catch {
    // The original error is dropped on purpose: it could quote a private RPC URL.
    throw new Error("The Base node gave no usable answer.");
  }
  if (!receipt) return "pending";
  if (BigInt(receipt.status) !== BigInt(1)) return "failed";

  const paid = receipt.logs.some((log) => {
    if (log.address.toLowerCase() !== USDC_ADDRESS.toLowerCase()) return false;
    try {
      const { args } = decodeEventLog({ abi: erc20Abi, eventName: "Transfer", topics: log.topics as [Hex, ...Hex[]], data: log.data });
      return isAddressEqual(args.from, p.from) && isAddressEqual(args.to, p.to) && args.value >= p.atomic;
    } catch {
      return false; // some other event
    }
  });
  return paid ? "confirmed" : "mismatch";
}
