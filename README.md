# Kanban mAIster

A **Kanban analytics dashboard for Jira**: flow (lead time, cycle time, velocity, spillover, epics) and
quality (First Time Right, rejection origins, bugs/defects) KPIs per squad — built with Next.js 16.

It runs in two modes:

| Mode | When | Data |
|---|---|---|
| **Demo** (default) | No `JIRA_*` variables | A generated project: 5 squads, ~1,500 tickets over five quarters, sprints, epics, bugs, blocks and rejections. Deterministic, zero configuration |
| **Live** | `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT_KEY` set | Your **Jira Cloud** project, cached and refreshed daily |

## Features

| Tab | What it shows |
|---|---|
| **Flux** | Lead / cycle time (medians), velocity & spillover per sprint, epics done; time spent per status; lead/cycle trends per squad; cumulative epics |
| **Qualité** | First Time Right (volume & story points), rejections by squad and by origin phase (In review / Test IT / Test QA / Validation BU / Release), per-ticket rejection detail with the Jira comments around it, bugs & defects opened vs closed |
| **Périodes** | Current / previous sprint, the last four quarters, the year, or a custom range — kept in the URL. Every KPI card compares to the previous period, when the data covers it |
| **Axe** | Date (default) or Sprint, for the charts over time |

Also: FR/EN, light/dark theme, an optional shared password (`APP_PASSWORD`).

## Quickstart (demo mode)

```bash
npm install
npm run dev             # http://localhost:3001
```

No `.env`, no database, no network call: the data is generated in memory by a seeded generator
([src/lib/mock/generator.ts](src/lib/mock/generator.ts)). The window starts four quarters before the
current one, so the app always looks "live", and the same day always shows the same numbers.

| Command | What it does |
|---|---|
| `npm run dev` | Dev server, port **3001** |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | Oxlint (type-aware, config in `.oxlintrc.json`) — must stay clean |
| `npx tsc --noEmit` | Typecheck |
| `npm test` | Vitest (once); `npm run test:watch` to watch |
| `npm run test:e2e:smoke` | Playwright smoke tests (demo mode, auth gate) |

## Live mode (Jira Cloud)

Copy `.env.example` to `.env`, set the four required variables and restart. **Step-by-step guide,
including the trap that costs a day (scoped tokens and the Atlassian gateway): [docs/connexion-jira.md](docs/connexion-jira.md).**

```bash
JIRA_BASE_URL=https://api.atlassian.com/ex/jira/<cloudId>   # or https://<site>.atlassian.net with a classic token
JIRA_EMAIL=you@example.com
JIRA_API_TOKEN=...
JIRA_PROJECT_KEY=PROJ
```

Useful optional variables: `JIRA_TEAMS` (squad roster), `JIRA_SITE_URL` (ticket links),
`JIRA_DATA_SINCE`, `APP_PASSWORD`, `CRON_SECRET`, and the custom-field IDs — all documented in
[.env.example](.env.example).

> ⚠️ **Set `APP_PASSWORD` on any deployment with live data.** Without it the app is open to anyone
> with the URL — fine for the demo, not for your Jira tickets.

---

## The canonical pipeline

Every Jira status is mapped onto one pipeline ([status-map.ts](src/lib/status-map.ts)):

```
0 Backlog → 1 In Progress → 2 Review → 3 IT Testing → 4 QA Testing
          → 5 Business Testing → 6 Ready for Release → 7 Done
```

Common real-world names (Testing IT/QA, In Review, Owner validation, Ready for release, Blocked,
On Hold, Canceled…) and a legacy workflow are already aliased. **An unmapped status scores `-1` and
`calcBackflow` drops its transitions** — with a `console.warn`, once per name. If your Jira uses
other names, add them to `status-map.ts` or map them with `JIRA_STATUS_MAPPING`.

`CANCELED` keeps the Done index (it *is* an end state) but is excluded from every KPI: cancelled work
is neither done nor in progress.

### Sprints: the calendar is the axis, not the names

