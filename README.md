# TRIAGE

Next-Generation Systems. A Next.js (App Router) + TypeScript site.

## Run

```bash
npm install
```

```bash
npm run dev
```

`npm test` runs the automated tests (no network or keys needed). `npm run test:e2e` builds the site and tests it in Chromium (run `npx playwright install chromium` once first). `npm run build` makes a production build; `npm run typecheck` runs the TypeScript checker.

## Routes

| Route | What it is |
| --- | --- |
| `/` | Landing: logo intro → welcome (ENTER) → main screen. The intro plays once per browser session; `/#welcome` and `/#main` link straight to a screen. |
| `/leaderboard` | *Off by default, see [Launch switches](#launch-switches).* Crypto Trap Leaderboard. Filters, search, sort and the open model live in the URL (`?category=&q=&sort=&dir=&model=`), so any view can be shared. |
| `/router` | Smart Router: a three-step builder that ranks live models for a job and saves up to 10 of them behind one API key, with an automatic cost summary and [USDC checkout](#payments) for paid models, plus the saved keys. Free keys need no wallet; paid ones need a [signed-in wallet](#wallet-sign-in). |
| `/integrations` | Copy-paste setup guides, tabs synced to `?tab=`: Cursor and AI editors, Python, TypeScript, Telegram and trading bots, cURL, and a preview of the MCP config builder and x402 inspector. MCP and x402 traces are still simulated. |
| `/docs` | How Triage works, API reference, security, payments and fees, and legal. The legal text is a draft; have a lawyer review it. |
| `/playground` | Redirects to `/router`. The old playground code is still in `src/components/router/`, but no page links to it. |
| `/token` | *Off by default, see [Launch switches](#launch-switches).* $TRIAGE token page: wallet status and discount tier (25% Starter, 30% Builder, 35% Scale), a savings calculator that works without a wallet, and a scam-test submission form with a Submissions & Rewards table and simulated claims. Balances, thresholds, submissions and claims are sandbox data. |

## Launch switches

Both are off unless set to `true`, in `.env.local` or your host's settings. They're read when the site is built, so rebuild or redeploy after changing one. The code is in `src/lib/features.ts`.

| Variable | While it's off |
| --- | --- |
| `NEXT_PUBLIC_ENABLE_LEADERBOARD` | No links to the leaderboard, `/leaderboard` redirects to `/`, and `/api/v1/leaderboard` answers 404. |
| `NEXT_PUBLIC_ENABLE_PHASE2_TOKEN` | No $TRIAGE mentions, discounts or demo wallet, x402 quotes are USDC only, and `/token` redirects to `/`. `/api/v1/token/*`, `/api/v1/bounties/*` and `/api/v1/x402/*` answer 404. The nav shows a "Coming Soon" teaser instead. |

## Wallet sign-in

Every page can be browsed freely. Free keys can be made and managed without a wallet. Paid keys need a signed-in one: connect one, then sign a free message. No gas, no third-party keys.

| Route | What it does |
| --- | --- |
| `GET /api/v1/auth/nonce` | `{ nonce, expiresAt }`. Signed by the server, works once, for five minutes. |
| `POST /api/v1/auth/verify` | `{ message, signature }`: an EIP-4361 message for this site signed with `personal_sign`. Sets the session cookie (HttpOnly, Secure, SameSite=Lax, 7 days). |
| `GET /api/v1/auth/session` | `{ authenticated, address }` |
| `POST /api/v1/auth/logout` | Clears the cookie. |

- `/api/v1/router/simulate` and `/api/v1/router/execute` answer 401 `wallet_required` without a session (`requireWallet` in `src/server/auth.ts`), and so does `POST /api/v1/keys` for paid models.
- A free key made without a session belongs to the browser: a signed `triage_browser` cookie (HttpOnly, Secure, SameSite=Lax, 400 days) holds a random id, saved as `anon_…` in `owner_wallet`. A signed-in wallet also sees the browser's free keys, but they don't move to it. Losing the cookie, or changing the signing secret, leaves these keys working but unmanageable.
- `/api/v1/chat/completions` takes API keys, not cookies.
- Sessions are signed with `AUTH_SESSION_SECRET`, or `SUPABASE_SERVICE_ROLE_KEY` if that's blank. With neither, a public default is used, which is only fit for local development.
- Only ordinary wallet accounts can sign in. Smart-contract wallets (ERC-1271) would need an RPC call to check.
- Nonces are single-use across server instances only with Redis set up (see [Limits](#limits)).

## Live AI

Everything works without a key: live requests then get a sandbox reply. To turn on real answers, copy `.env.example` to `.env.local` (or set it in your host's settings) and fill in `OPENROUTER_API_KEY`.

| Route | What it does |
| --- | --- |
| `GET /api/v1/models` | Every model Triage can route to, with provider, pricing, context length and a `fast` or `reasoning` `tier`, plus `triage_tier` (`flagship`, `strong`, `solid` or `basic`, from benchmark results), `free_tier` and `job_tags`. `source` is `triage-router`, or `built-in` for the fallback list with sample prices. Filters: `?search=`, `?provider=`, `?tier=`. Cached for an hour; falls back to the last good list, then to the built-in models. |
| `POST /api/v1/router/recommend` | `{ job, customPrompt?, filters? }` → `{ rankedModels, preselectedModelIds, … }`. Ranks the live catalogue for a job (`coding`, `trading`, `writing`, `music`, `image`, `video`, `agents`, or `custom` with a `customPrompt`). `free`, `long_context` and `high_quality_visuals` remove models that don't fit; `cheaper`, `faster` and `highest_quality` change the order. No wallet needed, and no model is called. |
| `POST /api/v1/router/execute` | `{ prompt, mode: "auto" \| "manual", model?, byokKey?, byokProvider?, policyId? }` → `{ reply, modelUsed, fallbackUsed, note?, routeDecision, live }`. Blocks wallet secrets, picks a model, and moves to a backup if one fails. If the server's key is out of credit, a free model answers and `note` says so; a user's own key never falls back that way. |
| `POST /api/v1/chat/completions` | The OpenAI-compatible gateway, see [Triage API keys](#triage-api-keys). |
| `GET /api/v1/health` | `{ ok: true, liveAiConfigured, databaseConfigured }`. Says whether the server has an OpenRouter key and Supabase settings, never what they are. |

- `src/server/secret-shield.ts`: refuses prompts that look like they contain a seed phrase or private key (EVM, Bitcoin, Solana, extended keys and labelled secrets). A 64-hex transaction hash or checksum is allowed when the words next to it say what it is. `/router/simulate` uses it as well. Call it in any new route that sends text to an AI provider or publishes it. Scam-test submissions use it too, because they're listed publicly.
- `src/server/models.ts`: the live catalogue, the names used to call each leaderboard model (`MODEL_NAMES`), and the free models to prefer when credit runs out (`PREFERRED_FREE`).
- `src/server/gateway.ts`: model choice and cost for `/chat/completions`. `src/server/supabase.ts`: the Supabase REST client.
- `src/server/live-router.ts`, `src/server/providers.ts`: picking, calling and failing over between models. A user's own key and prompt are never stored or logged.

### Triage API keys

One `trg_sk_...` key, created on `/router`, works with any OpenAI SDK at `https://triage-two-eta.vercel.app/api/v1`.

- **Model**: `triage/auto`, `auto` or none uses what is saved with the key. Any OpenRouter id runs exactly that model, with no backup, unless it ends in `:free`.
- **Free models**: a `:free` id, or any request on a free key, moves on to other free models if one is busy, down, retired or silent for 8 seconds: up to 6 more, the last being `openrouter/free`, within 25 seconds in total. This also goes beyond a free key's own stack. The model that answered is in `model`, `X-Triage-Model` and the usage log.
- **Auto Route** keys (`routingMode: "auto"`) pick from the whole catalogue using the key's saved job and priorities. If the server's OpenRouter credit runs out, a free model answers.
- **Preselected Stack** keys (`routingMode: "preselected"`, 1 to 10 `selectedModels`) only ever use those models (except on a free key): the best one for the prompt first, then the next if it fails.
- **`X-Triage-Policy`** (`lowest-cost | balanced | max-security`) only applies to keys saved without a job, priorities or models.
- **Managing keys** (own keys only): `POST /api/v1/keys` takes `name` (optional, named after the job if left out), `txHash` (paid models only, see [Payments](#payments)), `job`, `customPrompt`, `filters`, `routingMode` and `selectedModels`; `PATCH /api/v1/keys/:id` changes the models behind a key without changing the key.
- **Images and audio**: `modalities`, `audio` and `image_config` are passed on to models that support them. Models that OpenRouter only serves through its separate image or video APIs can't be used.
- **Zero-Log mode**: with an `X-OpenRouter-Key` header the request runs on the user's own OpenRouter key. No usage log is written and nothing is added to the key's spend; only its request count and last-used time change.
- **Limits**: 60 requests a minute per key and per IP address, and the site-wide daily cap below. On the server's key, answers stop at 4,096 tokens and messages at 200,000 characters.
- **Spend cap**: a lifetime total that the server sets to the price of the key's models. `0` is a free key that only runs free models on the server's key (402 `free_key_only` otherwise). It is checked before each request, so requests already running can take a key slightly past it.
- **Streaming**: `stream: true` works, but the answer arrives in one piece.
- **Errors** use OpenAI's format: 401 missing, invalid or revoked key; 402 spend cap reached; 400 `secret_detected`.

Keys and usage metadata are saved in Supabase (`triage_api_keys`, `triage_usage_logs`) when `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set, and in server memory otherwise. Prompts and answers are never saved. Each key belongs to the wallet in its `owner_wallet` column, and only that wallet can list, edit or revoke it. **Run `supabase/migrations/20261223000000_api_key_owner_wallet.sql` in Supabase's SQL editor before deploying**; without the column, `/api/v1/keys` answers 503. Keys made before it keep working but have no owner, so they can't be managed on the site. A new setup also needs `supabase/migrations/20261223120000_api_key_model_stack.sql`, which adds the job, priorities and model columns.

### Limits

- **Per IP address** (`src/proxy.ts`): 10 requests a minute to `POST /api/v1/router/execute`, 60 a minute to `POST /api/v1/router/simulate`, 60 a minute to `POST /api/v1/chat/completions`, 60 a minute to `POST /api/v1/router/recommend`, and 60 a minute to all other `/api/v1` routes together. Every answer has `X-RateLimit-Limit` and `X-RateLimit-Remaining` headers. Beyond that the answer is HTTP 429 with a `Retry-After` header.
- **Free keys without a wallet** (`ANONYMOUS_KEY_LIMIT` in `src/app/api/v1/keys/route.ts`): 10 a day per IP address, and 5 active per browser.
- **Site-wide** (`src/server/daily-cap.ts`): `DAILY_LIVE_REQUEST_CAP` requests a day on the server's key (default 200, resets at midnight UTC, `0` turns them off). Requests with a user's own key don't count. One request can try up to three models if the first ones fail, plus three free ones if credit runs out; a Preselected Stack key can try each model in its stack, and a free-model request up to seven free ones.

**Before going public on Vercel:**

1. Add an Upstash Redis store from Vercel's marketplace. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`, and the counts are then shared. Without it each server instance counts on its own in memory, so the real limits can be several times higher and restart from zero with each new instance.
2. Set a credit limit on the key at OpenRouter as a backstop.

## Payments

Users pay per key; there is no account balance. A key costs the per-1M-token prices of the models in its stack added up (Smart Router's picks in Auto Route), plus a 10% routing fee, paid once in USDC on Base from the user's own wallet: a $3 and a $5 model make $8.00 + $0.80 = $8.80. The subtotal becomes the key's `spend_cap_usd`. A model's price is the average of its input and output price; one that charges per request counts as 50 requests. Free-only stacks cost $0 and get a cap of 0.

- Set `NEXT_PUBLIC_TREASURY_WALLET` to turn checkout on, then redeploy. While it's blank, only free keys can be made: the page disables paid ones and `POST /api/v1/keys` answers 503 `payments_not_configured`.
- `POST /api/v1/keys` works out the price itself. For paid models without a `txHash` it answers 402 `payment_required` with the `quote`. With one, it reads the transaction on Base and only makes the key if the signed-in wallet sent at least the total in USDC to the treasury. Each transaction makes one key.
- The payment is saved in `triage_payments` before the key is made. If making the key then fails, sending the same `txHash` again finishes it.
- If something fails after paying, the payment is kept in the browser and used on the next try, so nobody pays twice.
- **Before turning on paid keys**, run `supabase/migrations/20261223180000_payments.sql` and then `supabase/migrations/20261223210000_dynamic_key_prices.sql` in Supabase's SQL editor. The first adds the unique index that stops one payment being used twice; the second lets amounts have six decimals and lets a payment be saved before its key.
- The spend cap is checked before each request, and any model can be asked for by name, so requests that run together can take a key past its cap. `DAILY_LIVE_REQUEST_CAP` and your OpenRouter credit limit are the backstops.

## Layout

- `src/app/globals.css`: the original design system (colours, Inter, nav, screens, ENTER button). Leave it as the source of truth.
- `src/styles/pages.css`, `src/styles/leaderboard.css`, `src/styles/router.css`, `src/styles/integrations.css`, `src/styles/wallet.css`, `src/styles/token.css`, `src/styles/home.css`, `src/styles/docs.css`: additions for inner pages, built on the same tokens.
- `src/types/triage.ts`: shared types (`LeaderboardModel`, `ComplexityTier`, `RoutingPolicy`, `RouteDecision`, `X402Quote`, `ScamTestSubmission`, …).
- `src/lib/mock-data.ts`: **sample data**. All scores, prices and latencies are placeholders; replace before launch.
- `src/lib/leaderboard.ts`: ranking, sorting, URL params and formatting.
- `src/components/leaderboard/`: header & freshness badge, filter bar, sortable table, detail drawer.
- `src/lib/router-sim.ts`: **simulated** Smart Router (classification, model selection, cost, latency, failover). Takes a `RouterSimulateRequest` and returns a `RouteDecision`, the shapes `POST /api/v1/router/simulate` will use in Step 6.
- `src/lib/router-mock.ts`: starter prompts and sample responses.
- `src/lib/integrations.ts`: the API host (there is no MCP server yet, so configs show a stand-in name for its address), quickstart snippets, MCP config builder, MCP tool list, and the zod schema for new API keys.
- `src/lib/x402.ts`: **simulated** x402 flow on Base (`eip155:8453`): `X402Quote`, the base64 `PAYMENT-REQUIRED` / `PAYMENT-SIGNATURE` / `PAYMENT-RESPONSE` payloads and the EIP-3009 typed data. Names stand in for addresses that don't exist yet, and the $TRIAGE price is a placeholder.
- `src/lib/wallet.ts`: wagmi + viem config for Base (`eip155:8453`) and Ethereum. Browser wallets (MetaMask, Coinbase Wallet, Rabby…) are found via EIP-6963, with an injected fallback; no WalletConnect, so no projectId. Also wallet error messages for people.
- `src/lib/demo-wallet.ts`: the **Demo Wallet** connector, a simulated public address for trying the token page without an extension. Only there while Phase 2 is on. No keys, no signing, so it can't sign in.
- `src/components/home/`: the home main screen's three cards and, while Phase 2 is on, the $TRIAGE launch strip. Flip `LAUNCH_STATUS` in `src/lib/token.ts` to `isLive: true` with the `contractAddress` at launch, and the strip switches to "Triage is Live" with a copyable address.
- `src/lib/token.ts`: **placeholder** $TRIAGE tiers, simulated balances, the savings calculator and the zod schema for scam-test submissions.
- `src/components/wallet/`: app-wide wallet provider and signed-in session, the nav Connect Wallet button and its menu, and the connect-and-verify dialog.
- `src/components/token/`: wallet status card, savings calculator, scam-test form and submissions table.
- `src/lib/smart-router.ts`, `src/server/ranker.ts`, `src/server/key-stack.ts`: jobs, priorities and key-stack rules; ranking the live catalogue; checking a stack before it is saved.
- `src/components/integrations/`: key builder, checkout summary, ranked models and saved keys (used on `/router`); platform guides, MCP config, quote inspector, handshake trace, copy button and code block (used on `/integrations`).
- `src/lib/platforms.ts`: the setup guides. `src/lib/payments.ts`: key prices, fee and payment rules. `src/server/key-price.ts`: pricing a key from the live catalogue. `src/lib/usdc-checkout.ts`: the browser side of checkout. `src/server/usdc.ts`: checking a payment on Base.
- `src/lib/wallet-list.ts`, `src/components/wallet/wallet-logos.ts`: the wallets in the connect dialog, their install links and logos (from RainbowKit, MIT).
- `src/components/router/`: the old playground, not linked from any page.
- `src/components/SiteNav.tsx`, `PageShell.tsx`, `Landing.tsx`: shared nav, inner-page frame, landing page.
- `public/assets/img/`: logo mark, wordmark, main background.
