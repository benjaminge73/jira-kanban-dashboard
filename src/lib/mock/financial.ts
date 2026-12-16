/**
 * Demo budget data: man-days billed (weekly + monthly) and the planned monthly
 * budget, per squad.
 *
 * Pure and deterministic, like the ticket generator: every random draw is seeded
 * by (squad, month) or (squad, week), so a given month always gets the same
 * figures whatever `now` is — the history does not move as days go by, only the
 * window does. No hardcoded date: the window runs from `demoDataSince(now)` (same
 * as the tickets) to today for the billed days, and to the end of the current
 * year for the planned budget (so the forecast has something to extend into).
 */

import {
  addDays, eachMonthOfInterval, endOfMonth, endOfYear, format, getISOWeek, getISOWeekYear,
  parseISO, startOfISOWeek,
} from "date-fns"
import type { BilledDayEntry, DateRange, PlannedRate } from "@/types/financial"
import { getWorkingDaysInRange } from "../financial/working-days"
import { TEAM_ORDER } from "../teams"
import { demoDataSince } from "./generator"

/** mulberry32 — same tiny seeded PRNG as the ticket generator. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
/** One deterministic draw in [lo, hi) for a (squad, date key) pair. */
function draw(teamIdx: number, key: string, salt: number, lo: number, hi: number): number {
  let h = 2166136261 ^ salt
  for (const c of `${teamIdx}|${key}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return lo + rng(h)() * (hi - lo)
}

/**
 * Activity by calendar month (index 0 = January): summer and the end-of-year
 * holidays are quiet, spring and autumn are busy. Applies to both the plan and
 * what is actually billed — the plan anticipates the holidays.
 */
const SEASONALITY = [0.9, 0.95, 1.05, 1.05, 1.0, 0.95, 0.75, 0.6, 1.0, 1.1, 1.05, 0.8]

/**
 * One profile per demo squad (TEAM_ORDER order), so the gaps to the plan differ
 * from one squad to the next instead of all moving in lockstep:
 *  - base: planned man-days in an average month;
 *  - bias: systematic gap billed vs planned (+0.08 = overruns by 8 %);
 *  - swing: amplitude of a slow yearly wave on top of the bias (a squad sliding
 *    over then back under its budget). Keyed on the calendar month, not on the
 *    window start, so a month's figures do not change when the window moves;
 *  - vol: month-to-month noise around that gap.
 */
const PROFILES = [
  { base: 60, bias: 0.07, swing: 0.05, vol: 0.06 },   // overruns, more or less depending on the season
  { base: 44, bias: -0.06, swing: 0, vol: 0.04 },      // steady underconsumption
  { base: 36, bias: 0.0, swing: 0, vol: 0.16 },        // on plan on average, very irregular
  { base: 26, bias: 0.02, swing: 0, vol: 0.03 },       // on plan, very regular
  { base: 32, bias: -0.12, swing: 0.08, vol: 0.05 },   // well under, then catching up
]
const profileOf = (teamIdx: number) => PROFILES[teamIdx % PROFILES.length]

const iso = (d: Date) => format(d, "yyyy-MM-dd")
const round1 = (n: number) => Math.round(n * 10) / 10
const monthKey = (d: Date) => format(d, "yyyy-MM")

export interface DemoFinancials {
  billed: BilledDayEntry[]
  plannedRates: PlannedRate[]
}

export function generateDemoFinancials(now: Date = new Date()): DemoFinancials {
  const since = parseISO(demoDataSince(now))
  const today = iso(now)
  const teams = [...TEAM_ORDER]

  // ── Planned: one monthly budget per squad, from the window start to the end of the year.
  const plannedMonths = eachMonthOfInterval({ start: since, end: endOfYear(now) })
  const plannedRates: PlannedRate[] = []
  const plannedByKey = new Map<string, number>() // `${teamIdx}|yyyy-MM` → man-days
  let id = 1
  for (const m of plannedMonths) {
    teams.forEach((team, ti) => {
      const p = profileOf(ti)
      const value = round1(p.base * SEASONALITY[m.getMonth()] * draw(ti, monthKey(m), 1, 0.95, 1.05))
      plannedByKey.set(`${ti}|${monthKey(m)}`, value)
      plannedRates.push({ id: id++, team, daily_rate: value, effective_from: iso(m), effective_to: iso(endOfMonth(m)) })
    })
  }

  // ── Billed: a daily rate per (squad, month), modulated per week, summed into
  // both weekly and monthly entries — so the two views always agree.
  const dailyRate = (ti: number, day: Date): number => {
    const m = monthKey(day)
    const planned = plannedByKey.get(`${ti}|${m}`) ?? 0
    const p = profileOf(ti)
    const gap = p.bias + p.swing * Math.sin((2 * Math.PI * (day.getFullYear() * 12 + day.getMonth())) / 12 + ti) + draw(ti, m, 2, -p.vol, p.vol)
    const wd = getWorkingDaysInRange(`${m}-01`, iso(endOfMonth(day)))
    return wd > 0 ? (planned * (1 + gap)) / wd : 0
  }
  const weekFactor = (ti: number, monday: Date) => draw(ti, iso(monday), 3, 0.85, 1.15)
  /** Billed man-days of a squad over [from, to] (both clipped to the window by the caller). */
  const billedOver = (ti: number, from: Date, to: Date): number => {
    let sum = 0
    for (let d = from; d <= to; d = addDays(d, 1)) {
      if (getWorkingDaysInRange(iso(d), iso(d)) === 0) continue
      sum += dailyRate(ti, d) * weekFactor(ti, startOfISOWeek(d))
    }
    return sum
  }

  const billed: BilledDayEntry[] = []
  const todayDate = parseISO(today)
  const clipEnd = (d: Date) => (d > todayDate ? todayDate : d)

  // Weeks (ISO, Monday → Sunday), clipped to [since, today].
  for (let monday = startOfISOWeek(since); monday <= todayDate; monday = addDays(monday, 7)) {
    const start = monday < since ? since : monday
    const end = clipEnd(addDays(monday, 6))
    if (getWorkingDaysInRange(iso(start), iso(end)) === 0) continue
    const label = `S${String(getISOWeek(monday)).padStart(2, "0")} ${getISOWeekYear(monday)}`
    teams.forEach((team, ti) => {
      billed.push({
        id: id++, period_type: "week", period_label: label, team,
        billed_days: round1(billedOver(ti, start, end)),
        year: getISOWeekYear(monday), week_number: getISOWeek(monday), month_number: monday.getMonth() + 1,
        start_date: iso(start), end_date: iso(end),
      })
    })
  }

  // Months, the running one stopping at today.
  for (const m of eachMonthOfInterval({ start: since, end: todayDate })) {
    const end = clipEnd(endOfMonth(m))
    if (getWorkingDaysInRange(iso(m), iso(end)) === 0) continue
    teams.forEach((team, ti) => {
      billed.push({
        id: id++, period_type: "month", period_label: format(m, "MMM yyyy"), team,
        billed_days: round1(billedOver(ti, m, end)),
        year: m.getFullYear(), week_number: null, month_number: m.getMonth() + 1,
        start_date: iso(m), end_date: iso(end),
      })
    })
  }

  return { billed, plannedRates }
}

/** Entries of one granularity overlapping the range (a boundary period is kept whole). */
export function filterBilledDays(
  entries: BilledDayEntry[], periodType: "week" | "month", range?: DateRange
): BilledDayEntry[] {
  return entries.filter((e) =>
    e.period_type === periodType &&
    (!range?.from || e.end_date >= range.from) &&
    (!range?.to || e.start_date <= range.to)
  )
}