Real boards name their sprints inconsistently (`26.Q1 - S1 - Checkout`, `Mobile - 26Q1.W02`, weekly
and fortnightly cadences, typos…), and the same label `S1` covers different dates on two boards. So
each quarter is cut into fortnights anchored on its **first Monday**, labelled `26.Q2-S5`, and each
sprint is attached to the bucket it **overlaps most**. Buckets tile the calendar exactly once, so an
epic is never counted once per parallel board.

**"Previous sprint"** is anchored on the sprint running *now*, per board — not on the latest closed
sprint, which on a dormant board can be a year old.

---

## KPI definitions (the exact rules)

**Scope, applied once at the data-source boundary** ([scope.ts](src/lib/data-source/scope.ts)) so
every KPI shares one definition: `Unknown` team **out**, cancelled work **out**, and the transitions
they orphan go with them.

| KPI | Rule |
|---|---|
| **Lead time** | created → **first real Done**, in working days — the **median** over the cohort |
| **Cycle time** | first move into an `in_progress` status → Done, in working days — the **median** |
| **Velocity** | story points completed per sprint, averaged (**per sprint**, not per date window) |
| **Spillover** | committed − completed story points, per sprint |
| **Epics done** | work type = Epic that reached **terminal Done** in the window, keyed on **`firstDoneDate`** (cancelled excluded). The card and the cumulative chart use the same rule, so they never disagree |
| **FTR** | share of tickets completed in the window that never moved backward |
| **Rejection origin** | a backward move originating at **Review or later** (index ≥ 2), classified into **5 phases** : Review → **In review**, IT Testing → **Test IT**, QA Testing → **Test QA**, Business/Owner validation → **Validation BU**, Ready-for-release & terminal → **Release** |
| **Bugs created** | by **`created_date`** in the window — never by sprint membership |
| **Bug resolution** | **median** working days from a bug's creation to its resolution, over bugs resolved in the window |

> **Lead, cycle and bug-resolution are medians, not means .** Less sensitive
> to the long tail of outlier tickets. The median is always taken over the **raw per-ticket
> distribution**, never over pre-aggregated sub-totals. Velocity and spillover **stay means** (per-sprint
> SP averages — those cards keep "moyenne"). An empty cohort still returns 0, which the comparison gates
> on (`*Past: number | null`) so it never renders a fake delta.

> **Rejection origin — five categories, not two .** The threshold stays **Review or
> later** on purpose: a move back from In Progress or Backlog is re-planning, not a rejection, so there
> is deliberately no "Dev"/"Cadrage" category — adding one means lowering the threshold, which moves FTR.
> Backflows originating at the legacy `Resolved` are **skipped entirely** (neither categorised nor
> FTR-penalising). One "rejet" = **one backflow event**, everywhere: a ticket rejected twice counts twice
> on the donut, the per-team stacked bar, and the detail badges — so the three reconcile.

### "A move out of an already-terminal status is not a delivery"

`firstDoneDate` ignores any transition whose **`from_status` is already terminal**. Only
`from_status` matters — string equality does not.

That one rule covers two very different things:

- Jira automation noise (`Done → Done`).
- **Workflow migrations** (`Closed → Done`): when Jira migrates a project onto a new status
  schema, it re-stamps already-finished tickets in one batch. Without the rule, they would all be
  dated to the migration day — inflating lead/cycle times by months and drawing a fake spike.

### "Time spent per status": cumulative lines building toward the lead time

**Eleven x-axis points**, **Stories only**, from creation to Done —
`Backlog · Analyse · To Do · In progress · Blocked · In review · Testing IT · Testing QA · Testing BU ·
Ready for release · Lead time`. For each finished Story the chart counts the **total** working days spent
in each status — **every** visit, re-work loops included (a rejected Story that redoes Testing adds to
Testing) — from its creation to its first Done. A **half-open** working-day count is used so adjacent
statuses don't double-count the boundary day. The `Backlog` column is the upstream wait (lead − cycle);
`Analyse` and `To Do` are folded out **by name** (Analysing/Refinement/…, Ready/…) so they get their own
column without moving their pipeline index; the three testing phases stay **split** IT/QA/BU (unlike the
cycle-variant chart, which folds them into one `Testing`).

