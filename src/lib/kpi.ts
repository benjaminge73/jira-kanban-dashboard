// Pure KPI calculations (no I/O) so they can be unit-tested directly.
// The "use server" actions in src/lib/actions/kpis.ts are thin wrappers that
// fetch data then call these.

import { isWeekend, eachDayOfInterval } from "date-fns"
import type {
  KanbanTicket, StatusTransition, BackflowKPIs, GroupedRejectedTicket, RejectionEvent,
} from "@/types/kanban"
import { statusCategory, isTerminalDone, statusIndex, rejectionCategory, isIgnoredRejectionOrigin, emptyRejectionRecord } from "@/lib/status-map"
import type { SprintBucket, SprintInfo } from "@/lib/sprints"

// ── date helpers ──────────────────────────────────────────────────────────────
/** Working days (weekends excluded) between two dates, inclusive of both ends. */
export function workingDaysBetween(start: Date, end: Date): number {
  if (end < start) return 0
  return eachDayOfInterval({ start, end }).filter((d) => !isWeekend(d)).length
}

const startMs = (from?: string) => (from ? new Date(from).getTime() : -Infinity)
const endMs = (to?: string) => (to ? new Date(to).getTime() + 86_400_000 - 1 : Infinity)
const inWindow = (iso: string | null, from?: string, to?: string) =>
  !!iso && new Date(iso).getTime() >= startMs(from) && new Date(iso).getTime() <= endMs(to)

// ── transitions ─────────────────────────────────────────────────────────────
export function groupTransitions(transitions: StatusTransition[]): Map<string, StatusTransition[]> {
  const g = new Map<string, StatusTransition[]>()
  for (const t of transitions) {
    const arr = g.get(t.issue_key) ?? []
    arr.push(t)
    g.set(t.issue_key, arr)
  }
  for (const arr of g.values()) {
    arr.sort((a, b) => new Date(a.transition_date).getTime() - new Date(b.transition_date).getTime())
  }
  return g
}

/**
 * Date of the FIRST real entry into the terminal Done stage.
 * Ignores moves that come from an already-terminal status: Jira automation noise
 * (Done→Done) and workflow migrations (Closed→Done, batched on 2026-06-10) are
 * both re-stamps of work that was already finished, not a delivery.
 */
export function firstDoneDate(group: StatusTransition[]): string | null {
  for (const t of group) {
    if (isTerminalDone(t.from_status)) continue
    if (isTerminalDone(t.to_status)) return t.transition_date
  }
  return null
}

/** Date of the first transition INTO a status of category "in_progress". */
export function firstInProgressDate(group: StatusTransition[]): string | null {
  for (const t of group) {
    if (t.from_status === t.to_status) continue
    if (statusCategory(t.to_status) === "in_progress") return t.transition_date
  }
  return null
}

// ── Flow KPIs ─────────────────────────────────────────────────────────────────
/** Median lead time (working days, created → first Done) for tickets completed in window. */
export function calcLeadTime(
  tickets: KanbanTicket[], transitions: StatusTransition[], from?: string, to?: string
): number {
  const byKey = groupTransitions(transitions)
  const vals: number[] = []
  for (const t of tickets) {
    if (!isTerminalDone(t.status)) continue
    const done = firstDoneDate(byKey.get(t.issue_key) ?? []) ?? t.resolution_date
    if (!inWindow(done, from, to)) continue
    vals.push(workingDaysBetween(new Date(t.created_date), new Date(done!)))
  }
  return median(vals)
}

/** Median cycle time (working days, first In-Progress → first Done) for tickets completed in window. */
export function calcCycleTime(
  tickets: KanbanTicket[], transitions: StatusTransition[], from?: string, to?: string
): number {
  const byKey = groupTransitions(transitions)
  const vals: number[] = []
  for (const t of tickets) {
    if (!isTerminalDone(t.status)) continue
    const group = byKey.get(t.issue_key) ?? []
    const done = firstDoneDate(group) ?? t.resolution_date
    if (!inWindow(done, from, to)) continue
    const started = firstInProgressDate(group)
    if (!started) continue
    vals.push(workingDaysBetween(new Date(started), new Date(done!)))
  }
  return median(vals)
}

