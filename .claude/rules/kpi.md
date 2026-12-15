---
paths:
  - "src/lib/kpi.ts"
  - "src/lib/status-map.ts"
  - "src/lib/sprints.ts"
  - "src/lib/period.ts"
  - "src/lib/data-source/scope.ts"
  - "src/lib/actions/kpis.ts"
  - "src/components/dashboard/**"
  - "src/types/kanban.ts"
  - "src/lib/teams.ts"
---

# Invariants KPI

Sortis de `CLAUDE.md` tels quels : ils ne valent que pour le calcul des indicateurs et leurs graphiques.

- **Rejection origin** = a backward transition originating at Review+ (index ≥ 2), grouped in
  **five categories** (owner ask 22/07, `rejectionCategory` + `REJECTION_CATEGORIES` in `status-map.ts`):
  **Review (2) → `In review`**, **IT Testing (3) → `Test IT`**, **QA Testing (4) → `Test QA`**,
  **Business Testing / Owner validation (5) → `Validation BU`**, **Ready for release & terminal (≥ 6) →
  `Release`** (post-release rework: Closed→Reopened, PENDING LIVE→Reopened…). The threshold stays
  Review+ — a move back from In Progress / Backlog is re-planning, not a rejection, so there is
  deliberately no "Dev" or "Cadrage" category (adding one means lowering the threshold, which moves
  FTR — flag it before doing it). Every category record is built from `emptyRejectionRecord()` (single
  source; `types/kanban.ts` types both `rejections_by_category` fields as `Record<RejectionCategory,
  number>`), so adding/renaming a category is one edit in `status-map.ts` + the three consumers
  (`QualityReasonsChart`, `QualityTeamBreakdown`, `QualityRejectionsDetail`) which all iterate
  `REJECTION_CATEGORIES`. Backflows originating at `Resolved` are **skipped entirely**
  (`isIgnoredRejectionOrigin`, checked in `calcBackflow` before counting): neither categorised nor
  FTR-penalising. Colours: the `--rejection-*` ordinal ramp — now five steps
  (`review/testit/testqa/testbu/release` in `globals.css`, light + dark). An unmapped status
  scores `-1` and `calcBackflow` drops its transitions — with a `console.warn` (once per name **per
  server instance**, `warnUnmapped`; a warm lambda keeps the memo across requests, so absent warnings
  in a log window prove nothing). **The rejection list is per ticket, not per
  period**: a ticket completed in the window brings its *whole* changelog, so rejections older than the
  period are listed too (the JQL is `created >= dataSince OR resolved >= dataSince`, so a 2025 ticket
  resolved in 2026 is legitimately in scope). Deliberate — the UI says so (`quality.rejectionScopeNote`)
  rather than truncating a ticket's history.
- **One "rejet" = one backflow event, everywhere.** The origins donut, the "rejects by team" stacked bar,
  and the `QualityRejectionsDetail` category badges all count **events**, not tickets — a ticket rejected
  twice counts twice. This is the reconciliation invariant: a team's two badge numbers in the detail sum to
  its two bar segments, which sum (across teams) to the donut. The detail is also **category-scoped per row**
  (`catRej = ticket.rejections.filter(category)`): a ticket rejected from both In review and Testing shows
  once under each, each panel/count covering only that category's events, so the per-row counts sum back to
  the badge. The badge still shows the ticket count too (`· N tickets`) — that is the drill-down cardinality,
  not the rejet count. The earlier bug read `rows.length` (tickets) but labelled it "rejets", so the detail
  under-reported vs the bar (e.g. 98 tickets vs 132 events).
