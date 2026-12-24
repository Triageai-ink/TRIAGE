/**
 * Starter prompts and SIMULATED responses for the Smart Router playground.
 * Nothing here comes from a real model; it's sandbox output for building the UX.
 */
import type { ComplexityTierId, RouteDecision } from "@/types/triage";
import { getModelById, getTier } from "@/lib/mock-data";
import { getPolicy } from "@/lib/router-sim";

export interface StarterPrompt {
  id: string;
  tier: ComplexityTierId;
  title: string;
  prompt: string;
  response: string;
}

export const STARTER_PROMPTS: StarterPrompt[] = [
  {
    id: "simple-usdc",
    tier: "trivial",
    title: "USDC decimals & price",
    prompt: "What are the decimals and current price of USDC on Ethereum?",
    response: `USDC on Ethereum (contract 0xA0b8…eB48) uses 6 decimals, so 1 USDC = 1,000,000 base units.

Price: $1.00 (sample figure: the sandbox doesn't fetch live market data).

Tip: always read decimals() from the token contract instead of assuming 18. USDC and USDT both use 6, and getting this wrong shifts amounts by a factor of 10¹².`,
  },
  {
    id: "standard-decode",
    tier: "standard",
    title: "Decode an ERC\u201120 transfer",
    prompt:
      "Decode this ERC-20 transfer calldata: 0xa9059cbb000000000000000000000000000000000000000000000000000000000000dead0000000000000000000000000000000000000000000000000de0b6b3a7640000",
    response: `Function: transfer(address to, uint256 amount)
Selector: 0xa9059cbb

• to: 0x00000000…0000dead (the well-known burn address)
• amount: 0x0de0b6b3a7640000 = 1,000,000,000,000,000,000 base units
  = 1.0 token if the token uses 18 decimals

Assessment: a standard ERC-20 transfer. It sends tokens to the burn address, so they can never be recovered. It grants no allowance, so it can't be used to drain other balances.

Before signing, compare the recipient address character by character. Address-poisoning scams send you lookalike addresses that share the first and last few characters.`,
  },
  {
    id: "complex-yield",
    tier: "complex",
    title: "Compare DeFi yields & risks",
    prompt:
      "Compare the yield and risks of supplying USDC on Aave v3, providing liquidity to the Curve 3pool, and staking ETH with Lido. I have $25k and a 6-month horizon.",
    response: `Here's a side-by-side view. Yields are illustrative sandbox figures, not live rates.

1. Aave v3: supply USDC
• Yield: variable, roughly 3–6% APY, driven by borrow demand
• Risks: smart-contract risk; USDC depeg; withdrawals can be delayed when utilisation is near 100%
• Fit: simplest option, stays in dollars, exit any time in normal conditions

2. Curve 3pool: USDC/USDT/DAI LP
• Yield: roughly 1–4% from fees, plus CRV rewards if you stake the LP token
• Risks: exposure to all three stablecoins (one depeg drags the pool); Curve contract risk; reward value moves with CRV
• Fit: diversifies stablecoin issuers, but more moving parts for a 6-month hold

3. Lido: stake ETH for stETH
• Yield: roughly 3% APR in ETH terms
• Risks: ETH price swings dominate over 6 months; stETH can trade below ETH in a crunch; validator slashing risk is shared across the pool
• Fit: only if you already want ETH exposure; the yield won't offset a price drop

Suggested split for a dollar-denominated, 6-month goal: keep most in Aave USDC, put a smaller share in the Curve pool if you accept stablecoin risk, and treat Lido as an ETH position, not a yield play.

Not financial advice. Check current rates and audits before depositing.`,
  },
  {
    id: "critical-approval",
    tier: "critical",
    title: "Audit a suspicious approval",
    prompt: `Is this token safe? The deployer wants me to approve it before the presale opens:

function approve(address spender, uint256) public returns (bool) {
    _allowances[msg.sender][spender] = type(uint256).max;
    return true;
}

function _transfer(address from, address to, uint256 amount) internal {
    require(from == owner || isWhitelisted[from], "Trading paused");
    _balances[from] -= amount;
    _balances[to] += amount;
}`,
    response: `⚠ High risk. Don't approve this token.

Findings
1. Unlimited approval. approve() ignores the amount you pass and always sets the allowance to type(uint256).max, so whatever amount your wallet shows, you'd be granting unlimited access.
2. Honeypot. _transfer() only lets the owner or whitelisted wallets send tokens. You could buy, but you could never sell or move what you hold.
3. Presale pattern. A legitimate presale doesn't need you to approve the sale token itself before it opens. Asking for an approval first is a common wallet-drainer setup.

What to do
• Don't sign the approval.
• If you already approved, revoke the allowance with a token-approval checker for your wallet.
• Don't send funds to the presale address.

Verdict: trap (honeypot with forced unlimited approval).`,
  },
];

export function findStarter(prompt: string): StarterPrompt | undefined {
  const p = prompt.trim();
  return STARTER_PROMPTS.find((s) => s.prompt.trim() === p);
}

/** Response text for a run: the starter's answer, or an honest placeholder. */
export function mockResponse(prompt: string, d: RouteDecision): string {
  const starter = findStarter(prompt);
  if (starter) return starter.response;

  const model = getModelById(d.selectedModelId);
  const tier = getTier(d.tier);
  const signals = d.signals.length ? d.signals.join(", ") : "none (no high-risk keywords)";
  return `This is simulated sandbox output. Once real models are connected, ${model?.name ?? "the selected model"} will answer your prompt here.

What the router saw
• Tier: ${tier.label} (complexity ${d.complexity.toFixed(2)})
• Signals: ${signals}
• Policy: ${getPolicy(d.policyId).name}
• Tokens: about ${d.tokens.input.toLocaleString("en-US")} in, up to ${d.tokens.output.toLocaleString("en-US")} out

Try one of the starter prompts above to see a full sample answer.`;
}