export interface SprintMetrics {
  velocity: number // avg story points completed per sprint
  spillover: number // avg story points not completed per sprint (SP)
}

/**
 * Velocity & spillover across the given sprints.
 *  - completed SP of a sprint = story points of tickets in that sprint that were
 *    terminal-Done by the sprint's end (completeDate || endDate).
 *  - committed SP = story points of every ticket in the sprint.
 *  - spillover = committed − completed.
 */
export function calcSprintMetrics(tickets: KanbanTicket[], sprints: SprintInfo[]): SprintMetrics {
  const completedPer: number[] = []
  const spilloverPer: number[] = []
  for (const s of sprints) {
    const end = new Date(s.completeDate || s.endDate || 0).getTime()
    let committed = 0
    let completed = 0
    for (const t of tickets) {
      if (!t.sprint_ids.includes(s.id)) continue
      const sp = t.story_points || 0
      committed += sp
      if (isTerminalDone(t.status) && t.resolution_date && new Date(t.resolution_date).getTime() <= end) {
        completed += sp
      }
    }
    completedPer.push(completed)
    spilloverPer.push(Math.max(0, committed - completed))
  }
  return { velocity: avg(completedPer), spillover: avg(spilloverPer) }
}

// ── Epics ─────────────────────────────────────────────────────────────────────
export interface EpicBucket {
  sprint: string
  [team: string]: number | string
}

/**
 * Cumulative flow of completed epics along the given buckets — the caller picks
 * the axis: canonical sprint fortnights (bucketsOfSprints, labels 26.Q2-S5) or
 * plain calendar fortnights (calendarBuckets, labels dd/MM, ?axis=date). Each
 * bucket carries per-team cumulative Done epic counts + Total.
 *
 * Windows come from the calendar, not from the sprints themselves: five boards run
 * in parallel over the same dates, so counting per sprint window counted the same
 * epic once per board. Both bucket makers tile the calendar exactly once.
 *
 * Each epic is attributed by its FIRST real Done (firstDoneDate), not the raw
 * resolution_date: the 2026-06-10 migration re-stamped resolutiondate en masse,
 * which otherwise piled epics finished earlier into that day's bucket (a team
 * with no epic closed in a quarter still saw its curve rise). Same done-date rule
 * as lead/cycle time — it ignores the Closed→Done / Done→Done re-stamps.
 */
export function calcEpicsCumulative(
  epics: KanbanTicket[], transitions: StatusTransition[], buckets: SprintBucket[], teams: string[]
): EpicBucket[] {
  const byKey = groupTransitions(transitions)
  const doneAt = new Map<string, number>()
  for (const e of epics) {
    if (!isTerminalDone(e.status)) continue
    const done = firstDoneDate(byKey.get(e.issue_key) ?? []) ?? e.resolution_date
    if (done) doneAt.set(e.issue_key, new Date(done).getTime())
  }

  const running: Record<string, number> = {}
  const out: EpicBucket[] = []
  for (const b of buckets) {
    const winStart = new Date(b.from).getTime()
    const winEnd = new Date(b.to).getTime() + 86_400_000 - 1
    for (const e of epics) {
      const r = doneAt.get(e.issue_key)
      if (r === undefined) continue
      if (r >= winStart && r <= winEnd) running[e.team] = (running[e.team] || 0) + 1
    }
    const bucket: EpicBucket = { sprint: b.label }
    let total = 0
    for (const team of teams) { bucket[team] = running[team] || 0; total += running[team] || 0 }
    bucket.Total = total
    out.push(bucket)
  }
  return out
}

// ── Bugs ────────────────────────────────────────────────────────────────────
/** Bugs created within the date window (by created_date — NOT sprint membership). */
export function calcBugsCreated(tickets: KanbanTicket[], from?: string, to?: string): number {
  return tickets.filter((t) => t.is_bug && inWindow(t.created_date, from, to)).length
}