- **"Rejects by team" is a stacked count, not the FTR%.** `calcBackflow` (`kpi.ts`) tracks
  `rejections_by_category` **per team**, alongside the existing global total — same five categories
  as the origin donut (In review / Test IT / Test QA / Validation BU / Release). `getQualityData`
  exposes it as `teamRejections` (spread of the per-team record + team/code), and `QualityTeamBreakdown`
  renders one stacked `<Bar>` per category, iterating `REJECTION_CATEGORIES` (the five-step
  `--rejection-*` ramp). **Invariant**: summing every team's categories equals
  the global `rejections_by_category` — both count *rejection events*, never tickets, so a ticket
  rejected twice contributes twice on both sides. FTR% did not move — the KPI cards above the chart
  still read `k.first_time_right_pct`/`first_time_right_points_pct` (global, ticket- and point-
  weighted). The per-team FTR% (`teamFtr`) that used to feed this chart had no other reader, so it
  was removed rather than left dangling — don't resurrect it without a consumer.
- **KPI scope** (`data-source/scope.ts`, applied at the data-source boundary so every KPI shares
  one definition): the board is an **allow-list** of the squad roster (`TEAM_ORDER` in demo mode,
  `JIRA_TEAMS` in live mode; no roster → every named team is kept) — any other team is dropped, along with **cancelled** tickets and all their transitions. The Atlassian
  Team field is **org-wide**, so a ticket of the project can be tagged with another department's squad (e.g.
  `Other Dept - CDC`) or left blank (`Unknown`); the allow-list keeps only the known squads on this
  board (matched trimmed + case-insensitively, so a casing/spacing drift in the Jira name does
  not silently drop a real squad). Because `getAllTeams`/`getTeamColors` also derive from the scoped
  snapshot, an off-list team is gone from the sidebar legend and every chart at once — which also means
  `teams.ts`' "extras" fallback (`orderTeams`/`colorForTeams`) is never exercised on the KPI path.
  `CANCELED` keeps its Done index — it *is* terminal, and the Done-date rule below relies on that —
  but it was never delivered, so `isCanceled()` excludes it from epics, lead/cycle time and the FTR
  cohort. Filter here, never in `fetchSnapshot`: the snapshot is the raw cached copy of Jira's answer,
  and its throw-on-0-issues is the bad-credentials signal.
- **Sprint names are not an axis; the calendar is.** 7 naming conventions across 6 boards, two cadences
  (fortnightly, weekly on one board), typos (`26.Q1 - S4- Store Service`), names with no sprint number
  (`Mobile - 26Q1.W04`) — and the `S1`s do not cover the same dates depending on the board. So each
  quarter is cut into fortnights anchored on its **first Monday** (`quarterBuckets`, labels `26.Q2-S5`)
  and a sprint belongs to the one it **overlaps most** (`sprintBucket`). The label is a *position in the
  quarter*, not a board's sprint number: Checkout's own "S7" starts 10 days early and lands in `26.Q2-S6`.
  Buckets tile the calendar exactly once (the last of a quarter is clipped at the next anchor) — an
  overlap would let `calcEpicsCumulative` count one epic once per parallel board, which is what the
  per-sprint windows used to do. **The axis is switchable** (`AxisToggle` in both page headers,
  carried between tabs by the URL like the period): **Date is now the default** (owner decision 22/07)
  — the absent param means date, and `?axis=sprint` is the opt-in (readers in `kpis.ts` test
  `params.axis === "sprint"`, not `=== "date"`). Date mode feeds the epics/bugs charts
  `calendarBuckets(from, to)` — plain calendar fortnights, dd/MM labels, same tile-exactly-once
  guarantee — instead of `bucketsOfSprints`; `calcEpicsCumulative` takes the buckets as a parameter.
- **Lead/Cycle/Epic TREND charts** (`calcDurationSeries`, `TrendChart`): a point per bucket, one line
  per squad + a dashed `Médiane` (owner ask 22/07). Buckets from `trendBuckets(period, scope, axis)` —
  sprint/calendar fortnights when the window is ≤ ~1 quarter (`QUARTER_DAYS = 92`), months beyond.
  Lead & Cycle are **Stories-only** (`issue_type === "Story"`); the **Epic** lead trend renders **only
  when the period spans > ~1 quarter** (`epicLeadSeries` is `null` otherwise → the card is hidden).
  The per-stage "Temps passé par statut" also became Stories-only, Backlog→Lead, 11 stages (Analyse /
  To Do folded by name off index 1/0, Testing split IT/QA/BU) — so its final point no longer equals
  the all-tickets Lead card. `calcTimeInStatus` (the in-progress-start cycle variant) stays defined +
  tested but is no longer rendered.
