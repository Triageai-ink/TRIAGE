import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import PageHeader from "@/components/PageHeader";
import PageShell from "@/components/PageShell";
import SocialLinks from "@/components/SocialLinks";
import TokenAddress from "@/components/TokenAddress";
import DocsNav, { type DocsLink } from "@/components/docs/DocsNav";
import CodeBlock from "@/components/integrations/CodeBlock";
import { API_BASE_URL, EXAMPLE_MODEL, ROUTER_MODEL } from "@/lib/integrations";
import { REQUESTS_PER_MILLION, ROUTING_FEE_PERCENT, formatDollars, paymentQuote } from "@/lib/payments";
import { MAX_STACK } from "@/lib/smart-router";
import { SOCIAL } from "@/lib/social";
import { getCatalogue } from "@/server/models";

export const metadata: Metadata = {
  title: "Docs",
  description: "How Triage works, the API reference, security, payments and legal terms.",
};

/** Rendered per request, so the model count follows the live list. */
export const dynamic = "force-dynamic";

const SECTIONS: DocsLink[] = [
  { id: "vision", label: "Vision" },
  { id: "how-it-works", label: "How Triage Works" },
  { id: "api", label: "API Reference" },
  { id: "security", label: "Security & Wallet Shield" },
  { id: "payments", label: "Payments & Fees" },
  { id: "flywheel", label: "Triage Flywheel" },
  { id: "legal", label: "Legal" },
  { id: "community", label: "Community & Official Links" },
];

const REQUEST = `curl ${API_BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $TRIAGE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${ROUTER_MODEL}",
    "messages": [{"role": "user", "content": "Explain gas fees in one line."}]
  }'`;

const RESPONSE = `{
  "id": "chatcmpl-...",
  "object": "chat.completion",
  "model": "${EXAMPLE_MODEL}",
  "choices": [
    { "index": 0, "message": { "role": "assistant", "content": "..." }, "finish_reason": "stop" }
  ],
  "usage": { "prompt_tokens": 14, "completion_tokens": 22, "total_tokens": 36 },
  "triage": {
    "requested_model": "${ROUTER_MODEL}",
    "routed_model": "${EXAMPLE_MODEL}",
    "fallback": false,
    "reason": null
  }
}`;

const ERROR = `{
  "error": {
    "message": "This Triage API key has used its full allowance.",
    "type": "insufficient_quota",
    "param": null,
    "code": "spend_cap_reached"
  }
}`;

const MODEL_COUNT_FALLBACK = "480+";

/** How many models the live list has now, or a round number while it can't be read. */
async function ModelCount() {
  const { models, source } = await getCatalogue();
  return source === "openrouter" ? models.length.toLocaleString("en-US") : MODEL_COUNT_FALLBACK;
}

/** Two made-up models, to show how a key is priced. */
const EXAMPLE_PRICES = [3, 5];
const EXAMPLE_QUOTE = paymentQuote(EXAMPLE_PRICES.reduce((a, b) => a + b, 0));

const C = ({ children }: { children: ReactNode }) => <code className="ig-inline">{children}</code>;

function Section({ index, children }: { index: number; children: ReactNode }) {
  const { id, label } = SECTIONS[index];
  return (
    <section id={id} className="lb-panel dc-section" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>{label}</h2>
      {children}
    </section>
  );
}

