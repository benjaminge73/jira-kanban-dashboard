"use server"

import { eachMonthOfInterval, format, endOfMonth } from "date-fns"
import type { KanbanTicket, StatusTransition, BackflowKPIs } from "../../types/kanban"
import { getDataSource } from "../data-source"
import { resolvePeriod, type ResolvedPeriod } from "../period"
import { bucketsOfSprints, calendarBuckets, type SprintInfo, type SprintBucket } from "../sprints"
import {
  calcLeadTime, calcCycleTime, calcSprintMetrics, calcEpicsCumulative,
  calcBugsCreated, calcAvgBugResolution, calcBugsOpenClosed, calcBackflow,
  calcLeadTimeInStatus, calcDurationSeries, groupTransitions, firstDoneDate,
  type EpicBucket, type BugFlowPoint, type TimeStatusRow, type TrendPoint,
} from "../kpi"
import { teamCode } from "../teams"
import { isTerminalDone, REJECTION_CATEGORIES, type RejectionCategory } from "../status-map"

// ── shared helpers ─────────────────────────────────────────────────────────────
// Freshness is not returned here: the snapshot time is the same for every KPI, so
// the sidebar reads getFetchedAt() once in the app layout (see FreshnessBadge).
async function snapshot() {
  const ds = getDataSource()
  const [tickets, transitions, sprints, teams, dataSince] = await Promise.all([
    ds.getTickets(), ds.getTransitions(), ds.getSprints(), ds.getTeams(), ds.getDataSince(),
  ])
  return { tickets, transitions, sprints, teams, dataSince }
}

/**
 * Whether a previous period can be compared against at all.
 *
 * "Not empty" is not the test: the JQL loads `created >= dataSince OR resolved
 * >= dataSince`, so a window before dataSince still catches the stragglers that
 * were created back then and resolved later. A handful of completed
 * stragglers against a thousand in the current window is enough to pass a length
 * check, nowhere near enough to be a trend.
 * The window must be *fully* covered by the data.
 */
function pastIsComparable(past: { from: string; to: string }, dataSince: string): boolean {
  return past.from >= dataSince
}

function sprintsInWindow(sprints: SprintInfo[], from: string, to: string): SprintInfo[] {
  const a = new Date(from).getTime()
  const b = new Date(to).getTime() + 86_400_000
  return sprints.filter((s) => {
    const start = new Date(s.startDate || 0).getTime()
    const end = new Date(s.completeDate || s.endDate || 0).getTime()
    return start <= b && end >= a
  })
}

function scopeSprints(period: ResolvedPeriod, all: SprintInfo[]): SprintInfo[] {
  if (period.usesSprintLogic) return all.filter((s) => period.sprintIds.includes(s.id))
  return sprintsInWindow(all, period.from, period.to)
}

function pastWindow(from: string, to: string): { from: string; to: string } {
  const f = new Date(from).getTime()
  const t = new Date(to).getTime()
  const dur = t - f
  const pastTo = new Date(f - 86_400_000)
  const pastFrom = new Date(f - 86_400_000 - dur)
  return { from: format(pastFrom, "yyyy-MM-dd"), to: format(pastTo, "yyyy-MM-dd") }
}

/**
 * Buckets for the bugs open/closed chart: the canonical fortnights the scope's
 * sprints touch (same axis as the epics chart), else one per month.
 *
 * Not one per sprint: the boards run in parallel over the same dates with 7
 * different naming conventions, so the axis read "Q1, Q1, Q1, Run Sprint 2" and
 * each parallel sprint re-counted the same bug.
 */
function bugBuckets(scope: SprintInfo[], from: string, to: string) {
  const buckets = bucketsOfSprints(scope)
  if (buckets.length) return buckets
  // Date mode (custom picker): the year is part of the label — "Jan" alone renders
  // identically for two different years.
  return eachMonthOfInterval({ start: new Date(from), end: new Date(to) }).map((m) => ({
    label: format(m, "MM/yyyy"),
    from: format(m, "yyyy-MM-dd"),
    to: format(endOfMonth(m), "yyyy-MM-dd"),
  }))
}

/**
 * Buckets for the lead/cycle/epic TREND charts. Owner decision 22/07: a point per
 * sprint (≤ 1 quarter) or per month (> 1 quarter). "> 1 quarter" = a window wider
 * than ~92 days (Q4). Fortnights follow the axis toggle (sprint vs calendar).
 */
const QUARTER_DAYS = 92
function periodSpanDays(from: string, to: string): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / 86_400_000
}
function trendBuckets(period: ResolvedPeriod, scope: SprintInfo[], axis?: string): SprintBucket[] {
  if (periodSpanDays(period.from, period.to) > QUARTER_DAYS) {
    return eachMonthOfInterval({ start: new Date(period.from), end: new Date(period.to) }).map((m) => ({
      label: format(m, "MM/yyyy"), from: format(m, "yyyy-MM-dd"), to: format(endOfMonth(m), "yyyy-MM-dd"),
    }))
  }
  return axis === "sprint" ? bucketsOfSprints(scope) : calendarBuckets(period.from, period.to)
}

