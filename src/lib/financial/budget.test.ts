import { describe, expect, it } from "vitest"
import type { BilledDayEntry, PlannedRate } from "../../types/financial"
import { billedForRange, budgetComparisonWindow, budgetEvolution, budgetMetrics, forecastEnd, plannedForRange } from "./budget"

// Fixed inputs on purpose: these are pure calculations, not the demo window.
const T = "Squad Checkout"

function rate(from: string, to: string, v: number, team = T): PlannedRate {
  return { id: 1, team, daily_rate: v, effective_from: from, effective_to: to }
}
function entry(o: Partial<BilledDayEntry>): BilledDayEntry {
  return {
    id: 1, period_type: "month", period_label: "Mar 2026", team: T, billed_days: 22,
    year: 2026, week_number: null, month_number: 3, start_date: "2026-03-01", end_date: "2026-03-31", ...o,
  }
}

// March 2026: 22 working days. Mon 2026-03-02 → Fri 2026-03-13: 10 working days.
const MARCH = rate("2026-03-01", "2026-03-31", 44)

describe("plannedForRange / billedForRange", () => {
  it("prorate a monthly figure on the working days of the range", () => {
    expect(plannedForRange(T, "2026-03-02", "2026-03-13", [MARCH])).toBeCloseTo(20)
    expect(billedForRange(T, "2026-03-02", "2026-03-13", [entry({})])).toBeCloseTo(10)
  })

  it("ignore other squads and non-overlapping periods", () => {
    expect(plannedForRange(T, "2026-04-01", "2026-04-30", [MARCH])).toBe(0)
    expect(plannedForRange(T, "2026-03-01", "2026-03-31", [rate("2026-03-01", "2026-03-31", 44, "Squad Data")])).toBe(0)
  })
})

describe("budgetMetrics", () => {
  it("compares billed and planned over the same days (planned stops where billed data stops)", () => {
    // Running month: billed up to Fri 13 (10 wd), 12 man-days.
    const billed = [entry({ end_date: "2026-03-13", billed_days: 12 })]
    const m = budgetMetrics(billed, [MARCH], [T], "2026-03-01", "2026-03-31")
    expect(m.totalBilled).toBe(12)
    expect(m.totalPlanned).toBe(20)
    expect(m.gapPct).toBe(-40)
    expect(m.burnRate).toBe(60)
  })

  it("answers 0, not NaN, when nothing is planned", () => {
    const m = budgetMetrics([entry({})], [], [T], "2026-03-01", "2026-03-31")
    expect(m.gapPct).toBe(0)
    expect(m.burnRate).toBe(0)
  })
})

describe("budgetComparisonWindow", () => {
  it("uses the calendar-aligned previous period when the preset gives one", () => {
    const prev = { from: "2026-01-01", to: "2026-03-31" }
    expect(budgetComparisonWindow({ from: "2026-04-01", to: "2026-06-30", prev }, "2025-10-01")).toEqual(prev)
  })

  it("falls back to the equal-duration slice just before", () => {
    expect(budgetComparisonWindow({ from: "2026-03-16", to: "2026-03-29" }, "2025-10-01"))
      .toEqual({ from: "2026-03-02", to: "2026-03-15" })
  })

  it("is null (never a fake 0) when the previous window starts before dataSince", () => {
    expect(budgetComparisonWindow({ from: "2025-10-01", to: "2025-12-31", prev: { from: "2025-07-01", to: "2025-09-30" } }, "2025-10-01"))
      .toBeNull()
  })
})

describe("forecastEnd", () => {
  const now = new Date(2026, 4, 12)
  it("reaches the end of the calendar quarter / year for those presets", () => {
    expect(forecastEnd({ preset: "quarter:2026-2", to: "2026-05-12" }, now)).toBe("2026-06-30")
    expect(forecastEnd({ preset: "year", to: "2026-05-12" }, now)).toBe("2026-12-31")
  })
  it("keeps the window end otherwise", () => {
    expect(forecastEnd({ preset: "custom", to: "2026-08-01" }, now)).toBe("2026-08-01")
  })
})

describe("budgetEvolution", () => {
  const weeks: BilledDayEntry[] = [
    entry({ period_type: "week", period_label: "S10 2026", week_number: 10, start_date: "2026-03-02", end_date: "2026-03-08", billed_days: 5 }),
    entry({ period_type: "week", period_label: "S11 2026", week_number: 11, start_date: "2026-03-09", end_date: "2026-03-11", billed_days: 3 }),
  ]

  it("accumulates billed and planned per squad, plus the total", () => {
    const pts = budgetEvolution({ billed: weeks, rates: [MARCH], teams: [T], view: "week", from: "2026-03-01", to: "2026-03-31" })
    expect(pts.map((p) => p.period)).toEqual(["S10 2026", "S11 2026"])
    expect(pts[1][`${T}_billed`]).toBe(8)
    expect(pts[1][`${T}_planned`]).toBe(16) // 8 working days × 2/day
    expect(pts[1].Total_billed).toBe(8)
  })

  it("forecasts planned-only points without duplicating the running week", () => {
    const pts = budgetEvolution({
      billed: weeks, rates: [MARCH], teams: [T], view: "week", from: "2026-03-01", to: "2026-03-11", forecastTo: "2026-03-22",
    })
    expect(pts.map((p) => p.period)).toEqual(["S10 2026", "S11 2026", "S12 2026"])
    expect(pts[2][`${T}_billed`]).toBeUndefined()
    // Rest of S11 (Thu-Fri, 2 wd) carried into S12 (5 wd): 16 + 7 × 2.
    expect(pts[2][`${T}_planned`]).toBe(30)
  })

  it("returns nothing when there is no billed data (live mode)", () => {
    expect(budgetEvolution({ billed: [], rates: [], teams: [T], view: "month", from: "2026-03-01", to: "2026-03-31" })).toEqual([])
  })
})
