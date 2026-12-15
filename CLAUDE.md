# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Purpose

Kanban mAIster — an open-source Kanban analytics dashboard for Jira (Flow & Quality KPIs per squad).
**Public repository**: never commit real Jira data, client/employer names, real team names or figures
measured on a real project — use the demo squads and generic examples.

Two modes, decided server-side by `getMode()` (`src/lib/data-source/index.ts`):

- **It must stay valid over time**: nothing may depend on a hardcoded date. The demo window is
  relative to today (`demoDataSince`), and `generator.test.ts` replays the generator at several future
  dates (3, 6, 12, 24 months) to prove every period still has data.
- **Demo (default)**: no `JIRA_*` → the snapshot is generated in memory by `src/lib/mock/generator.ts`
  (deterministic, 5 squads, five quarters). It is the showcase mode: it **must keep working with no
  environment variable at all** (e2e `demo-zero-config.spec.ts`, CI runs with no env).
- **Live**: the four required `JIRA_*` set → Jira Cloud data (tickets, status transitions, sprints,
  comments), cached, KPIs computed in memory. There is **no database**.

The generator must keep producing the same shapes as the Jira mapping (`KanbanTicket`,
`StatusTransition`, `SprintInfo`) and only statuses known to `status-map.ts` (a test checks it).

## Audience — write for a junior dev

The repo owner reads every answer as a **junior developer**, in **French**, informal register. Assume
the concept is *not* already known; the code is not self-explanatory to them.

- **Explain the mechanism, not just the fix.** "Le cron était neutralisé par le TTL" means nothing on
  its own — say what a TTL is here, who expires the cache entry, and who ends up paying the fetch.
- **Never drop a term without unpacking it**: Data Cache, watermark, delta/incremental sync, RSC
  payload, single-flight, `revalidateTag`, scoped token, upsert… one short clause of plain French is enough.
- **Show the evidence**: real commands, `file.ts:line`, actual output. Not "j'ai vérifié" — the output.
- **State tradeoffs honestly, including what a choice costs.** No complaisance: if a request does not
  make sense in this architecture, say so and explain why, rather than building it anyway.
- **Flag when a claim is unverified** rather than presenting it with confidence it has not earned.

## Commands

- `npm run dev` — dev server on **port 3001**
- `npm run build` / `npm start` — production build / serve
- `npm run lint` — Oxlint with `--type-aware` (rules read from `.oxlintrc.json`; must stay clean — warnings
  are tolerated, errors fail CI). The type-aware rules run through `oxlint-tsgolint`, which does not cap the
  TypeScript version (the old ESLint setup did, via `typescript-eslint`). Oxlint honours
  `// eslint-disable-next-line <rule>` comments, so keep rule names valid: an unknown name masks nothing.
- `npx tsc --noEmit` — typecheck
- `npm test` — run all Vitest suites once; `npm run test:watch` to watch
- Run one test file: `npx vitest run src/lib/kpi.test.ts`
- Run one test by name: `npx vitest run -t "calcLeadTime"`

## Environment

Nothing is required (demo mode). Live mode needs Jira REST credentials at runtime (the Rovo/Atlassian MCP connector is only available
inside Claude Code, never in the deployed app). Required: `JIRA_BASE_URL`, `JIRA_EMAIL`,
`JIRA_API_TOKEN`, `JIRA_PROJECT_KEY`. `JIRA_DATA_SINCE` (default: rolling, first day of the quarter four quarters back — `src/lib/data-since.ts`) is the date from
which the snapshot is **complete**: it builds the default JQL *and* gates the previous-period
comparison on the cards — move the two together. **With a scoped token, `JIRA_BASE_URL` must be the Atlassian
gateway** (`https://api.atlassian.com/ex/jira/<cloudId>`): scoped tokens are not accepted on the site
URL (`https://<site>.atlassian.net`) — Jira then answers
`/search/jql` **anonymously with `200 {"issues":[]}`** instead of 401. Consequence: `JIRA_BASE_URL` is
not browsable, so the ticket links need their own optional **`JIRA_SITE_URL`** (`https://<org>.atlassian.net`)
— unset → no link, no crash. **No login**: the app is a
public showcase (owner decision 2026-12-15) — no middleware, no password; do not reintroduce one.
`CRON_SECRET` guards the refresh cron (live production without it → 503). Field IDs default to common
Jira Cloud values (Team `customfield_10001`, Sprint `customfield_10020`, Story Points
`customfield_10034`, Epic Link `customfield_10014`); override via `JIRA_*` env. `JIRA_TEAMS` (optional)
is the squad allow-list. See `.env.example` and the connection guide `docs/connexion-jira.md`.

## Architecture

Data flows **Jira REST → snapshot (cached) → pure KPI functions → server actions → pages → client charts**.

`docs/architecture.md` walks that flow layer by layer (Mermaid diagrams, `file.ts:line` refs) — the
plumbing narrative for onboarding. This file stays the invariants list; keep the two in sync when a
layer moves.

Le détail de chaque fichier (arborescence annotée) est dans `docs/architecture.md`, annexe « Arborescence annotée ».

## Key behaviors & invariants