function Rows({ head, rows }: { head: [string, string]; rows: [ReactNode, ReactNode][] }) {
  return (
    <table className="dc-table">
      <thead>
        <tr>
          <th scope="col">{head[0]}</th>
          <th scope="col">{head[1]}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([a, b], i) => (
          <tr key={i}>
            <td>{a}</td>
            <td>{b}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function DocsPage() {
  return (
    <PageShell label="Docs">
      <PageHeader eyebrow="Docs" title="Everything You Need to Build." subtitle="How routing works, the API, security, payments and terms, in one place." />
      <div className="dc">
        <DocsNav links={SECTIONS} />
        <div className="dc-body">
          <Section index={0}>
            <p>
              Triage is being built around a simple idea: developers should not have to juggle dozens of AI accounts,
              guess which model fits each task, or overpay for frontier models when a faster, cheaper one can do the
              job just as well.
            </p>
            <p>
              Our Smart Router and Unified API are the foundation of that vision. By bringing over 480 live AI models
              behind a single OpenAI-compatible key—with automatic ranking, failover routing, wallet-free free keys,
              and direct pay-per-key settlement in USDC on Base—we are building an access layer where every prompt
              goes to the right model at a transparent price.
            </p>
            <p>
              Routing is only the starting point. As teams and autonomous agents rely on AI across coding, trading,
              research, and production workflows, the longer-term vision extends into deeper reliability, model safety
              benchmarking, and seamless onchain settlement—so both human developers and autonomous software can
              discover, route, and pay for intelligence without friction or vendor lock-in.
            </p>
            <p>
              The bigger picture is a single, neutral routing layer for the AI economy: one key, live model selection,
              and transparent pay-as-you-go economics that put developers back in control of quality, speed, and cost.
            </p>
          </Section>

          <Section index={1}>
            <p>
              Triage gives you one API key for many AI models. You say what you’re building, and the Smart Router ranks{" "}
              <Suspense fallback={MODEL_COUNT_FALLBACK}>
                <ModelCount />
              </Suspense>{" "}
              models and sends each request to a good fit. Build a key on the <Link href="/router">Router page</Link>, then{" "}
              <Link href="/integrations">plug it into your app</Link>.
            </p>
            <h3>The ranker</h3>
            <p>
              Pick a job (Coding, Trading &amp; Crypto, Writing &amp; Research, Music &amp; Audio, Image, Video or AI Agents) or
              describe your own. Then add any priorities:
            </p>
            <ul>
              <li>
                <strong>Free Tier, Long Context</strong> and <strong>High-Quality Visuals</strong> remove models that don’t fit.
              </li>
              <li>
                <strong>Cheaper, Faster</strong> and <strong>Highest Quality</strong> change the order.
              </li>
            </ul>
            <h3>Two ways to route</h3>
            <ul>
              <li>
                <strong>Auto Route:</strong> Triage picks the best-ranked model for your saved job and priorities.
              </li>
              <li>
                <strong>Preselected Stack:</strong> you choose up to {MAX_STACK} models. Triage uses the best one in your stack for
                each prompt and never leaves the stack.
              </li>
            </ul>
            <p>You can change the models behind a key at any time. The key stays the same, so your app needs no update.</p>
            <h3>Automatic failover</h3>
            <p>
              If a model is busy, down or too slow, Triage moves to the next one in the same request. Asking for one model by name
              turns this off: only that model is tried. Free models are the exception: if one is unavailable, another free model
              answers. Every response says which model answered and why, and{" "}
              <a href="#strict-mode">strict mode</a> turns failover off completely.
            </p>
          </Section>

          <Section index={2}>
            <p>
              The API follows OpenAI’s format, so official OpenAI SDKs work once you change the base URL and key.
            </p>
            <CodeBlock title="Base URL" code={API_BASE_URL} copyLabel="base URL" />
            <h3>
              <C>POST /api/v1/chat/completions</C>
            </h3>
            <CodeBlock title="Request" code={REQUEST} copyLabel="request" />
            <CodeBlock title="Response" code={RESPONSE} copyLabel="response" />
            <h3>Models</h3>
            <Rows
              head={["Model", "What runs"]}
              rows={[
                [<C key="a">{ROUTER_MODEL}</C>, "The job, priorities or stack saved with your key. This is the default."],
                [<C key="b">{EXAMPLE_MODEL}</C>, <>Exactly that model. Every id is listed at <C>GET /api/v1/models</C>, with its <C>triage_tier</C>, <C>free_tier</C> and <C>job_tags</C>.</>],
              ]}
            />
            <h3>Request headers</h3>
            <Rows
              head={["Header", "Use"]}
              rows={[
                [<C key="a">Authorization</C>, <>Required. <C>Bearer trg_sk_...</C></>],
                [<C key="b">X-OpenRouter-Key</C>, "Optional. Runs the request on your own OpenRouter key (BYOK Zero-Log mode)."],
                [
                  <C key="c">X-Triage-Policy</C>,
                  <>Optional: <C>lowest-cost</C>, <C>balanced</C> or <C>max-security</C>. Only for keys saved without a job, priorities or models.</>,
                ],
                [<C key="d">X-Triage-Fallback</C>, <>Optional: <C>false</C> turns on strict mode, described below.</>],
              ]}
            />
            <h3>Response headers</h3>
            <Rows
              head={["Header", "Meaning"]}
              rows={[
                [<C key="r">X-Triage-Requested-Model</C>, "The model id you asked for."],
                [<C key="a">X-Triage-Model</C>, <>The model that answered. Also sent as <C>x-triage-routed-model</C>.</>],
                [<C key="f">X-Triage-Fallback</C>, <><C>true</C> if the model you asked for failed and a backup answered. <C>false</C> if it answered itself, or you asked for <C>auto</C>.</>],
                [<C key="w">X-Triage-Fallback-Reason</C>, <>Only sent with a fallback: why your model failed, e.g. <C>upstream_429_rate_limited</C>, <C>upstream_timeout</C> or <C>upstream_5xx</C>.</>],
                [<C key="b">x-triage-tier</C>, "How complex the prompt was judged to be."],
                [<C key="c">x-triage-savings-percent</C>, "Estimated saving against a top-tier model."],
                [<C key="d">x-ratelimit-remaining-requests</C>, "Requests this key has left in the current minute."],
              ]}
            />
            <p>
              The same routing details are in the <C>triage</C> object of every response body.
            </p>
            <h3 id="strict-mode">Strict mode</h3>
            <p>
              Send the header <C>X-Triage-Fallback: false</C>, or <C>{'"fallback": false'}</C> in the JSON body, and Triage never
              switches models. If the model fails, you get its error instead. With <C>auto</C>, only the first pick is tried.
            </p>
            <h3>Error codes</h3>
            <CodeBlock title="Error format" code={ERROR} copyLabel="error format" />
            <Rows
              head={["Status", "Code and what to do"]}
              rows={[
                ["400", <><C>invalid_request</C>: a field is missing or wrong. <C>secret_detected</C>: the prompt looks like it holds a seed phrase or private key.</>],
                ["401", <><C>invalid_api_key</C>: the key is missing, wrong or revoked. <C>byok_rejected</C>: OpenRouter refused your own key.</>],
                ["402", <><C>spend_cap_reached</C>: this key has used its full allowance. <C>free_key_only</C>: a free key asked for a paid model. <C>byok_no_credit</C>: your OpenRouter account is out of credit.</>],
                ["404", <><C>model_not_found</C>: check the id at <C>GET /api/v1/models</C>.</>],
                ["429", <><C>rate_limited</C>, <C>provider_rate_limited</C> or <C>daily_cap_reached</C>: wait for the <C>Retry-After</C> time if one is sent.</>],
                ["502–504", <><C>provider_unavailable</C>, <C>provider_timeout</C> or <C>live_unavailable</C>: try again in a minute.</>],
              ]}
            />
            <h3>Limits</h3>
            <p>
              60 requests a minute for each key and each IP address. With <C>stream: true</C> the answer uses OpenAI’s streaming
              format but arrives in one piece.
            </p>
          </Section>

          <Section index={3}>
            <h3>Wallet Shield</h3>
            <p>
              Before anything is sent to a model, Triage checks it for seed phrases and private keys (EVM, Bitcoin and Solana). If it
              finds one, the request is refused with <C>secret_detected</C> and goes no further. No filter catches everything, so
              never paste a wallet secret into any AI tool.
            </p>
            <h3>Your keys</h3>
            <ul>
              <li>Only a SHA-256 hash of each API key is stored. The full key is shown once, when you create it.</li>
              <li>Keys live in a private Supabase database, and each belongs to the wallet that made it. Only that wallet can list, edit or revoke it.</li>
              <li>Free keys need no wallet. One made without a wallet belongs to your browser, through a cookie that page scripts can’t read, and only that browser can manage it.</li>
              <li>Signing in uses a free message signature. It costs no gas and can’t move funds.</li>
            </ul>
            <h3>Your prompts</h3>
            <ul>
              <li>
                <strong>Zero prompt logging:</strong> Triage never stores prompts or answers. It keeps usage details only: the model,
                token counts, cost and status.
              </li>
              <li>
                <strong>BYOK Zero-Log mode:</strong> send your own OpenRouter key in <C>X-OpenRouter-Key</C> and no usage log is
                written either. Only the key’s request count and last-used time change. Your OpenRouter key is never saved.
              </li>
              <li>Prompts are passed to OpenRouter and the model’s provider to be answered, and their own policies apply there.</li>
            </ul>
          </Section>

          <Section index={4}>
            <ul>
              <li>
                <strong>Free models:</strong> $0. If every model on your key is free, there is nothing to pay and no wallet to connect.
              </li>
              <li>
                <strong>Paid models:</strong> pay once for each key, in USDC on Base, when you create it. The price is the
                per-1M-token prices of all the models in your stack added up, and it updates live as you change your picks. With
                Auto Route, it’s the Smart Router’s picks that are added up.
              </li>
              <li>
                <strong>Routing fee:</strong> {ROUTING_FEE_PERCENT}%, added on top and shown before you pay.
              </li>
            </ul>
            <table className="dc-table dc-table--num">
              <thead>
                <tr>
                  <th scope="col">Example key</th>
                  <th scope="col">Price</th>
                </tr>
              </thead>
              <tbody>
                {EXAMPLE_PRICES.map((p, i) => (
                  <tr key={p}>
                    <td>Model {"AB"[i]}, per 1M tokens</td>
                    <td>{formatDollars(p)}</td>
                  </tr>
                ))}
                <tr>
                  <td>Subtotal, the key’s usage allowance</td>
                  <td>{formatDollars(EXAMPLE_QUOTE.creditUsd)}</td>
                </tr>
                <tr>
                  <td>Routing fee ({ROUTING_FEE_PERCENT}%)</td>
                  <td>{formatDollars(EXAMPLE_QUOTE.feeUsd)}</td>
                </tr>
                <tr>
                  <td>Total due (USDC on Base)</td>
                  <td>{formatDollars(EXAMPLE_QUOTE.totalUsd)}</td>
                </tr>
              </tbody>
            </table>
            <p>
              A model’s price is the average of its input and output price. A model that charges per request is priced as{" "}
              {REQUESTS_PER_MILLION} requests. Triage works out the total again on the server and checks your payment on Base before
              it makes the key.
            </p>
            <p>Your wallet also pays Base’s network fee, usually well under a cent, in ETH.</p>
            <h3>Your wallet is the record</h3>
            <p>
              Each payment belongs to one API key. There is no Triage account balance to top up or share between keys. Reconnect the
              wallet you paid with on the <Link href="/router">Router page</Link> and your keys are listed there, each with its used
              and remaining allowance, e.g. “$0.00 / {formatDollars(EXAMPLE_QUOTE.creditUsd)} used”.
            </p>
            <h3>Key usage allowance</h3>
            <p>
              A paid key’s allowance is its models’ prices added up, without the routing fee. It can spend that much, and it doesn’t reset. Once it’s used up the key stops
              with <C>spend_cap_reached</C>; create a new key to carry on. A free key has no allowance to use up, but only runs free
              models. The allowance is checked before each request, so requests already running can go slightly past
              it.
            </p>
            <h3>Bring your own key</h3>
            <p>
              With <C>X-OpenRouter-Key</C>, OpenRouter bills your own account and nothing is taken from your key’s allowance. This also lets a free key run paid models.
            </p>
          </Section>

          <Section index={5}>
            <p>
              Triage is designed so that real developer adoption directly strengthens the $TRIAGE ecosystem. Every paid
              unified API key generates verifiable platform routing revenue that feeds back into on-chain supply reduction
              and active product development, while ongoing community programs keep developers testing, steering the
              roadmap, and shipping alongside the core team.
            </p>
            <h3>Tokenomics — 70 / 30 Platform Fee Split</h3>
            <p>
              Every paid unified API key carries a transparent {ROUTING_FEE_PERCENT}% Triage routing fee on top of exact
              upstream AI model costs. That platform fee is allocated across two dedicated tracks:
            </p>
            <div className="dc-split-bar" aria-hidden="true" />
            <ul className="dc-split">
              <li>
                <strong>
                  <span className="dc-split__share">70%</span> Open-Market Buyback &amp; Burn:
                </strong>{" "}
                Allocated directly to purchasing $TRIAGE on the open market and permanently removing it from circulation via
                on-chain burn transactions—tying platform growth and API demand directly to long-term supply reduction.
              </li>
              <li>
                <strong>
                  <span className="dc-split__share">30%</span> Triage Treasury &amp; Ecosystem Growth:
                </strong>{" "}
                Allocated to core routing infrastructure, continuous engineering, and funding the developer bounties and
                weekly community reward programs that drive new adoption.
              </li>
            </ul>
            <h3>Ecosystem Activity Programs</h3>
            <ol className="dc-programs">
              <li>
                <strong>Weekly “Test Triage” Proof-of-Usage Contest:</strong> Every week, developers and community members can
                mint a $0 free unified key at triageai.ink, run a live routed prompt across 480+ models, and share verified
                output tagging <a href={SOCIAL.x} target="_blank" rel="noopener noreferrer">{SOCIAL.xHandle}</a> to qualify for
                weekly $TRIAGE rewards—turning real hands-on testing into continuous organic discovery.
              </li>
              <li>
                <strong>Weekly Community Build Polls:</strong> Each week on X, users and developers vote directly on the next
                integration guide, router filter, or workflow enhancement to prioritize, keeping our roadmap transparent,
                responsive, and aligned with real production demand.
              </li>
              <li>
                <strong>Standing Feedback &amp; Bug Bounties:</strong> Builders who surface verified routing bugs, edge cases,
                or practical product upgrades that ship into production on{" "}
                <a href={SOCIAL.github} target="_blank" rel="noopener noreferrer">github.com/triageai-ink/TRIAGE</a> earn
                standing $TRIAGE rewards—incentivizing continuous quality hardening from the community.
              </li>
              <li>
                <strong>Weekly Shipping Reports:</strong> Every week, we publish a concise engineering recap covering the new
                features, refinements, and fixes shipped across GitHub and triageai.ink so holders and developers have a
                clear, public record of ongoing execution.
              </li>
            </ol>
          </Section>

          <Section index={6}>
            <p className="dc-date">Last updated December 23, 2026</p>
            <h3 id="terms">Terms of Service</h3>
            <ul>
              <li>By using Triage you agree to these terms. If you don’t agree, please don’t use it.</li>
              <li>You are responsible for your API keys, your wallet, what you send, and following the laws that apply to you.</li>
              <li>Don’t use Triage to break the law, harm others, attack or overload the service, or get around its limits.</li>
              <li>The model providers’ own terms also apply to the models you use.</li>
              <li>AI answers can be wrong. Check them before you rely on them.</li>
              <li>Triage is provided “as is”, without warranties. Models, prices and features can change, and the service may be interrupted.</li>
              <li>As far as the law allows, Triage isn’t liable for indirect losses, lost profits or lost crypto assets.</li>
              <li>We may suspend keys that break these terms.</li>
            </ul>
            <h3 id="privacy">Privacy Policy</h3>
            <ul>
              <li>
                <strong>What we store:</strong> your public wallet address; each key’s name, hash, settings and any description you
                wrote; usage details (model, token counts, cost, status, time); and payment records (amount and transaction hash).
              </li>
              <li>
                <strong>What we don’t store:</strong> prompts, answers, your own provider keys, seed phrases or private keys.
              </li>
              <li>
                <strong>Cookies and browser storage:</strong> one sign-in cookie that lasts seven days, a cookie that lasts up to 400
                days if you make a free key without a wallet, and small notes in your browser
                such as a payment in progress. No advertising trackers.
              </li>
              <li>
                <strong>IP addresses</strong> are used for a short time to limit abuse.
              </li>
              <li>
                <strong>Services we rely on:</strong> Vercel (hosting), Supabase (database), OpenRouter and model providers (answers),
                Google Fonts, and the Base network. Payments on Base are public and permanent.
              </li>
            </ul>
            <h3 id="risk">Non-Custodial &amp; Crypto Risk Disclaimer</h3>
            <ul>
              <li>Triage is non-custodial. It never holds your wallet, seed phrase or private keys and can’t move your funds.</li>
              <li>A payment buys AI usage for one API key. It isn’t a deposit, an investment or a token.</li>
              <li>Confirmed blockchain payments can’t be reversed. Check the amount, network and address before you approve.</li>
              <li>Crypto assets are volatile and you can lose everything. Smart contracts, wallets and networks can fail.</li>
              <li>Nothing from Triage or its models is financial, investment, legal or tax advice.</li>
            </ul>
          </Section>

          <Section index={7}>
            <p>Building with Triage? Follow us for updates and support.</p>
            <SocialLinks />
            <h3>Official Contract Address</h3>
            <TokenAddress variant="full" />
          </Section>
        </div>
      </div>
    </PageShell>
  );
}