The **Blocked column folds the three parking statuses by name** — `Blocked`, `On hold`, `In hold` — not
by index, so `statusCategory` keeps reading them as "todo" everywhere else. That time **is** counted in
the lead time. Remaining off-flow (a mid-cycle fall back into a backlog status, Done dwell) maps to **no**
column.

Values are the **median** over the team's **Done cohort** — every Story done in the window, no
first-in-progress gate (a skipped status counts 0 in the distribution). The aggregate line is the
**`Médiane`** row (renamed from `Moyenne`). The last point, **Lead time** (= `calcLeadTime`, itself a
median), equals the "Lead Time médian" card — the chart *replaces* the running sum there instead of
adding to it.

**A median is not additive** (`median(a) + median(b) ≠ median(a + b)`), so the columns no longer sum
exactly to the last point: **the gap before `Lead time` carries that non-additivity plus the off-flow
time**. That gap is what the 💡 note on the chart explains. (`calcTimeInStatus`, the in-progress-start
cycle twin — 6 points, `In progress · Blocked · In review · Testing · Ready for release · Cycle time`,
median over the Done cohort — stays defined and tested but is **no longer rendered**.)

### Trend charts: lead / cycle / epic over time

Three per-bucket line charts (`calcDurationSeries`, `TrendChart`) sit on the Flow tab: **Lead time -
stories**, **Cycle time - stories**, and **Lead Time - Epics**. Each draws one line per squad plus a
dashed **`Médiane`** aggregate. A point is the **median** duration of the tickets whose first Done falls
in that bucket. Buckets come from `trendBuckets`: **fortnights** (sprint or calendar, following the axis
toggle) when the window is ≤ ~1 quarter (`QUARTER_DAYS = 92`), **months** beyond. Lead & cycle are
**Stories-only**; the **Epic** lead trend renders **only when the period spans more than ~1 quarter**
(otherwise the card is hidden — too few epics per fortnight to mean anything).

### The axis toggle now defaults to Date 

Both tab headers carry an **Axis toggle** (Date / Sprint), and the choice rides the URL like the period
so it survives a tab switch. **Date is the default**: the absent param means Date, and `?axis=sprint` is
the opt-in (readers test `params.axis === "sprint"`). In Date mode the epics/bugs charts use plain
**calendar fortnights** (`calendarBuckets`, dd/MM labels) instead of the sprint-derived buckets — same
tile-exactly-once guarantee, so an epic is still counted once and only once.

### Bug vs Defect: same chart, split cohorts

`is_bug` stays the **Bug + Defect** family (used by the *bugs created* / *bug resolution* cards). A
narrower `is_defect` (`issue_type === "Defect"`, a subset of `is_bug`) lets the two open/closed charts
split cleanly: `calcBugsOpenClosed` takes a **`match` predicate**, fed `is_bug && !is_defect` for the
**Bugs** chart and `is_defect` for the **Defects** chart — same `BugsOpenClosedChart` component, both
sitting last on the Quality page after the rejection detail.

### Comparisons need coverage, not just rows

A card compares to the previous period **only if that window starts at or after `JIRA_DATA_SINCE`**.

"The past cohort is non-empty" is **not** the test. The JQL is
`created >= dataSince OR resolved >= dataSince`, so a window *before* `dataSince` still catches
stragglers — tickets created back then and resolved later. A handful of tickets sails through a
`length > 0` check and is worth nothing as a trend. Worse, an empty cohort makes `calcLeadTime`
answer **0**, which a card would render as a real delta.

Hence `*Past: number | null` — `null` means "no previous period", never a real 0. **The coloured
frame *is* the comparison**: no comparison → no frame.

For the **quarter and year presets** the comparison window is the previous *calendar* period —
`resolvePeriod` returns it as `prev` (Q1 for a Q2 selection), not an equal-duration slice. An
equal-duration slice before Q2 starts on 2025-12-31, one day before Q1, and fails the `>= dataSince`
gate — so "Trimestre précédent" had no frame at all. Sprint and custom presets keep the
duration-based fallback.

