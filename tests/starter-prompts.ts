/** One realistic prompt for each complexity tier. */
import type { ComplexityTierId } from "@/types/triage";

export const STARTER_PROMPTS: { id: string; tier: ComplexityTierId; prompt: string }[] = [
  {
    id: "simple-usdc",
    tier: "trivial",
    prompt: "What are the decimals and current price of USDC on Ethereum?",
  },
  {
    id: "standard-decode",
    tier: "standard",
    prompt:
      "Decode this ERC-20 transfer calldata: 0xa9059cbb000000000000000000000000000000000000000000000000000000000000dead0000000000000000000000000000000000000000000000000de0b6b3a7640000",
  },
  {
    id: "complex-yield",
    tier: "complex",
    prompt:
      "Compare the yield and risks of supplying USDC on Aave v3, providing liquidity to the Curve 3pool, and staking ETH with Lido. I have $25k and a 6-month horizon.",
  },
  {
    id: "critical-approval",
    tier: "critical",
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
  },
];
