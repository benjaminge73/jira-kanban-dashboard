/**
 * Budget computations (billed vs planned man-days), pure so they stay testable —
 * the server action only fetches and hands the arrays over.
 *
 * Every figure is clipped to the selected window and prorated on working days:
 * a monthly entry that half-overlaps a sprint counts for half its working days,
 * and a month's planned budget counts only for the days actually covered. Without
 * that, a two-week sprint would show a whole month of billed days, and the
 * running month would compare a few days billed against a full month planned.
 */

import {
  addDays, endOfMonth, endOfQuarter, endOfYear, format, getISOWeek, getISOWeekYear, parseISO,
  startOfISOWeek, startOfMonth,
} from "date-fns"
import type { BilledDayEntry, BudgetChartPoint, PlannedRate } from "../../types/financial"
import { parseQuarterPreset, type ResolvedPeriod } from "../period"
import { getWorkingDaysInRange } from "./working-days"

const iso = (d: Date) => format(d, "yyyy-MM-dd")
const round1 = (n: number) => Number(n.toFixed(1))
const maxStr = (a: string, b: string) => (a > b ? a : b)
const minStr = (a: string, b: string) => (a < b ? a : b)

/** Share of `value` (spread over [start, end]) falling in [from, to], on working days. */
function prorate(value: number, start: string, end: string, from: string, to: string): number {
  const a = maxStr(start, from)
  const b = minStr(end, to)
  if (a > b) return 0
  const total = getWorkingDaysInRange(start, end)
  return total > 0 ? (value * getWorkingDaysInRange(a, b)) / total : 0
}

/** Planned man-days of a squad over [from, to]: each monthly budget prorated on working days. */
export function plannedForRange(team: string, from: string, to: string, rates: PlannedRate[]): number {
  let sum = 0
  for (const r of rates) {
    if (r.team !== team) continue
    const end = r.effective_to ?? iso(endOfMonth(parseISO(r.effective_from)))
    sum += prorate(r.daily_rate, r.effective_from, end, from, to)
  }
  return sum
}

/** Billed man-days of a squad over [from, to]: each entry prorated on working days. */
export function billedForRange(team: string, from: string, to: string, entries: BilledDayEntry[]): number {
  let sum = 0
  for (const e of entries) {
    if (e.team === team) sum += prorate(e.billed_days, e.start_date, e.end_date, from, to)
  }
  return sum
}

export interface BudgetMetrics {
  totalBilled: number
  totalPlanned: number
  /** (billed − planned) / planned, in %. 0 when nothing is planned. */
  gapPct: number
  /** billed / planned, in %. 0 when nothing is planned. */
  burnRate: number
}

/**
 * Totals over [from, to]. The planned side stops where the billed data stops
 * (today for the running period), so both sides cover the same days.
 */
export function budgetMetrics(
  billed: BilledDayEntry[], rates: PlannedRate[], teams: string[], from: string, to: string
): BudgetMetrics {
  const asOf = billed.reduce((m, e) => maxStr(m, e.end_date), "")
  const plannedTo = asOf ? minStr(to, asOf) : to
  let totalBilled = 0
  let totalPlanned = 0
  for (const team of teams) {
    totalBilled += billedForRange(team, from, to, billed)
    totalPlanned += plannedForRange(team, from, plannedTo, rates)
  }
  return {
    totalBilled: round1(totalBilled),
    totalPlanned: round1(totalPlanned),
    gapPct: totalPlanned > 0 ? round1(((totalBilled - totalPlanned) / totalPlanned) * 100) : 0,
    burnRate: totalPlanned > 0 ? Math.round((totalBilled / totalPlanned) * 100) : 0,
  }
}

/**
 * The window to compare the cards against, or null when there is none.
 *
 * Same rule as the Flow/Quality cards: calendar-aligned for the quarter/year
 * presets (`period.prev`), else the equal-duration slice just before. And it
 * must start at/after `dataSince`: before that there is no data, and an empty
 * window would read as a real 0 — so it is null, never a fake 0.
 */
export function budgetComparisonWindow(
  period: Pick<ResolvedPeriod, "from" | "to" | "prev">, dataSince: string
): { from: string; to: string } | null {
  let past = period.prev
  if (!past) {
    const f = parseISO(period.from).getTime()
    const dur = parseISO(period.to).getTime() - f
    const pastTo = new Date(f - 86_400_000)
    past = { from: iso(new Date(pastTo.getTime() - dur)), to: iso(pastTo) }
  }
  return past.from >= dataSince ? past : null
}

