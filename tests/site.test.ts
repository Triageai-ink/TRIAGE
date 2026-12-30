/** What the pages say and link to, rendered on the server like a first visit. */
import { readdirSync, readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import DocsPage from "@/app/docs/page";
import IntegrationsPage from "@/app/integrations/page";
import HomePage from "@/app/page";
import RouterPage from "@/app/router/page";
import SocialLinks from "@/components/SocialLinks";
import TokenAddress from "@/components/TokenAddress";
import WalletList from "@/components/wallet/WalletList";
import WalletProvider from "@/components/wallet/WalletProvider";
import { WALLET_LOGOS } from "@/components/wallet/wallet-logos";
import { API_BASE_URL } from "@/lib/integrations";
import { PLATFORMS, readTab } from "@/lib/platforms";
import { SOCIAL, socialLinks } from "@/lib/social";
import { WALLETS, walletOptions } from "@/lib/wallet-list";

const nav = vi.hoisted(() => ({ path: "/", query: "" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path, useSearchParams: () => new URLSearchParams(nav.query) }));

const html = (el: ReactElement) => renderToStaticMarkup(el);
function page(path: string, Page: () => ReactElement, query = "") {
  Object.assign(nav, { path, query });
  return html(createElement(WalletProvider, null, createElement(Page)));
}
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
const PAGES: [string, () => ReactElement][] = [["/", HomePage], ["/router", RouterPage], ["/integrations", IntegrationsPage], ["/docs", DocsPage]];

describe("every page", () => {
  it.each(PAGES)("%s has the nav in order, no $TRIAGE outside the flywheel and contract address, no slang and no dead links", (path, Page) => {
    const out = page(path, Page);
    const primary = out.match(/<nav class="nav__links".*?<\/nav>/)![0];
    expect(text(primary).trim()).toBe("Home Router Integrations Docs Coming Soon");
    expect(out.indexOf("Connect Wallet", out.indexOf(primary))).toBeGreaterThan(0);
    // Only the docs' Triage Flywheel section and the official contract address name the token
    expect(out.replace(/<section id="flywheel".*?<\/section>/, "").replaceAll('<span class="ca__label">$TRIAGE · Robinhood Chain</span>', "")).not.toContain("$TRIAGE ");
    expect(text(out)).not.toMatch(/\bdevs?\b|playground/i);

    const routes = new Set(PAGES.map(([p]) => p));
    for (const [, href] of out.matchAll(/<a\b[^>]*? href="([^"]+)"/g)) {
      if (href.startsWith("#")) expect(out).toContain(`id="${href.slice(1)}"`);
      else if (href.startsWith("/")) expect(routes).toContain(href.split(/[?#]/)[0]);
      else expect(href).toMatch(/^https:\/\//);
    }
  });

  it("never uses the slang anywhere in the source", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
    expect(files.length).toBeGreaterThan(50);
    for (const f of files) expect(readFileSync(`src/${f}`, "utf8"), f).not.toMatch(/\bdevs\b/i);
  });
});

describe("/", () => {
  it("has the new tagline under the logo", () => {
    expect(page("/", HomePage)).toContain('<p class="welcome__tagline">Unified AI models in one key, smart routing built for developers</p>');
  });

  it("shows three cards, and only the first is a link", () => {
    const list = page("/", HomePage).match(/<ul class="hm-features__list">.*?<\/ul>/)![0];
    const cards = list.split("<li>").slice(1);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toContain('href="/router"');
    expect(text(cards[0])).toContain("Unified API / Smart Router Pick up to 10 models, route automatically, and combine them into one key. Open");
    [2, 3].forEach((n, i) => {
      expect(text(cards[i + 1])).toContain(`Phase ${n} Coming soon. Stay tuned.`);
      expect(cards[i + 1]).not.toContain("href");
    });
    expect(list).not.toContain("Wallet Shield");
  });
});

describe("/router", () => {
  const out = page("/router", RouterPage);
  it("is the key builder and nothing else", () => {
    for (const t of ["Smart Router · Unified API", "One Key. Your Stack.", "Pick up to 10 models. Route automatically. Plug in anywhere.", "What are you building?", "Pick your priorities", "Auto Route", "Preselected Stack"]) {
      expect(text(out)).toContain(t);
    }
    expect(out).not.toMatch(/MCP|x402|role="tab"/);
  });

  it("offers a free key above the builder's steps before anything is picked or connected", () => {
    const button = out.match(/<button[^>]*ig-free__btn[^>]*>[^<]*/)![0];
    expect(button).toContain("Create Free Unified Key ($0)");
    expect(button).not.toContain("disabled");
    expect(out.indexOf(button)).toBeLessThan(out.indexOf("What are you building?"));
  });
});

describe("/integrations", () => {
  it("covers every platform with something to copy, and links to the Router", () => {
    const out = page("/integrations", IntegrationsPage);
    for (const t of ["Plug Triage Into Anything.", "Drop one base URL and key into your favorite tools in 60 seconds.", "Need a key?", "Build one in Router"]) expect(text(out)).toContain(t);
    expect(out.match(/aria-label="Platform">.*?<\/div>/)![0].match(/role="tab"/g)).toHaveLength(5);
    expect(out.match(/aria-label="Coding tool">.*?<\/div>/)![0].match(/role="tab"/g)).toHaveLength(3);
    expect(out).not.toMatch(/MCP|x402|sandbox|simulated|preview/i);
    for (const p of PLATFORMS) {
      const code = p.steps.flatMap((s) => s.copy ?? []).map((c) => c.code).join("\n");
      expect(code, p.id).toContain(API_BASE_URL);
      expect(code, p.id).toContain("triage/auto");
      expect(code, p.id).not.toContain(".example");
    }
  });

  it("opens the tab in the address, and the first one for tabs that no longer exist", () => {
    expect(readTab("bots")).toBe("bots");
    for (const gone of [null, "api", "mcp", "x402", "preview"]) expect(readTab(gone)).toBe("cursor");
    expect(page("/integrations", IntegrationsPage, "tab=python")).toMatch(/aria-selected="true"[^>]*>Python</);
  });
});

describe("/docs", () => {
  it("opens with the Vision section, first in the page and the sidebar", () => {
    const out = page("/docs", DocsPage);
    expect(out.match(/<nav class="dc-nav".*?<\/nav>/)![0]).toMatch(/^<nav[^>]*><a href="#vision"[^>]*>Vision<\/a><a href="#how-it-works"/);
    expect([...out.matchAll(/<section id="([^"]+)"/g)].map((m) => m[1])).toEqual(["vision", "how-it-works", "api", "security", "payments", "flywheel", "legal", "community"]);
    const vision = out.match(/<section id="vision".*?<\/section>/)![0];
    expect(vision).toContain(">Vision</h2>");
    expect([...vision.matchAll(/<p>(.*?)<\/p>/g)].map((m) => m[1])).toEqual([
      "Triage is being built around a simple idea: developers should not have to juggle dozens of AI accounts, guess which model fits each task, or overpay for frontier models when a faster, cheaper one can do the job just as well.",
      "Our Smart Router and Unified API are the foundation of that vision. By bringing over 480 live AI models behind a single OpenAI-compatible key—with automatic ranking, failover routing, wallet-free free keys, and direct pay-per-key settlement in USDC on Base—we are building an access layer where every prompt goes to the right model at a transparent price.",
      "Routing is only the starting point. As teams and autonomous agents rely on AI across coding, trading, research, and production workflows, the longer-term vision extends into deeper reliability, model safety benchmarking, and seamless onchain settlement—so both human developers and autonomous software can discover, route, and pay for intelligence without friction or vendor lock-in.",
      "The bigger picture is a single, neutral routing layer for the AI economy: one key, live model selection, and transparent pay-as-you-go economics that put developers back in control of quality, speed, and cost.",
    ]);
  });

  it("has the Triage Flywheel section, word for word, and links to it in the sidebar", () => {
    const out = page("/docs", DocsPage);
    expect(out.match(/<nav class="dc-nav".*?<\/nav>/)![0]).toMatch(/<a href="#flywheel"[^>]*>Triage Flywheel<\/a>/);
    const flywheel = out.match(/<section id="flywheel".*?<\/section>/)![0];
    const plain = (markup: string) => markup.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
    const all = (tag: string) => [...flywheel.matchAll(new RegExp(`<${tag}(?: [^>]*)?>(.*?)</${tag}>`, "g"))].map((m) => plain(m[1]));
    expect(all("h2")).toEqual(["Triage Flywheel"]);
    expect(all("h3")).toEqual(["Tokenomics — 70 / 30 Platform Fee Split", "Ecosystem Activity Programs"]);
    expect(all("p")).toEqual([
      "Triage is designed so that real developer adoption directly strengthens the $TRIAGE ecosystem. Every paid unified API key generates verifiable platform routing revenue that feeds back into on-chain supply reduction and active product development, while ongoing community programs keep developers testing, steering the roadmap, and shipping alongside the core team.",
      "Every paid unified API key carries a transparent 10% Triage routing fee on top of exact upstream AI model costs. That platform fee is allocated across two dedicated tracks:",
    ]);
    expect(all("li")).toEqual([
      "70% Open-Market Buyback & Burn: Allocated directly to purchasing $TRIAGE on the open market and permanently removing it from circulation via on-chain burn transactions—tying platform growth and API demand directly to long-term supply reduction.",
      "30% Triage Treasury & Ecosystem Growth: Allocated to core routing infrastructure, continuous engineering, and funding the developer bounties and weekly community reward programs that drive new adoption.",
      "Weekly “Test Triage” Proof-of-Usage Contest: Every week, developers and community members can mint a $0 free unified key at triageai.ink, run a live routed prompt across 480+ models, and share verified output tagging @triage__1 to qualify for weekly $TRIAGE rewards—turning real hands-on testing into continuous organic discovery.",
      "Weekly Community Build Polls: Each week on X, users and developers vote directly on the next integration guide, router filter, or workflow enhancement to prioritize, keeping our roadmap transparent, responsive, and aligned with real production demand.",
      "Standing Feedback & Bug Bounties: Builders who surface verified routing bugs, edge cases, or practical product upgrades that ship into production on github.com/triageai-ink/TRIAGE earn standing $TRIAGE rewards—incentivizing continuous quality hardening from the community.",
      "Weekly Shipping Reports: Every week, we publish a concise engineering recap covering the new features, refinements, and fixes shipped across GitHub and triageai.ink so holders and developers have a clear, public record of ongoing execution.",
    ]);
    expect(flywheel.match(/<ol/g)).toHaveLength(1);
    expect(text(out)).not.toMatch(/simulated|sandbox|not deployed/i);
  });

  it("has every section and the fee table", () => {
    const out = text(page("/docs", DocsPage));
    for (const t of ["How Triage Works", "480+ models", "API Reference", "POST /api/v1/chat/completions", "Security & Wallet Shield", "SHA-256", "Payments & Fees", "$8.80", "Terms of Service", "Privacy Policy", "Non-Custodial & Crypto Risk Disclaimer", "Community & Official Links"]) {
      expect(out).toContain(t);
    }
    expect(out).toContain("Subtotal, the key’s usage allowance $8.00 Routing fee (10%) $0.80 Total due (USDC on Base) $8.80");
    expect(out).not.toMatch(/\b488\b|\$10\b|\$25\b/);
  });
});

describe("official links", () => {
  const X_LINK = /<a class="social__link" href="https:\/\/x\.com\/triage__1" target="_blank" rel="noopener noreferrer"[^>]*>.*?<\/a>/g;
  const GITHUB_LINK = /<a class="social__link" href="https:\/\/github\.com\/triageai-ink\/TRIAGE" target="_blank" rel="noopener noreferrer"[^>]*><svg.*?<\/svg>GitHub<\/a>/g;

  it.each(PAGES)("%s has one footer with the logo, the X account, the GitHub repository and the contract address", (path, Page) => {
    const footers = page(path, Page).match(/<footer.*?<\/footer>/g)!;
    expect(footers).toHaveLength(1);
    expect(footers[0]).toContain('alt="TRIAGE"');
    expect(footers[0].match(/<a /g)).toHaveLength(3);
    expect(footers[0]).toContain(html(createElement(TokenAddress, { variant: "compact" })));
    expect(text(footers[0].match(X_LINK)![0]).trim()).toBe("@triage__1");
    expect(footers[0].match(GITHUB_LINK)).toHaveLength(1);
  });

  it("are in the docs, in a section the sidebar links to", () => {
    const out = page("/docs", DocsPage);
    expect(out.match(/<nav class="dc-nav".*?<\/nav>/)![0]).toContain('href="#community"');
    const community = out.match(/<section id="community".*?<\/section>/)![0];
    expect(community.match(X_LINK)).toHaveLength(1);
    expect(community.match(GITHUB_LINK)).toHaveLength(1);
  });

  it("show an optional account only once it is set", () => {
    expect(socialLinks().map((l) => l.id)).toEqual(["x", "github"]);
    expect(socialLinks({ ...SOCIAL, telegram: "", github: undefined }).map((l) => l.id)).toEqual(["x"]);
    const links = socialLinks({ ...SOCIAL, telegram: "https://t.me/example", github: "https://github.com/example" });
    const out = html(createElement(SocialLinks, { links }));
    expect(out.match(/<svg/g)).toHaveLength(3);
    expect(text(out).trim()).toBe("@triage__1 Telegram GitHub");
    expect(out).toContain('href="https://t.me/example"');
    expect(out).toContain('href="https://github.com/example"');
  });
});

describe("the official $TRIAGE contract address", () => {
  const CA = "0x0a5b0b1c83841a0dcc91a812b2aeb57472ab0a91";
  const EXPLORER = `href="https://robinhoodchain.blockscout.com/address/${CA}" target="_blank" rel="noopener noreferrer"`;

  it("is the live contract on Robinhood Chain", () => {
    expect(SOCIAL).toMatchObject({
      tokenContractAddress: CA,
      tokenChain: "Robinhood Chain",
      tokenExplorerUrl: `https://robinhoodchain.blockscout.com/address/${CA}`,
    });
  });

  it("is shortened on the home page, right under the cards", () => {
    const strip = html(createElement(TokenAddress));
    expect(text(strip).trim()).toBe("$TRIAGE · Robinhood Chain 0x0a5b…0a91 Copy Explorer ↗");
    expect(strip).toContain(EXPLORER);
    expect(page("/", HomePage)).toContain(`</ul></section>${strip}</main>`);
  });

  it("is written out in full in the docs' official links", () => {
    const full = html(createElement(TokenAddress, { variant: "full" }));
    expect(text(full)).toContain(` ${CA} `);
    expect(full).toContain(EXPLORER);
    expect(page("/docs", DocsPage).match(/<section id="community".*?<\/section>/)![0]).toContain(full);
  });
});

describe("Connect Wallet", () => {
  const connector = (id: string, name = id, icon?: string) => ({ id, uid: `u-${id}`, type: "injected", name, icon });
  const render = (options: ReturnType<typeof walletOptions>) => html(createElement(WalletList, { options, pendingKey: null, disabled: false, onConnect: () => {} }));
  const injected = connector("injected");

  it("lists all six wallets with a real logo and an install link when none is found", () => {
    const options = walletOptions([injected], undefined);
    expect(options.map((o) => o.name)).toEqual(["MetaMask", "Rabby", "Coinbase Wallet", "Phantom", "Rainbow", "Brave Wallet"]);
    const out = render(options);
    expect(out.match(/<svg/g)).toHaveLength(6);
    expect(out.match(/target="_blank" rel="noopener noreferrer"/g)).toHaveLength(6);
    expect(out).not.toContain("Detected");
  });

  it("puts announced (EIP-6963) wallets first with a Detected pill", () => {
    const options = walletOptions([injected, connector("app.phantom"), connector("com.other", "Other", "data:image/png;base64,AA")], {});
    expect(options.slice(0, 3).map((o) => [o.name, !!o.connector])).toEqual([["Phantom", true], ["Other", true], ["MetaMask", false]]);
    expect(options).toHaveLength(7);
    const out = render(options);
    expect(out.match(/Detected/g)).toHaveLength(2);
    expect(out).toContain('src="data:image/png;base64,AA"');
  });

  it("recognises wallets that only set window.ethereum, even when they claim to be MetaMask", () => {
    const first = (ethereum: object) => walletOptions([injected], ethereum)[0];
    expect(first({ isMetaMask: true })).toMatchObject({ name: "MetaMask", connector: injected });
    expect(first({ isMetaMask: true, isRabby: true })).toMatchObject({ name: "Rabby", connector: injected });
    expect(first({ isMetaMask: true, isBraveWallet: true }).name).toBe("Brave Wallet");
    expect(first({})).toMatchObject({ name: "Browser wallet", connector: injected });
  });

  it("gives every logo its own gradient ids", () => {
    const ids = Object.values(WALLET_LOGOS).flatMap((svg) => [...svg.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    expect(new Set(ids).size).toBe(ids.length);
    for (const w of WALLETS) expect(WALLET_LOGOS[w.id]).toMatch(/^<svg .*<\/svg>$/);
  });
});