/** Median bug resolution time (working days) for bugs resolved within the window. */
export function calcAvgBugResolution(tickets: KanbanTicket[], from?: string, to?: string): number {
  const vals: number[] = []
  for (const t of tickets) {
    if (!t.is_bug || !t.resolution_date || !inWindow(t.resolution_date, from, to)) continue
    vals.push(workingDaysBetween(new Date(t.created_date), new Date(t.resolution_date)))
  }
  return median(vals)
}

export interface BugFlowPoint { bucket: string; opened: number; closed: number }

/**
 * Opened-vs-closed counts per time bucket for a family of tickets. Buckets are
 * supplied as [label, from, to] windows (sprint windows or evenly split date
 * ranges). `match` selects the family — default = every bug (Bug + Defect); pass
 * an issue-type predicate to split Bugs from Defects on the same chart (owner
 * ask 22/07: same chart, one per type).
 */
export function calcBugsOpenClosed(
  tickets: KanbanTicket[],
  buckets: { label: string; from: string; to: string }[],
  match: (t: KanbanTicket) => boolean = (t) => t.is_bug
): BugFlowPoint[] {
  return buckets.map(({ label, from, to }) => {
    let opened = 0
    let closed = 0
    for (const t of tickets) {
      if (!match(t)) continue
      if (inWindow(t.created_date, from, to)) opened++
      if (t.resolution_date && inWindow(t.resolution_date, from, to)) closed++
    }
    return { bucket: label, opened, closed }
  })
}

// ── Flow: time spent per status ───────────────────────────────────────────────

export interface TimeStatusRow { status: string; [team: string]: number | string | null }

/**
 * Working days in the HALF-OPEN interval [start, end) — additive over a partition,
 * unlike workingDaysBetween (inclusive of both ends, which double-counts the shared
 * boundary day). Lets the per-status columns add up toward the cycle time.
 */
export function workingDaysHalfOpen(start: Date, end: Date): number {
  if (end <= start) return 0
  const weekdays = eachDayOfInterval({ start, end }).filter((d) => !isWeekend(d)).length
  return weekdays - (isWeekend(end) ? 0 : 1)
}

const MEDIAN_ROW = "Médiane"
const CYCLE_TIME_ROW = "Cycle time"
const TIME_STATUS_COLUMNS = ["In progress", "Blocked", "In review", "Testing", "Ready for release"]
// Which display column a pipeline index feeds. Testing folds IT/QA/Business (3-4-5).
// The parking statuses (Blocked / On hold / In hold) fold into the Blocked column
// by NAME, not by index: they stay at index 0 so statusCategory keeps reading
// them as "todo" everywhere else. Real projects do park
// tickets there for weeks: it is not a theoretical guard.
// Remaining off-flow (index 0 non-parking, 7, unmapped) → no column: that time
// surfaces only in the gap between the last column and the Cycle time point.
const BLOCKED_COLUMN = "Blocked"
const BLOCKED_STATUSES = new Set(["blocked", "on hold", "in hold"])
const COLUMN_OF_INDEX: Record<number, string> = {
  1: "In progress", 2: "In review", 3: "Testing", 4: "Testing", 5: "Testing", 6: "Ready for release",
}
function timeStatusColumn(status: string | null): string | undefined {
  if (status && BLOCKED_STATUSES.has(status.trim().toLowerCase())) return BLOCKED_COLUMN
  return COLUMN_OF_INDEX[statusIndex(status)]
}

/**
 * Median working days spent in each status, per team + a "Médiane" series, plus a
 * final "Cycle time" point. For every finished ticket we count the TOTAL time it
 * spent in a status — every visit, re-work loops included — between its first
 * in-progress move and its first Done, with a half-open day count. The median is
 * over the team's Done cohort (a ticket that skipped a status counts 0 for it).
 * Because the median is NOT additive, the columns no longer sum exactly to the
 * cycle time — the last point is the true median cycle, and the residual gap
 * carries both that non-additivity and the off-flow time (a fall back into a
 * backlog-type status mid-cycle). The parking time (Blocked / On hold / In hold)
 * keeps its own Blocked column.
 */