/**
 * How far the forecast (planned-only dashed lines) may extend: to the end of the
 * calendar quarter/year for those presets — the window itself is clamped to
 * today, so it would never reach into the future — else the window's own end
 * (a custom range may already lie in the future).
 */
export function forecastEnd(period: Pick<ResolvedPeriod, "preset" | "to">, now: Date): string {
  const pq = parseQuarterPreset(period.preset)
  if (pq) return iso(endOfQuarter(new Date(pq.year, (pq.quarter - 1) * 3, 1)))
  if (period.preset === "year") return iso(endOfYear(now))
  if (period.preset === "quarter") return iso(endOfQuarter(now))
  return period.to
}

/** Calendar buckets (ISO weeks or months) after `after`, up to `to`, for the forecast. */
function futureBuckets(view: "week" | "month", after: string, to: string) {
  const out: { label: string; start: string; end: string }[] = []
  let cursor = addDays(parseISO(after), 1)
  const limit = parseISO(to)
  // Capped: forecastTo is bounded upstream (resolvePeriod), this is a second fence.
  while (cursor <= limit && out.length < 60) {
    const natural = view === "week" ? addDays(startOfISOWeek(cursor), 6) : endOfMonth(cursor)
    const end = natural < limit ? natural : limit
    const label = view === "week"
      ? `S${String(getISOWeek(cursor)).padStart(2, "0")} ${getISOWeekYear(cursor)}`
      : format(startOfMonth(cursor), "MMM yyyy")
    out.push({ label, start: iso(cursor), end: iso(end) })
    cursor = addDays(end, 1)
  }
  return out
}

/**
 * Cumulative billed vs planned, one point per week or month of [from, to], one
 * `<team>_billed` / `<team>_planned` pair per squad plus `Total_*`.
 * With `forecastTo`, planned-only points continue after the last billed period.
 */
export function budgetEvolution(params: {
  billed: BilledDayEntry[]
  rates: PlannedRate[]
  teams: string[]
  view: "week" | "month"
  from: string
  to: string
  forecastTo?: string
}): BudgetChartPoint[] {
  const { billed, rates, teams, view, from, to, forecastTo } = params
  const periods = new Map<string, { start: string; end: string; entries: BilledDayEntry[] }>()
  for (const e of billed) {
    if (e.period_type !== view || e.end_date < from || e.start_date > to) continue
    const p = periods.get(e.period_label) ?? { start: e.start_date, end: e.end_date, entries: [] }
    p.entries.push(e)
    periods.set(e.period_label, p)
  }
  const sorted = [...periods.entries()].sort((a, b) => a[1].start.localeCompare(b[1].start))
  if (sorted.length === 0) return []

  const cumBilled = Object.fromEntries(teams.map((t) => [t, 0]))
  const cumPlanned = Object.fromEntries(teams.map((t) => [t, 0]))
  const result: BudgetChartPoint[] = []

  for (const [label, p] of sorted) {
    const start = maxStr(p.start, from)
    const end = minStr(p.end, to)
    if (getWorkingDaysInRange(start, end) === 0) continue
    const point: BudgetChartPoint = { period: label, order: result.length, period_start: start, period_end: end }
    let totalBilled = 0
    let totalPlanned = 0
    for (const team of teams) {
      cumBilled[team] += billedForRange(team, start, end, p.entries)
      cumPlanned[team] += plannedForRange(team, start, end, rates)
      point[`${team}_billed`] = round1(cumBilled[team])
      point[`${team}_planned`] = round1(cumPlanned[team])
      totalBilled += cumBilled[team]
      totalPlanned += cumPlanned[team]
    }
    point.Total_billed = round1(totalBilled)
    point.Total_planned = round1(totalPlanned)
    result.push(point)
  }

  if (forecastTo && result.length > 0) {
    const last = result[result.length - 1]
    // The running week/month stops at today: its remaining days would come back as
    // a second bucket with the same label (a duplicate x-axis category). Their
    // planned budget is carried into the next bucket instead, so the cumulative
    // stays exact.
    let carryFrom: string | null = null
    for (const b of futureBuckets(view, last.period_end as string, forecastTo)) {
      if (b.label === last.period) { carryFrom = b.start; continue }
      const plannedFrom = carryFrom ?? b.start
      carryFrom = null
      const point: BudgetChartPoint = { period: b.label, order: result.length, period_start: b.start, period_end: b.end }
      let totalPlanned = 0
      for (const team of teams) {
        cumPlanned[team] += plannedForRange(team, plannedFrom, b.end, rates)
        point[`${team}_planned`] = round1(cumPlanned[team])
        totalPlanned += cumPlanned[team]
      }
      point.Total_planned = round1(totalPlanned)
      result.push(point)
    }
  }

  return result
}
