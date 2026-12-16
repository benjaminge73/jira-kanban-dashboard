// Period resolution — turns the sidebar selection into either a *sprint scope*
// (sprint / quarter / year presets) or a *pure date range* (custom picker), plus
// a date window used by every date-based KPI (lead/cycle/FTR/epics/bugs).

import {
  startOfQuarter, endOfQuarter, subQuarters, startOfYear, endOfYear, subYears, addYears, format,
} from "date-fns"
import {
  getActiveSprints, getPreviousSprints, getSprintsForQuarter, getSprintsForYear,
  parseSprintQuarter, type SprintInfo,
} from "./sprints"

/** Parameterized quarter preset, e.g. "quarter:2025-4" (owner feedback: 4 chips). */
export type QuarterPreset = `quarter:${number}-${number}`
export type PeriodPreset =
  | "year" | "quarter" | "prev-quarter" | "sprint-current" | "sprint-past" | "custom"
  | QuarterPreset

/** Parses "quarter:2025-4" → { year: 2025, quarter: 4 }, else null. */
export function parseQuarterPreset(preset: string | undefined): { year: number; quarter: number } | null {
  const m = /^quarter:(\d{4})-([1-4])$/.exec(preset ?? "")
  return m ? { year: Number(m[1]), quarter: Number(m[2]) } : null
}

/** Selection applied when the URL carries none: the current quarter's chip. */
export function defaultPreset(now: Date = new Date()): QuarterPreset {
  return `quarter:${now.getFullYear()}-${Math.floor(now.getMonth() / 3) + 1}`
}

export interface ResolvedPeriod {
  preset: PeriodPreset
  /** true for sprint/quarter/year presets, false for the custom date picker. */
  usesSprintLogic: boolean
  /** Sprint ids in scope (empty for custom). Used by velocity / spillover. */
  sprintIds: number[]
  /** Inclusive date window (yyyy-MM-dd) used by date-based KPIs. */
  from: string
  to: string
  /**
   * The window to compare against, for the coloured "vs previous period" frame.
   * Set only for the calendar presets (year / quarter / prev-quarter), where the
   * comparison must be the previous *calendar* period (Q1 for a Q2 selection),
   * not an equal-duration slice — that slice starts one day before Q1 and trips
   * the dataSince gate. Undefined for sprint / custom presets: kpis.ts falls back
   * to its duration-based pastWindow() there.
   */
  prev?: { from: string; to: string }
}

const iso = (d: Date) => format(d, "yyyy-MM-dd")

function windowOfSprints(sprints: SprintInfo[], now: Date): { from: string; to: string } {
  const starts = sprints.map((s) => s.startDate).filter(Boolean).map((d) => new Date(d as string).getTime())
  const ends = sprints
    .map((s) => s.completeDate || s.endDate)
    .filter(Boolean)
    .map((d) => new Date(d as string).getTime())
  const from = starts.length ? new Date(Math.min(...starts)) : startOfYear(now)
  const to = ends.length ? new Date(Math.max(...ends)) : now
  return { from: iso(from), to: iso(to) }
}

/**
 * One selectable chip of the sidebar's PÉRIODE block. Every preset (quarter /
 * year / sprint) renders with the same typography: label (client-side i18n),
 * value (e.g. "26.Q3"), date range underneath (owner feedback: uniform chips).
 */
export interface PeriodChip {
  preset: string
  /** Mono value line: "26.Q3" · "2026" · "26.Q3·S1". */
  value: string
  /** "01/07 – 21/07" — in-progress calendar windows are clamped to today. */
  dates: string
  /** Window starts before dataSince → no complete snapshot: selection blocked. */
  disabled?: boolean
}

export interface PeriodLabels {
  /** Current quarter + the 3 before it, newest first (4 chips). */
  quarters: PeriodChip[]
  year: PeriodChip
  sprintCurrent: PeriodChip
  sprintPast: PeriodChip
}