export function calcTimeInStatus(
  tickets: KanbanTicket[], transitions: StatusTransition[], teams: string[],
  from?: string, to?: string
): TimeStatusRow[] {
  const byKey = groupTransitions(transitions)
  const teamOf = new Map(tickets.map((t) => [t.issue_key, t.team]))

  // Per-team distributions (one value per Done ticket, 0 for a skipped column) so
  // the aggregate row can be a MEDIAN, not a mean. A ticket that skipped a status
  // still contributes 0 to it, keeping the cohort identical across columns.
  const vals: Record<string, Record<string, number[]>> = {}
  for (const col of TIME_STATUS_COLUMNS) vals[col] = {}
  const cycleVals: Record<string, number[]> = {}

  const add = (team: string, per: Record<string, number>, cycleTime: number) => {
    for (const col of TIME_STATUS_COLUMNS) (vals[col][team] ??= []).push(per[col] || 0)
    ;(cycleVals[team] ??= []).push(cycleTime)
  }

  for (const t of tickets) {
    if (!isTerminalDone(t.status)) continue
    const group = byKey.get(t.issue_key) ?? []
    const doneStr = firstDoneDate(group) ?? t.resolution_date
    if (!inWindow(doneStr, from, to)) continue
    const startStr = firstInProgressDate(group)
    if (!startStr || !doneStr) continue
    const startMs = new Date(startStr).getTime()
    const doneMs = new Date(doneStr).getTime()

    // Total time per column: walk the timeline and add every interval's dwell.
    const per: Record<string, number> = {}
    for (let i = 0; i < group.length; i++) {
      const tMs = new Date(group[i].transition_date).getTime()
      if (tMs >= doneMs) break // nothing counts inside Done
      if (tMs < startMs) continue // backlog wait, before the cycle started
      const col = timeStatusColumn(group[i].to_status)
      if (!col) continue // off-flow (backlog re-entry, Done dwell) → cycle-time gap only
      const nextMs = i + 1 < group.length ? new Date(group[i + 1].transition_date).getTime() : doneMs
      per[col] = (per[col] || 0) + workingDaysHalfOpen(new Date(tMs), new Date(Math.min(nextMs, doneMs)))
    }
    const cycleTime = workingDaysBetween(new Date(startMs), new Date(doneMs))

    add(teamOf.get(t.issue_key) || "Unknown", per, cycleTime)
    add(MEDIAN_ROW, per, cycleTime)
  }

  const series = [...teams, MEDIAN_ROW]
  const rows: TimeStatusRow[] = TIME_STATUS_COLUMNS.map((col) => {
    const row: TimeStatusRow = { status: col }
    for (const team of series) row[team] = vals[col][team]?.length ? Number(median(vals[col][team]).toFixed(1)) : null
    return row
  })
  // The last point is the true MEDIAN cycle time (= the card), not the sum of the
  // column medians — the median is not additive, so a residual gap above the last
  // column is expected (it also carries the off-flow time). See the "how to read" note.
  const cycleRow: TimeStatusRow = { status: CYCLE_TIME_ROW }
  for (const team of series) cycleRow[team] = cycleVals[team]?.length ? Number(median(cycleVals[team]).toFixed(1)) : null
  rows.push(cycleRow)
  return rows
}

// ── Flow: time spent per status, from CREATION (lead time twin) ───────────────

