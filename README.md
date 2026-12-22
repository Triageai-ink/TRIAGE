# TRIAGE

Next-Generation Systems. A Next.js (App Router) + TypeScript site.

## Run

```bash
npm install
```

```bash
npm run dev
```

`npm run build` makes a production build; `npm run typecheck` runs the TypeScript checker.

## Routes

| Route | What it is |
| --- | --- |
| `/` | Landing: logo intro → welcome (ENTER) → main screen. The intro plays once per browser session; `/#welcome` and `/#main` link straight to a screen. |
| `/leaderboard` | Crypto Trap Leaderboard. Filters, search, sort and the open model live in the URL (`?category=&q=&sort=&dir=&model=`), so any view can be shared. |
| `/playground` | Smart Router Playground: starter prompts, policy / $TRIAGE discount / failover controls, routing-decision inspector and streamed response. All output is simulated in the browser (10 runs per session); `?model=<id>` from the leaderboard shows a comparison banner. |
| `/integrations`, `/token` | Placeholders. |

## Layout

- `src/app/globals.css`: the original design system (colours, Inter, nav, screens, ENTER button). Leave it as the source of truth.
- `src/styles/pages.css`, `src/styles/leaderboard.css`, `src/styles/router.css`: additions for inner pages, built on the same tokens.
- `src/types/triage.ts`: shared types (`LeaderboardModel`, `ComplexityTier`, `RoutingPolicy`, `RouteDecision`, `X402Quote`, `ScamTestSubmission`, …).
- `src/lib/mock-data.ts`: **sample data**. All scores, prices and latencies are placeholders; replace before launch.
- `src/lib/leaderboard.ts`: ranking, sorting, URL params and formatting.
- `src/components/leaderboard/`: header & freshness badge, filter bar, sortable table, detail drawer.
- `src/lib/router-sim.ts`: **simulated** Smart Router (classification, model selection, cost, latency, failover). Takes a `RouterSimulateRequest` and returns a `RouteDecision`, the shapes `POST /api/v1/router/simulate` will use in Step 6.
- `src/lib/router-mock.ts`: starter prompts and sample responses.
- `src/components/router/`: playground header, comparison banner, composer, routing controls, decision inspector, streaming output, and the run/quota hooks.
- `src/components/SiteNav.tsx`, `PageShell.tsx`, `Landing.tsx`: shared nav, inner-page frame, landing page.
- `public/assets/img/`: logo mark, wordmark, main background.
