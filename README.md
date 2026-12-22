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
| `/playground` | Placeholder. Reads `?model=<id>` from the leaderboard's "Test in Playground" button. |
| `/integrations`, `/token` | Placeholders. |

## Layout

- `src/app/globals.css`: the original design system (colours, Inter, nav, screens, ENTER button). Leave it as the source of truth.
- `src/styles/pages.css`, `src/styles/leaderboard.css`: additions for inner pages, built on the same tokens.
- `src/types/triage.ts`: shared types (`LeaderboardModel`, `ComplexityTier`, `RoutingPolicy`, `RouteDecision`, `X402Quote`, `ScamTestSubmission`, …).
- `src/lib/mock-data.ts`: **sample data**. All scores, prices and latencies are placeholders; replace before launch.
- `src/lib/leaderboard.ts`: ranking, sorting, URL params and formatting.
- `src/components/leaderboard/`: header & freshness badge, filter bar, sortable table, detail drawer.
- `src/components/SiteNav.tsx`, `PageShell.tsx`, `Landing.tsx`: shared nav, inner-page frame, landing page.
- `public/assets/img/`: logo mark, wordmark, main background.