const LEAD_TIME_ROW = "Lead time"
// The finer 11-stage axis (owner ask 22/07): Analyse and To Do are peeled off
// index 1 / index 0 by NAME (like Blocked), and Testing is split IT/QA/BU by
// index. Order = the canonical pipeline from creation to Done.
const LEAD_STATUS_COLUMNS = [
  "Backlog", "Analyse", "To Do", "In progress", "Blocked",
  "In review", "Testing IT", "Testing QA", "Testing BU", "Ready for release",
]
// Analysing / Refinement (+ legacy Study / In quotation / Quoted) sit at index 1
// alongside In Progress; Ready / To Do / Validated sit at index 0 alongside
// Backlog. Fold them out by name so the two get their own column without moving
// their pipeline index (statusCategory must keep reading them the same).
const ANALYSE_STATUSES = new Set([
  "analysing", "analyzing", "refinement", "refinement in progress", "to refine",
  "study", "in quotation", "quoted", "to quote",
])
const TODO_STATUSES = new Set(["ready", "to do", "selected for development", "validated"])
// Index → lead column. Testing is split 3/4/5 (IT/QA/BU) here, unlike the cycle
// chart's COLUMN_OF_INDEX which folds them into one "Testing".
const LEAD_COLUMN_OF_INDEX: Record<number, string> = {
  0: "Backlog", 1: "In progress", 2: "In review",
  3: "Testing IT", 4: "Testing QA", 5: "Testing BU", 6: "Ready for release",
}
function leadStatusColumn(status: string | null): string | undefined {
  const s = status?.trim().toLowerCase()
  if (s && BLOCKED_STATUSES.has(s)) return BLOCKED_COLUMN
  if (s && ANALYSE_STATUSES.has(s)) return "Analyse"
  if (s && TODO_STATUSES.has(s)) return "To Do"
  return LEAD_COLUMN_OF_INDEX[statusIndex(status)]
}

/**
 * Twin of calcTimeInStatus that starts at the ticket's CREATION instead of its
 * first in-progress move: the Backlog column is the upstream wait the cycle
 * chart cannot show — exactly the lead − cycle difference (median 4 d but mean
 * 27 d on the 2026-07-22 audit: a long tail worth seeing). The final "Lead
 * time" point uses calcLeadTime's formula (now a median) over the same cohort
 * (every ticket done in the window — no first-in-progress requirement,
 * calcLeadTime has none), so the Médiane point equals the "Lead Time médian" card.
 */
export function calcLeadTimeInStatus(
  tickets: KanbanTicket[], transitions: StatusTransition[], teams: string[],
  from?: string, to?: string
): TimeStatusRow[] {
  const byKey = groupTransitions(transitions)
  const teamOf = new Map(tickets.map((t) => [t.issue_key, t.team]))

  const vals: Record<string, Record<string, number[]>> = {}
  for (const col of LEAD_STATUS_COLUMNS) vals[col] = {}
  const leadVals: Record<string, number[]> = {}

  const add = (team: string, per: Record<string, number>, leadTime: number) => {
    for (const col of LEAD_STATUS_COLUMNS) (vals[col][team] ??= []).push(per[col] || 0)
    ;(leadVals[team] ??= []).push(leadTime)
  }

  for (const t of tickets) {
    if (!isTerminalDone(t.status)) continue
    const group = byKey.get(t.issue_key) ?? []
    const doneStr = firstDoneDate(group) ?? t.resolution_date
    if (!inWindow(doneStr, from, to)) continue
    const createdMs = new Date(t.created_date).getTime()
    const doneMs = new Date(doneStr!).getTime()

    const per: Record<string, number> = {}
    const dwell = (status: string | null, a: number, b: number) => {
      if (b <= a) return
      const col = leadStatusColumn(status)
      if (!col) return
      per[col] = (per[col] || 0) + workingDaysHalfOpen(new Date(a), new Date(b))
    }
    if (group.length) {
      // Before its first transition the ticket sits in that transition's from_status.
      const t0 = new Date(group[0].transition_date).getTime()
      dwell(group[0].from_status, createdMs, Math.min(t0, doneMs))
      for (let i = 0; i < group.length; i++) {
        const tMs = new Date(group[i].transition_date).getTime()
        if (tMs >= doneMs) break
        const nextMs = i + 1 < group.length ? new Date(group[i + 1].transition_date).getTime() : doneMs
        dwell(group[i].to_status, Math.max(tMs, createdMs), Math.min(nextMs, doneMs))
      }
    }
    const leadTime = workingDaysBetween(new Date(createdMs), new Date(doneMs))

    add(teamOf.get(t.issue_key) || "Unknown", per, leadTime)
    add(MEDIAN_ROW, per, leadTime)
  }

  const series = [...teams, MEDIAN_ROW]
  const rows: TimeStatusRow[] = LEAD_STATUS_COLUMNS.map((col) => {
    const row: TimeStatusRow = { status: col }
    for (const team of series) row[team] = vals[col][team]?.length ? Number(median(vals[col][team]).toFixed(1)) : null
    return row
  })
  const leadRow: TimeStatusRow = { status: LEAD_TIME_ROW }
  for (const team of series) leadRow[team] = leadVals[team]?.length ? Number(median(leadVals[team]).toFixed(1)) : null
  rows.push(leadRow)
  return rows
}