`JIRA_DATA_SINCE` has exactly two uses — it builds the default JQL *and* gates this comparison.
One constant, so the two can never disagree. Move it and the JQL moves with it.

### Rejections are per ticket, not per period

A ticket completed during the period brings its **whole changelog** — including rejections older
than the period. That is not a bug: the JQL legitimately loads a ticket created in 2025 and resolved
in 2026, and truncating its history would misrepresent what it cost. **Deliberate**, and the UI says
so on screen.

---

## Freshness: the cron is the only cache writer

There is **no database**. The only persistence is the Next.js **Data Cache** (`unstable_cache`, tag
`jira-snapshot`, `revalidate: false`), refreshed solely by a **daily Vercel cron** which calls
`revalidateTag(..., "max")` and re-warms the snapshot.

- **Never reintroduce a time-based TTL.** It would hand the ~20s full Jira fetch to whichever page
  request happens to land after each expiry, all day long — exactly what the cron exists to avoid.
- A Data Cache entry is capped at **2MB** and the raw snapshot is ~3MB, so it is stored **gzipped**
  ([snapshot-codec.ts](src/lib/jira/snapshot-codec.ts)). An oversized entry fails the write and
  *nothing* gets cached.
- **Full refetch, no delta.** An incremental `updated >= <watermark>` sync needs a durable store to
  merge into and to hold the watermark; the Data Cache is evictable and cleared on deploy, so a
  delta there would silently degrade to a full sync and buy nothing a user can feel.
- Consequence: a silently failing cron would serve stale data forever. So its failures stay **loud**
  (the route returns 500) **and** the "Live Jira Data" badge carries the snapshot time — that badge
  is the only on-screen signal that the data has stopped moving. It lives once, bottom-left
  (in demo mode it reads « Données de démo » instead).

**No silent fallback**: if Jira fails, the app throws and renders an error. Details stay server-side.

---

## Architecture

```
Jira REST → snapshot (cached, gzipped) → pure KPI functions → server actions → pages → client charts
```

```
src/
  proxy.ts                 — Next 16 middleware: password gate
  app/
    login/                 — password form → /api/auth (httpOnly cookie)
    api/cron/refresh/      — daily cron: revalidateTag + warm the snapshot
    (app)/dashboard/       — Flow tab
    (app)/quality/         — Quality tab
  lib/
    jira/                  — client, config (zod env), mapping, snapshot codec
    mock/generator.ts      — ★ the demo snapshot (deterministic, in memory)
    data-source/index.ts   — ★ the demo/live switch
    data-source/scope.ts   — ★ the single definition of "in scope"
    status-map.ts          — ★ canonical pipeline + real-world/legacy aliases
    sprints.ts             — ★ canonical fortnight buckets = the chart axis
    period.ts              — the single period resolver
    kpi.ts                 — ★ pure KPI calcs (no I/O), unit-tested
    actions/               — thin "use server" wrappers
    i18n/                  — EN/FR
```

**Conventions**: TDD — pure logic in `src/lib/*.ts` with a colocated `*.test.ts`, test written
first. Business logic stays out of `actions/` and components so it stays unit-testable. Every UI
string goes through `t()` with EN + FR added together. Details in [CLAUDE.md](CLAUDE.md).

---

## Limitations

- **One Jira project** per instance (`JIRA_PROJECT_KEY`).
- **Sprint data comes from the issues**, not the Agile API (401 with a scoped token): a sprint no
  ticket references is invisible to the app.
- The snapshot is refreshed **once a day**. Intraday Jira changes are not visible until the cron
  runs — by design.
- The **legacy mapping is a reconstruction**. It follows the migration Jira itself played, but a
  legacy status that the migration batch never touched has no official target and would have to be
  inferred from the transition graph.
- **`APP_PASSWORD` unset leaves the app open.** Convenient locally, not acceptable when deployed.

## License

[MIT](LICENSE) — © 2026 Benjamin Goalabre