function sprintShort(name: string): string {
  const m = /S\s*(\d+)/i.exec(name)
  const q = parseSprintQuarter(name)
  if (q && m) return `${String(q.year).slice(2)}.Q${q.quarter}·S${m[1]}`
  if (q) return `${String(q.year).slice(2)}.Q${q.quarter}`
  return name.slice(0, 12)
}

const ddmm = (d: Date) => format(d, "dd/MM")

/**
 * Chips shown in the sidebar's PÉRIODE block. `dataSince` greys out the
 * quarters that start before the snapshot is complete (same `from >= dataSince`
 * rule as pastIsComparable in kpis.ts) — blocked, not crashed, no fake 0.
 */
export function periodSubLabels(
  registry: Map<number, SprintInfo>, dataSince: string, now: Date = new Date()
): PeriodLabels {
  const clamp = (d: Date) => (d > now ? now : d)
  const quarters: PeriodChip[] = []
  for (let i = 0; i < 4; i++) {
    const d = subQuarters(now, i)
    const y = d.getFullYear()
    const q = Math.floor(d.getMonth() / 3) + 1
    const from = startOfQuarter(d)
    quarters.push({
      preset: `quarter:${y}-${q}`,
      value: `${String(y).slice(2)}.Q${q}`,
      dates: `${ddmm(from)} – ${ddmm(clamp(endOfQuarter(d)))}`,
      disabled: iso(from) < dataSince,
    })
  }

  // The dates are the window resolvePeriod() really applies — the union of every
  // board's sprint — not those of one board: parallel boards can be offset by a
  // week, and a chip showing a single board's dates would not match the charts.
  const sprintChip = (preset: string, group: SprintInfo[], label: SprintInfo | undefined, clampToNow: boolean): PeriodChip => {
    const dated = group.filter((s) => s.startDate && (s.completeDate || s.endDate))
    let dates = ""
    if (dated.length) {
      const w = windowOfSprints(dated, now)
      const to = clampToNow && w.to > iso(now) ? iso(now) : w.to
      dates = `${ddmm(new Date(w.from))} – ${ddmm(new Date(to))}`
    }
    return { preset, value: label ? sprintShort(label.name) : "—", dates }
  }
  const activeAll = getActiveSprints(registry)
  const pastAll = getPreviousSprints(registry, now)
  const past = [...pastAll].sort(
    (a, b) => new Date(b.completeDate || b.endDate || 0).getTime() - new Date(a.completeDate || a.endDate || 0).getTime()
  )[0]

  return {
    quarters,
    year: {
      preset: "year",
      value: String(now.getFullYear()),
      dates: `${ddmm(startOfYear(now))} – ${ddmm(now)}`,
      disabled: iso(startOfYear(now)) < dataSince,
    },
    sprintCurrent: sprintChip("sprint-current", activeAll, activeAll[0], true),
    sprintPast: sprintChip("sprint-past", pastAll, past, false),
  }
}