// ── Flow: lead / cycle time as a time series (per bucket) ─────────────────────

export interface TrendPoint { bucket: string; [team: string]: number | string | null }

/**
 * Median lead- or cycle-time per time bucket, one series per team + a "Médiane"
 * aggregate (owner ask 22/07: a point per sprint/month, per team + median).
 *   - mode "lead"  = created → first Done (every completed ticket).
 *   - mode "cycle" = first in-progress → first Done (tickets that actually started).
 * A ticket lands in the bucket its first real Done falls into. Teams with no
 * completed ticket in a bucket get null (the line breaks, connectNulls=false).
 * The caller scopes the ticket family (Stories for 5.2/5.4, Epics for 5.3) and
 * picks the buckets (sprint fortnights or months) from the period.
 */
export function calcDurationSeries(
  tickets: KanbanTicket[], transitions: StatusTransition[],
  buckets: { label: string; from: string; to: string }[], teams: string[],
  mode: "lead" | "cycle"
): TrendPoint[] {
  const byKey = groupTransitions(transitions)
  const recs: { doneMs: number; dur: number; team: string }[] = []
  for (const t of tickets) {
    if (!isTerminalDone(t.status)) continue
    const group = byKey.get(t.issue_key) ?? []
    const doneStr = firstDoneDate(group) ?? t.resolution_date
    if (!doneStr) continue
    let startStr: string | null = t.created_date
    if (mode === "cycle") {
      startStr = firstInProgressDate(group)
      if (!startStr) continue // never started → no cycle time
    }
    recs.push({
      doneMs: new Date(doneStr).getTime(),
      dur: workingDaysBetween(new Date(startStr), new Date(doneStr)),
      team: t.team || "Unknown",
    })
  }

  const series = [...teams, MEDIAN_ROW]
  return buckets.map(({ label, from, to }) => {
    const a = new Date(from).getTime()
    const b = new Date(to).getTime() + 86_400_000 - 1
    const per: Record<string, number[]> = {}
    for (const r of recs) {
      if (r.doneMs < a || r.doneMs > b) continue
      ;(per[r.team] ??= []).push(r.dur)
      ;(per[MEDIAN_ROW] ??= []).push(r.dur)
    }
    const pt: TrendPoint = { bucket: label }
    for (const s of series) pt[s] = per[s]?.length ? Number(median(per[s]).toFixed(1)) : null
    return pt
  })
}

// ── Quality: backflow / First Time Right ──────────────────────────────────────
const unmappedSeen = new Set<string>()
/**
 * A status missing from STATUS_INDEX scores -1 and its transitions are dropped
 * from the backflow — silently, with no error. That is how most legacy
 * transitions vanished before the status mapping landed. Warn once per name so a
 * status added on the Jira side surfaces in the server logs instead of quietly
 * deleting rejections.
 */
function warnUnmapped(status: string | null): void {
  const key = status?.trim() || "(null)"
  if (unmappedSeen.has(key)) return
  unmappedSeen.add(key)
  console.warn(`[kpi] unmapped status "${key}" — add it to STATUS_INDEX in status-map.ts, its rejections are being dropped`)
}