- **"Temps passé par statut" — cumulative lines, TOTAL time per status.** `calcTimeInStatus` (6 x-axis
  points: `In progress · Blocked · In review · Testing · Ready for release · Cycle time`) counts, per
  finished ticket, the **total** working days spent in each status — *every* visit, re-work loops
  included — between the first in-progress move and the first Done, with a **half-open** day count
  (`workingDaysHalfOpen`) so the columns add up. Testing folds indices 3-4-5. The **Blocked column
  folds the three parking statuses by NAME** (`BLOCKED_STATUSES`: blocked / on hold / in hold) — not
  by index, so they stay at 0 and `statusCategory` keeps reading them as "todo" everywhere else
  (all three are
  real, On Hold actively so post-migration). Remaining off-flow (index-0 non-parking re-entries,
  Done dwell) maps to **no** column. Values are the **median** over the team's **Done cohort** (owner
  decision 22/07 — a skipped status counts 0 in the distribution). The aggregate series is the
  **`Médiane`** row (renamed from `Moyenne`; the constant is `MEDIAN_ROW` in `kpi.ts`, and both
  `time-status-chart.tsx`'s `AVERAGE_KEY` and `teams.ts`'s `AVERAGE_KEY` must equal `"Médiane"` to
  keep the dashed neutral line). The last point, **`Cycle time`** (= `calcCycleTime`, now a median, so
  the `Médiane` point equals the "Cycle Time médian" card), is a total, not an increment:
  `toCumulative` **replaces** the running sum at the last row instead of adding to it. **A median is
  not additive** (`median(a)+median(b) ≠ median(a+b)`), so the columns no longer sum exactly to the
  last point: the **gap before Cycle time carries that non-additivity plus the off-flow time**
  (chiefly a fall back into a backlog status mid-cycle); that gap is what the 💡 note explains. The
  cohort accumulation therefore keeps a per-team **array** of per-ticket values, not a running sum.
- **"Temps de traversée (lead)" — the lead-time twin chart.** `calcLeadTimeInStatus` (7 x-axis
  points: `Backlog · In progress · Blocked · In review · Testing · Ready for release · Lead time`)
  is `calcTimeInStatus` started at the ticket's **creation**: the Backlog column (index 0
  non-parking statuses, plus the pre-first-transition dwell in the creation status) is the upstream
  wait — exactly lead − cycle. Its cohort is **every ticket done in the window, no first-in-progress
  gate** (calcLeadTime has none), so the final `Lead time` Médiane point equals the "Lead Time
  médian" card; don't add the gate back or the two diverge. Rendered by the same `TimeStatusChart`
  component (it only knows data/teams/teamColors).
- **Lead/cycle/bug-resolution are MEDIANS, not means** (owner decision 22/07). `calcLeadTime`,
  `calcCycleTime` and `calcAvgBugResolution` return `median(vals)` (helper in `kpi.ts`) — less
  sensitive to the long tail of outlier tickets. Velocity/spillover stay means (per-sprint SP
  averages; the cards keep "moyenne"). The median is always taken over the **raw per-ticket
  distribution**, never over pre-aggregated sub-totals. An empty cohort still returns 0 (same as
  `avg`), which the `*Past` comparison gates on via `pastIsComparable`, not on a truthy 0.
- **Lead time** = created → **first** real Done. A move **out of an already-terminal status is not
  a delivery** and is ignored: that covers both Jira automation noise (Done→Done) and workflow
  migrations (Closed→Done — 38 epics were re-stamped in one batch on 2026-06-10, which otherwise
  dated them all to that day). Only `from_status` matters here, not string equality.
  **Cycle time** = first transition into a **status-category "in_progress"** → Done.