- **Canonical pipeline** (KPI/rejection logic depends on it): Backlog → In Progress → Review →
  IT Testing → QA Testing → Business Testing → Ready for Release → Done. Real-world statuses
  (Testing IT/QA, In Review, Owner validation, Ready for release, CANCELED, …) are mapped in
  `status-map.ts`. Edit the mapping there only — it is the single source (no duplicated tables).
- **Two workflows, one table**: a project migrated by Jira onto a new status schema (on
  **2026-06-10** in the supported case, in one batch) keeps its history in the old names. Anything before that date uses the legacy statuses (VALIDATED, Resolved,
  PENDING LIVE, Testing_BU, QUOTED, …), aliased in the same table. Their indexes come from the
  migration Jira itself played (the 2026-06-10 `fromString → toString` pairs), cross-checked against
  the real transition graph — `VALIDATED` lies: it is *ready-to-start* (0). **`Resolved` sits at
  index 6** (owner decision 2026-07-22: it reads as "done") with two guards: `isTerminalDone` stays
  `=== 7` so Resolved is never a real delivery for lead/cycle/epics/FTR, and its backflows are
  excluded from the rejection counts via `isIgnoredRejectionOrigin` (name-based) — at index 6 the
  NORMAL legacy path `Resolved→Testing_BU` (6→4, the most common legacy path)
  would otherwise read as a backflow and bury the real late rejections. An unmapped status scores `-1`
  and `calcBackflow` **drops it silently**, so when a new status appears, add it here or the
  rejections vanish with no error (that is how `TESTING_IT` — underscore spelling —
  went missing on a real project; it is aliased at 3 now).
- **No DB**: the only persistence is the Next.js Data Cache (`unstable_cache`, tag `jira-snapshot`);
  the daily cron `revalidateTag(..., "max")`. A cache miss just refetches Jira. Never reintroduce a
  file/DB store. A Data Cache entry is capped at **2MB** and the raw snapshot is ~3MB, so it is
  stored gzipped (`snapshot-codec.ts`) — an oversized entry fails the write and nothing gets cached.
- **The cron is the only cache writer**: the snapshot entry has `revalidate: false` and is refreshed
  only by the daily cron. Do not reintroduce a time-based TTL — it would hand the ~20s full Jira fetch
  to whichever page request lands after each expiry, all day long, which is exactly what the cron is
  there to avoid. Consequence: a silently failing cron would serve stale data indefinitely, so its
  failures must stay loud (the route returns 500) **and** the "Live Jira Data" badge shows the
  snapshot time — that badge is the only on-screen signal that the data has stopped moving, so keep
  it wired. It lives **once**, bottom-left of the sidebar (`components/layout/freshness-badge.tsx`,
  fed by `getFetchedAt()` in the app layout), not per chart: the snapshot time is identical for every
  KPI, so repeating it on each card was noise. Do not hand `dataAsOf` back to `getFlowData`/
  `getQualityData` — they no longer carry it.
- **Full refetch, no delta**: the cron refetches the whole window (~2000 issues, ~20s). An incremental
  `updated >= <watermark>` sync needs a durable store to merge into and to
  hold the watermark; the Data Cache is evictable and cleared on deploy, so a delta there would silently
  degrade to a full sync and buy nothing a user can feel.
- **Budget tab is demo-only**: Jira carries no financial data and there is no store, so in live mode
  `getBilledDays`/`getPlannedRates` answer `[]`, `SidebarNav` hides the link and `/budget` redirects to
  `/dashboard`. Do not reintroduce a JSON store or an admin page to feed it. Demo figures come from
  `lib/mock/financial.ts` (seeded per squad × month/week, window `demoDataSince(now)` → today, planned
  budget to the end of the year); computations are pure in `lib/financial/budget.ts` (prorated on working
  days, planned clipped to the last billed day, comparison gated on `dataSince` like the other cards).
- **No silent fallback**: if Jira fails, throw — `src/app/error.tsx` renders it; details stay server-side.
  `fetchSnapshot` also throws on **0 issues**, since that is how bad credentials surface (see Environment).

Les autres invariants valent par zone de code et ne se chargent que lorsque Claude touche ces fichiers :

- `.claude/rules/kpi.md` : rejets, périmètre, périodes, médianes, bugs et défauts (calculs KPI et leurs graphiques) ;
- `.claude/rules/ui-graphiques.md` : couleurs d'équipe, indicateurs, thème (composants, `globals.css`).

## Conventions

- **TDD**: pure logic lives in `src/lib/*.ts` with a colocated `*.test.ts`; write the test first.
  Business logic must stay out of `actions/` and components so it stays unit-testable.
- i18n: every UI string goes through `t()` with a `TranslationKey`; add EN + FR together.
- After any structural change, update this CLAUDE.md in the same turn.
- Discovery of new Jira fields/statuses is done via the Rovo/Atlassian MCP tools inside Claude Code,
  then encoded into `config.ts` / `status-map.ts` defaults.
- **Git flow**: `main` + short-lived feature branches, nothing else (the `preprod` integration branch
  was deleted on 2026-07-15). Branch from an up-to-date `origin/main`, land via PR. Never commit
  straight to `main`, and pushing stays an explicit decision by the owner.