/**
 * First Time Right + rejection breakdown over the completed tickets, grouped by
 * team. A rejection is any backward pipeline transition originating at Review or
 * later (statusIndex ≥ 2). Categories: In review / Testing / Autres (≥ 6, the
 * post-release rework). Origins in isIgnoredRejectionOrigin (legacy Resolved)
 * are skipped entirely — neither counted nor FTR-penalised (owner decision, see
 * status-map.ts).
 */
export function calcBackflow(tickets: KanbanTicket[], transitions: StatusTransition[]): BackflowKPIs {
  const rejections = emptyRejectionRecord()
  const teams: BackflowKPIs["teams"] = {}
  const detail: BackflowKPIs["rejections_detail_by_team"] = {}

  const completed = tickets.filter((t) => isTerminalDone(t.status))
  const keys = new Set(completed.map((t) => t.issue_key))
  const byKey = groupTransitions(transitions.filter((t) => keys.has(t.issue_key)))

  let ticketsWithRejection = 0
  let totalPoints = 0
  let rejectedPoints = 0

  for (const ticket of completed) {
    const team = ticket.team || "Unknown"
    const points = ticket.story_points || 0
    teams[team] ??= {
      total_tickets: 0, rejected_tickets: 0, total_points: 0, rejected_points: 0,
      rejections_by_category: emptyRejectionRecord(),
    }
    detail[team] ??= []
    teams[team].total_tickets += 1
    teams[team].total_points += points
    totalPoints += points

    const group = byKey.get(ticket.issue_key) ?? []
    const events: RejectionEvent[] = []
    let hasRejection = false

    for (const row of group) {
      const f = row.from_status
      const t = row.to_status
      if (f === t) continue
      const fi = statusIndex(f)
      const ti = statusIndex(t)
      if (fi === -1) warnUnmapped(f)
      if (ti === -1) warnUnmapped(t)
      if (fi === -1 || ti === -1 || ti >= fi || fi < 2) continue // only real backflows
      // Legacy Resolved: moving out of it was normal progression (Resolved→
      // Testing_BU) — skip before counting so it never taints FTR/Autres.
      if (isIgnoredRejectionOrigin(f)) continue
      const category = rejectionCategory(fi)
      if (!category) continue
      hasRejection = true
      rejections[category] += 1
      teams[team].rejections_by_category[category] += 1
      events.push({ status: t, from_status: f || "Unknown", transition_date: row.transition_date, category })
    }

    if (hasRejection) {
      ticketsWithRejection += 1
      teams[team].rejected_tickets += 1
      teams[team].rejected_points += points
      rejectedPoints += points
    }
    if (events.length) {
      detail[team].push({
        issue_key: ticket.issue_key,
        summary: ticket.summary,
        current_status: ticket.status,
        rejections: events,
      } satisfies GroupedRejectedTicket)
    }
  }

  const total = completed.length
  const ftr = total > 0 ? Math.max(0, ((total - ticketsWithRejection) / total) * 100) : 100
  const ftrPts = totalPoints > 0 ? Math.max(0, ((totalPoints - rejectedPoints) / totalPoints) * 100) : 100

  return {
    first_time_right_pct: ftr,
    first_time_right_points_pct: ftrPts,
    rejections_by_category: rejections,
    rejections_detail_by_team: detail,
    teams,
    total_tickets: total,
    tickets_with_rejection: ticketsWithRejection,
  }
}

// ── util ──────────────────────────────────────────────────────────────────────
function avg(xs: number[]): number {
  if (!xs.length) return 0
  return xs.reduce((a, b) => a + b, 0) / xs.length
}

/**
 * Median of a distribution (owner decision 22/07: the durations are reported as
 * medians, not means — less sensitive to the long tail of outlier tickets).
 * Computed on the raw per-ticket values, never on pre-aggregated sub-totals.
 * Empty → 0, like avg(), so an empty cohort stays a real 0 the card can gate on.
 */
export function median(xs: number[]): number {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
