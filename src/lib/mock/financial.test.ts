import { describe, it, expect } from "vitest"
import { addMonths, endOfYear, format, startOfQuarter } from "date-fns"
import { getWorkingDaysInRange } from "../financial/working-days"
import { TEAM_ORDER } from "../teams"
import { demoDataSince } from "./generator"
import { filterBilledDays, generateDemoFinancials } from "./financial"

// No hardcoded date: the data must stay valid whatever today is, so every
// assertion is relative to `now`, replayed today and 3, 6 and 12 months ahead.
const TODAY = new Date()
const NOWS = [0, 3, 6, 12].map((m) => addMonths(TODAY, m))
const iso = (d: Date) => format(d, "yyyy-MM-dd")
const sum = (xs: { billed_days: number }[]) => xs.reduce((s, e) => s + e.billed_days, 0)

describe("generateDemoFinancials", () => {
  it("is deterministic for a given now", () => {
    expect(generateDemoFinancials(TODAY)).toEqual(generateDemoFinancials(TODAY))
  })

  it("keeps a month's figures when now moves on (the history does not drift)", () => {
    const a = generateDemoFinancials(TODAY)
    const b = generateDemoFinancials(addMonths(TODAY, 1))
    const closed = (e: { period_type: string; end_date: string }) =>
      e.period_type === "month" && e.end_date < iso(startOfQuarter(TODAY))
    const before = a.billed.filter((e) => closed(e) && e.start_date >= demoDataSince(addMonths(TODAY, 1)))
    expect(before.length).toBeGreaterThan(0)
    for (const e of before) {
      const same = b.billed.find((x) => x.period_type === "month" && x.team === e.team && x.start_date === e.start_date)
      expect(same?.billed_days).toBe(e.billed_days)
    }
  })

  for (const now of NOWS) {
    describe(`now = ${iso(now)}`, () => {
      const { billed, plannedRates } = generateDemoFinancials(now)
      const since = demoDataSince(now)
      const today = iso(now)

      it("covers the generator window, from demoDataSince to today, never the future", () => {
        expect(billed.length).toBeGreaterThan(0)
        expect(billed.map((e) => e.start_date).sort()[0]).toBe(since)
        for (const e of billed) {
          expect(e.start_date >= since).toBe(true)
          expect(e.end_date <= today).toBe(true)
          expect(e.start_date <= e.end_date).toBe(true)
        }
      })

      it("has billed days for every squad in the current quarter and the current month", () => {
        const range = { from: iso(startOfQuarter(now)), to: today }
        // A quarter's first days can all be days off (Jan 1st then a weekend):
        // nothing can be billed then, so the expectation follows the working days.
        const hasWorkingDay = getWorkingDaysInRange(range.from, range.to) > 0
        for (const team of TEAM_ORDER) {
          const q = filterBilledDays(billed, "month", range).filter((e) => e.team === team)
          if (hasWorkingDay) expect(sum(q), team).toBeGreaterThan(0)
          else expect(sum(q), team).toBe(0)
        }
        const weeks = filterBilledDays(billed, "week", range)
        // The week straddling the quarter boundary overlaps it, so there is always one.
        expect(weeks.length).toBeGreaterThan(0)
      })

      it("plans every squad's budget from the window start to the end of the year", () => {
        for (const team of TEAM_ORDER) {
          const rates = plannedRates.filter((r) => r.team === team)
          expect(rates[0].effective_from).toBe(since)
          expect(rates.at(-1)?.effective_to).toBe(iso(endOfYear(now)))
          for (const r of rates) expect(r.daily_rate).toBeGreaterThan(0)
        }
      })

      it("weekly and monthly views agree on the total (same daily figures)", () => {
        const weekly = sum(billed.filter((e) => e.period_type === "week"))
        const monthly = sum(billed.filter((e) => e.period_type === "month"))
        // Each entry is rounded to 0.1, hence a small tolerance.
        expect(Math.abs(weekly - monthly)).toBeLessThan(0.05 * billed.length)
      })
    })
  }

  it("is plausible: gaps to the plan differ by squad, and the season shows", () => {
    const { billed, plannedRates } = generateDemoFinancials(TODAY)
    const months = billed.filter((e) => e.period_type === "month" && e.end_date.slice(8) >= "28")
    const ratio = (team: string) => {
      const b = sum(months.filter((e) => e.team === team))
      const p = months
        .filter((e) => e.team === team)
        .reduce((s, e) => s + (plannedRates.find((r) => r.team === team && r.effective_from === e.start_date)?.daily_rate ?? 0), 0)
      return b / p
    }
    const ratios = TEAM_ORDER.map(ratio)
    expect(Math.max(...ratios) - Math.min(...ratios)).toBeGreaterThan(0.1)
    for (const r of ratios) expect(r).toBeGreaterThan(0.7)
    for (const r of ratios) expect(r).toBeLessThan(1.3)

    // August (holidays) is planned lower than October for every squad.
    for (const team of TEAM_ORDER) {
      const rates = plannedRates.filter((r) => r.team === team)
      const aug = rates.find((r) => r.effective_from.slice(5, 7) === "08")
      const oct = rates.find((r) => r.effective_from.slice(5, 7) === "10")
      if (aug && oct) expect(aug.daily_rate).toBeLessThan(oct.daily_rate)
    }
  })
})

describe("filterBilledDays", () => {
  it("keeps the requested granularity and the entries overlapping the range", () => {
    const { billed } = generateDemoFinancials(TODAY)
    const from = iso(startOfQuarter(TODAY))
    const out = filterBilledDays(billed, "week", { from, to: iso(TODAY) })
    expect(out.every((e) => e.period_type === "week" && e.end_date >= from)).toBe(true)
  })
})