- **Completed epics use `firstDoneDate`, not the raw `resolution_date`** — both `calcEpicsCumulative`
  (the cumulative chart) and `countEpicsDone` (the card). The 2026-06-10 migration re-stamped
  `resolutiondate` en masse; keyed on the raw date, epics finished earlier piled into that day's bucket
  and a team with **no** epic closed in a quarter still saw its curve rise. Both now key on the first real
  Done and both gate on `isTerminalDone` (index 7), so the card and the chart never disagree on which
  epics count (a "Ready for Release" epic is *not* counted — that is the "statut Done" reading).
- **Velocity/Spillover** are per sprint and measured in **story points**; every other date-based KPI
  (lead/cycle/FTR/epics/**bugs**) uses the period's date window. **Bugs created** are counted by
  `created_date` in the window, never by sprint membership.
- **Bug vs Defect split.** `is_bug` stays the aggregate **Bug + Defect** family (`config.bugIssueTypes`,
  used by the `bugsCreated`/`bugResolution` cards). `is_defect` (`issue_type === "Defect"`, a subset of
  `is_bug`) was added so the two open/closed charts split cleanly: `calcBugsOpenClosed` now takes a
  **`match` predicate** (default `t => t.is_bug`), and `getQualityData` feeds it `t.is_bug && !t.is_defect`
  for the **Bugs** chart and `t.is_defect` for the **Defects** chart — same `BugsOpenClosedChart`
  component (owner ask 22/07: keep the bug chart type for defects). **Both sit last on the Quality page**,
  after the rejection detail. Any new `KanbanTicket` literal must set `is_defect`.
- **Comparisons need coverage, not just rows**: a KPI card compares to the previous period only if
  that window starts at/after `dataSince`. "Past cohort is non-empty" is NOT the test — the JQL is
  `created >= dataSince OR resolved >= dataSince`, so an earlier window still catches stragglers
  (a handful vs a thousand) and an empty cohort makes `calcLeadTime` answer **0**, which the card
  used to render as a real delta. Hence `*Past: number | null` on FlowData/QualityData — `null` is
  "no previous period", never a real 0. The card's coloured frame **is** the comparison: no
  comparison → no frame. **The comparison window is calendar-aligned for the quarter/year presets**
  (`resolvePeriod` returns `prev`): "Trimestre précédent" (Q2) compares to calendar **Q1**, not an
  equal-duration slice — that slice starts one day before Q1 (2025-12-31) and failed the `>= dataSince`
  gate, so Q2 had no frame at all. Sprint/custom presets keep the duration-based `pastWindow` fallback.
- **Period model**: sprint/quarter/year presets carry a sprint scope + a date window; the custom date
  picker is pure-date (no sprint logic). `resolvePeriod` is the single resolver. **The sidebar offers
  4 quarter chips** (current + 3 previous) via the parameterized preset `quarter:{yyyy}-{q}`
  (`parseQuarterPreset`); the legacy `quarter`/`prev-quarter` presets still resolve for old URLs.
  **Every preset renders as one uniform chip** (owner feedback 2026-07-22): label / mono value /
  dd/MM date range — quarters, year and sprints share the typography (`PeriodChip`,
  `PeriodChipButton`). A quarter whose window starts before `dataSince` comes back `disabled` from
  `periodSubLabels(registry, dataSince)` and renders hatched + unclickable: blocked selection, no
  crash, no fake 0 (it is a config choice: moving `dataSince` back unlocks it at the cost of a bigger snapshot
  against the 2MB gzip Data Cache cap). **In-progress presets
  stop at today** — both the window *and* the sprint scope (a not-yet-started sprint scores 0 SP and
  would drag velocity/spillover down and add empty chart buckets). No-op for the finished presets;
  the custom picker is never clamped. **"Sprint passé" is anchored on the sprint running now**
  (`getPreviousSprints`): per board, take the active sprint and the sprint that starts just before it,
  closed or not. Not "the latest closed sprint" — a board can be dormant for a year, and anchoring on
  it made `windowOfSprints` (min of the starts) span 13 months. A board running nothing has no previous
  sprint. The selection lives in the **URL**, so any link between tabs
  must carry the current query (`SidebarNav`) or the target page silently falls back to the default.