function completedInWindow(
  tickets: KanbanTicket[], transitions: StatusTransition[], from: string, to: string
): KanbanTicket[] {
  const byKey = groupTransitions(transitions)
  const a = new Date(from).getTime()
  const b = new Date(to).getTime() + 86_400_000 - 1
  return tickets.filter((t) => {
    if (t.status_category !== "done") return false
    const done = firstDoneDate(byKey.get(t.issue_key) ?? []) ?? t.resolution_date
    if (!done) return false
    const ms = new Date(done).getTime()
    return ms >= a && ms <= b
  })
}

// ── Flow ────────────────────────────────────────────────────────────────────
export interface FlowData {
  period: ResolvedPeriod
  /**
   * `*Past` is `null` when the previous window falls outside the loaded data
   * (see pastIsComparable) — which is not the same as a real 0. calcLeadTime()
   * answers 0 for a thin cohort, and the card used to render that as a genuine
   * "+46.8 vs prev. period".
   */
  cards: {
    leadTime: number; leadTimePast: number | null
    cycleTime: number; cycleTimePast: number | null
    velocity: number; velocityPast: number | null
    spillover: number; spilloverPast: number | null
    epicsDone: number; epicsDonePast: number | null
  }
  /** Per-stage median time, Backlog → Lead time, 11 stages, STORIES only (owner ask 22/07). */
  timeStatus: TimeStatusRow[]
  /** Lead-time trend (median per bucket, per team + Médiane) — Stories. */
  leadSeries: TrendPoint[]
  /** Cycle-time trend (median per bucket, per team + Médiane) — Stories. */
  cycleSeries: TrendPoint[]
  /** Epic lead-time trend — only when the period spans more than ~1 quarter, else null. */
  epicLeadSeries: TrendPoint[] | null
  epicsCumulative: EpicBucket[]
}

// Same rule as the cumulative chart: an epic counts only if it reached terminal
// Done, attributed by firstDoneDate (not the migration-restamped resolution_date),
// so the card and the chart never disagree on which epics are "done".
function countEpicsDone(epics: KanbanTicket[], transitions: StatusTransition[], from: string, to: string): number {
  const byKey = groupTransitions(transitions)
  const a = new Date(from).getTime()
  const b = new Date(to).getTime() + 86_400_000 - 1
  return epics.filter((e) => {
    if (!isTerminalDone(e.status)) return false
    const done = firstDoneDate(byKey.get(e.issue_key) ?? []) ?? e.resolution_date
    if (!done) return false
    const ms = new Date(done).getTime()
    return ms >= a && ms <= b
  }).length
}

export async function getFlowData(
  params: { period?: string; from?: string; to?: string; axis?: string }
): Promise<FlowData> {
  const { tickets, transitions, sprints, teams, dataSince } = await snapshot()
  const reg = new Map(sprints.map((s) => [s.id, s]))
  const period = resolvePeriod(params, reg)
  const scope = scopeSprints(period, sprints)
  const epics = tickets.filter((t) => t.is_epic)
  const stories = tickets.filter((t) => t.issue_type.toLowerCase() === "story")
  // Date is the default axis (owner decision 22/07): plain calendar fortnights
  // (dd/MM labels). Sprint fortnights are the opt-in (?axis=sprint).
  const epicBuckets = params.axis === "sprint"
    ? bucketsOfSprints(scope)
    : calendarBuckets(period.from, period.to)
  const trend = trendBuckets(period, scope, params.axis)
  const overOneQuarter = periodSpanDays(period.from, period.to) > QUARTER_DAYS

  // Calendar-aligned comparison for quarter/year presets (period.prev), else the
  // equal-duration slice. Fixes "Trimestre précédent" (Q2) having no vs-Q1 frame.
  const past = period.prev ?? pastWindow(period.from, period.to)
  const pastScope = sprintsInWindow(sprints, past.from, past.to)

  const cur = calcSprintMetrics(tickets, scope)
  const prev = calcSprintMetrics(tickets, pastScope)

  // Velocity and spillover additionally need sprints to have run back then: a
  // sprint that shipped 0 SP is a real 0, an absent sprint is not.
  const comparable = pastIsComparable(past, dataSince)
  const hasPastSprints = comparable && pastScope.length > 0

  return {
    period,
    cards: {
      leadTime: round(calcLeadTime(tickets, transitions, period.from, period.to)),
      leadTimePast: comparable ? round(calcLeadTime(tickets, transitions, past.from, past.to)) : null,
      cycleTime: round(calcCycleTime(tickets, transitions, period.from, period.to)),
      cycleTimePast: comparable ? round(calcCycleTime(tickets, transitions, past.from, past.to)) : null,
      velocity: round(cur.velocity),
      velocityPast: hasPastSprints ? round(prev.velocity) : null,
      spillover: round(cur.spillover),
      spilloverPast: hasPastSprints ? round(prev.spillover) : null,
      epicsDone: countEpicsDone(epics, transitions, period.from, period.to),
      epicsDonePast: comparable ? countEpicsDone(epics, transitions, past.from, past.to) : null,
    },
    timeStatus: calcLeadTimeInStatus(stories, transitions, teams, period.from, period.to),
    leadSeries: calcDurationSeries(stories, transitions, trend, teams, "lead"),
    cycleSeries: calcDurationSeries(stories, transitions, trend, teams, "cycle"),
    epicLeadSeries: overOneQuarter ? calcDurationSeries(epics, transitions, trend, teams, "lead") : null,
    epicsCumulative: calcEpicsCumulative(epics, transitions, epicBuckets, teams),
  }
}