export function resolvePeriod(
  params: { period?: string; from?: string; to?: string },
  registry: Map<number, SprintInfo>,
  now: Date = new Date()
): ResolvedPeriod {
  const preset = (params.period as PeriodPreset) || (params.from || params.to ? "custom" : defaultPreset(now))

  if (preset === "custom") {
    // from/to come straight from the URL of a public page: keep only real
    // yyyy-MM-dd dates, clamped to five years back / one year ahead. Every chart
    // loops over the window (one bucket per fortnight or week), so an absurd
    // range like 0001-01-01 → 9999-12-31 would otherwise pin the server.
    const lo = iso(subYears(now, 5))
    const hi = iso(addYears(now, 1))
    const clean = (v: string | undefined, fallback: string) => {
      if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) return fallback
      return v < lo ? lo : v > hi ? hi : v
    }
    let from = clean(params.from, iso(startOfYear(now)))
    let to = clean(params.to, iso(now))
    if (from > to) [from, to] = [to, from]
    return { preset: "custom", usesSprintLogic: false, sprintIds: [], from, to }
  }

  let sprints: SprintInfo[] = []
  let from: string
  let to: string
  // Comparison window — calendar-aligned for the quarter/year presets (see the
  // `prev` doc on ResolvedPeriod). Left undefined for sprint presets.
  let prev: { from: string; to: string } | undefined
  const quarterWindow = (d: Date) => ({ from: iso(startOfQuarter(d)), to: iso(endOfQuarter(d)) })
  const yearWindow = (d: Date) => ({ from: iso(startOfYear(d)), to: iso(endOfYear(d)) })

  // Parameterized quarter chip ("quarter:2026-2"): same resolution as the old
  // quarter/prev-quarter presets, for any of the 4 sidebar quarters.
  const pq = parseQuarterPreset(preset)
  if (pq) {
    const d = new Date(pq.year, (pq.quarter - 1) * 3, 1)
    sprints = getSprintsForQuarter(registry, pq.year, pq.quarter)
    from = iso(startOfQuarter(d))
    to = iso(endOfQuarter(d))
    prev = quarterWindow(subQuarters(d, 1))
    const today = iso(now)
    if (to > today) to = today
    sprints = sprints.filter((s) => !s.startDate || iso(new Date(s.startDate)) <= today)
    return { preset, usesSprintLogic: true, sprintIds: sprints.map((s) => s.id).sort((a, b) => a - b), from, to, prev }
  }

  switch (preset) {
    case "year": {
      sprints = getSprintsForYear(registry, now.getFullYear())
      from = iso(startOfYear(now))
      to = iso(endOfYear(now))
      prev = yearWindow(subYears(now, 1))
      break
    }
    case "quarter": {
      const q = Math.floor(now.getMonth() / 3) + 1
      sprints = getSprintsForQuarter(registry, now.getFullYear(), q)
      from = iso(startOfQuarter(now))
      to = iso(endOfQuarter(now))
      prev = quarterWindow(subQuarters(now, 1))
      break
    }
    case "prev-quarter": {
      const prevQ = subQuarters(now, 1)
      const q = Math.floor(prevQ.getMonth() / 3) + 1
      sprints = getSprintsForQuarter(registry, prevQ.getFullYear(), q)
      from = iso(startOfQuarter(prevQ))
      to = iso(endOfQuarter(prevQ))
      // The comparison is the quarter before the selected one (Q1 for a Q2 selection).
      prev = quarterWindow(subQuarters(now, 2))
      break
    }
    case "sprint-current": {
      sprints = getActiveSprints(registry)
      ;({ from, to } = windowOfSprints(sprints, now))
      break
    }
    case "sprint-past": {
      sprints = getPreviousSprints(registry, now)
      ;({ from, to } = windowOfSprints(sprints, now))
      break
    }
    default: {
      sprints = getActiveSprints(registry)
      ;({ from, to } = windowOfSprints(sprints, now))
    }
  }

  // An in-progress period must not reach into the future. Two halves, both
  // no-ops for the finished presets (prev-quarter / sprint-past):
  //
  // 1. The date window. Left unclamped, "current year" reported a 12-month
  //    window on 6 months of data — and pastWindow() derives the comparison
  //    span from this duration, so the previous period was mis-sized too.
  // 2. The sprint scope, which drives velocity, spillover and the chart
  //    buckets. getSprintsForYear/Quarter return every sprint of the period,
  //    including ones that have not started: each scores 0 story points, drags
  //    the averages down and adds empty columns to the charts.
  //
  // The custom picker returns earlier and is never clamped: an explicit choice wins.
  const today = iso(now)
  if (to > today) to = today
  sprints = sprints.filter((s) => !s.startDate || iso(new Date(s.startDate)) <= today)

  return { preset, usesSprintLogic: true, sprintIds: sprints.map((s) => s.id).sort((a, b) => a - b), from, to, prev }
}
