/**
 * "Demo Wallet": a wagmi connector for a simulated account, so connected
 * states can be tried without a browser extension (phones, automated checks).
 *
 * It holds a fixed public address and nothing else. It has no keys, cannot
 * sign, and sends no transactions. It remembers being connected (and its
 * network) in localStorage so a reload keeps the session, like a real wallet.
 */
import { createConnector } from "wagmi";
import { getAddress, numberToHex, SwitchChainError, type Address, type EIP1193RequestFn } from "viem";

export const DEMO_CONNECTOR_ID = "triage-demo";
export const DEMO_ADDRESS: Address = /* @__PURE__ */ getAddress("0xde30a1e5b0c47f2d9e8b6a5c1f0d3e7a9b247a1e");

const STORAGE_KEY = "triage:demo-wallet";

function stored(): { chainId: number } | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as { chainId: number }) : null;
  } catch {
    return null;
  }
}
function store(value: { chainId: number } | null) {
  try {
    if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* private mode: the session just won't survive a reload */
  }
}

export function demoWallet() {
  return createConnector((config) => {
    let chainId = config.chains[0].id;
    let connected = false;

    const request = (async ({ method }: { method: string }) => {
      if (method === "eth_chainId") return numberToHex(chainId);
      if (method === "eth_accounts" || method === "eth_requestAccounts") return connected ? [DEMO_ADDRESS] : [];
      throw new Error(`The Demo Wallet is simulated and can't handle ${method}.`);
    }) as EIP1193RequestFn;

    return {
      id: DEMO_CONNECTOR_ID,
      name: "Demo Wallet",
      type: "demo",
      async setup() {
        const s = stored();
        if (s && config.chains.some((c) => c.id === s.chainId)) chainId = s.chainId;
      },
      async connect(params = {}) {
        if (params.chainId && config.chains.some((c) => c.id === params.chainId)) chainId = params.chainId;
        connected = true;
        store({ chainId });
        return { accounts: [DEMO_ADDRESS], chainId } as never;
      },
      async disconnect() {
        connected = false;
        store(null);
      },
      async getAccounts() {
        return connected ? [DEMO_ADDRESS] : [];
      },
      async getChainId() {
        return chainId;
      },
      async getProvider() {
        return { request };
      },
      async isAuthorized() {
        connected = stored() !== null;
        return connected;
      },
      async switchChain({ chainId: next }) {
        const chain = config.chains.find((c) => c.id === next);
        if (!chain) throw new SwitchChainError(new Error(`Chain ${next} isn't supported.`));
        chainId = next;
        store({ chainId });
        config.emitter.emit("change", { chainId });
        return chain;
      },
      onAccountsChanged() {},
      onChainChanged(id) {
        config.emitter.emit("change", { chainId: Number(id) });
      },
      onDisconnect() {
        connected = false;
        store(null);
        config.emitter.emit("disconnect");
      },
    };
  });
}