// ── Quality ───────────────────────────────────────────────────────────────────
export interface QualityData {
  period: ResolvedPeriod
  /** `*Past` is null when the previous window is not covered by the data — see FlowData. */
  cards: {
    ftrVolume: number; ftrVolumePast: number | null
    ftrPoints: number; ftrPointsPast: number | null
    bugsCreated: number; bugsCreatedPast: number | null
    bugResolution: number; bugResolutionPast: number | null
  }
  teamRejections: ({ team: string; code: string } & Record<RejectionCategory, number>)[]
  reasons: { name: RejectionCategory; value: number }[]
  /** Bug-only open/closed flow (issue_type Bug, Defects excluded — they get their own series). */
  bugs: BugFlowPoint[]
  /** Defect-only open/closed flow, same chart shape as `bugs`. */
  defects: BugFlowPoint[]
  rejectionsDetailByTeam: BackflowKPIs["rejections_detail_by_team"]
}

export async function getQualityData(
  params: { period?: string; from?: string; to?: string; axis?: string }
): Promise<QualityData> {
  const { tickets, transitions, sprints, dataSince } = await snapshot()
  const reg = new Map(sprints.map((s) => [s.id, s]))
  const period = resolvePeriod(params, reg)
  const scope = scopeSprints(period, sprints)
  const past = period.prev ?? pastWindow(period.from, period.to)

  const bugChartBuckets = params.axis === "sprint"
    ? bugBuckets(scope, period.from, period.to)
    : calendarBuckets(period.from, period.to)

  const cohort = completedInWindow(tickets, transitions, period.from, period.to)
  const k = calcBackflow(cohort, transitions)
  const pastK = calcBackflow(completedInWindow(tickets, transitions, past.from, past.to), transitions)

  const comparable = pastIsComparable(past, dataSince)

  const teamRejections = Object.entries(k.teams)
    .map(([team, s]) => ({ team, code: teamCode(team), ...s.rejections_by_category }))
    .filter((r) => REJECTION_CATEGORIES.some((c) => r[c] > 0))

  const reasons = REJECTION_CATEGORIES
    .map((name) => ({ name, value: k.rejections_by_category[name] }))
    .filter((r) => r.value > 0)

  return {
    period,
    cards: {
      ftrVolume: round(k.first_time_right_pct),
      ftrVolumePast: comparable ? round(pastK.first_time_right_pct) : null,
      ftrPoints: round(k.first_time_right_points_pct),
      ftrPointsPast: comparable ? round(pastK.first_time_right_points_pct) : null,
      bugsCreated: calcBugsCreated(tickets, period.from, period.to),
      bugsCreatedPast: comparable ? calcBugsCreated(tickets, past.from, past.to) : null,
      bugResolution: round(calcAvgBugResolution(tickets, period.from, period.to)),
      bugResolutionPast: comparable ? round(calcAvgBugResolution(tickets, past.from, past.to)) : null,
    },
    teamRejections,
    reasons,
    // Same axis toggle as the epics chart: calendar fortnights on ?axis=date.
    bugs: calcBugsOpenClosed(tickets, bugChartBuckets, (t) => t.is_bug && !t.is_defect),
    defects: calcBugsOpenClosed(tickets, bugChartBuckets, (t) => t.is_defect),
    rejectionsDetailByTeam: k.rejections_detail_by_team,
  }
}

export type RejectionComment = { author: string; created: string; body: string }
export async function getRejectionComments(issueKey: string, transitionDateStr: string): Promise<RejectionComment[]> {
  // Only tickets of the scoped snapshot: a server action is a public POST
  // endpoint, so it must not relay arbitrary issue keys to the Jira API.
  const source = getDataSource()
  if (!(await source.getTickets()).some((t) => t.issue_key === issueKey)) return []
  return source.getRejectionComments(issueKey, transitionDateStr)
}

function round(n: number): number {
  return Number(n.toFixed(1))
}
