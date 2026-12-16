import { describe, it, expect } from "vitest"
import { parseQuarterPreset, periodSubLabels, resolvePeriod } from "./period"
import { buildSprintRegistry, type RawSprint } from "./sprints"

const RAW: RawSprint[] = [
  { id: 1, name: "Mobile - 26Q2.S6", state: "closed", boardId: 226, startDate: "2026-06-17T00:00:00.000Z", endDate: "2026-06-30T00:00:00.000Z", completeDate: "2026-07-01T00:00:00.000Z" },
  { id: 2, name: "Mobile - 26Q3.S1", state: "active", boardId: 226, startDate: "2026-07-08T00:00:00.000Z", endDate: "2026-07-21T00:00:00.000Z", completeDate: null },
  { id: 3, name: "DMA 26.Q3 - S1", state: "active", boardId: 119, startDate: "2026-07-06T00:00:00.000Z", endDate: "2026-07-19T00:00:00.000Z", completeDate: null },
]
const reg = buildSprintRegistry(RAW)
const now = new Date("2026-07-14T12:00:00.000Z") // Q3 2026

describe("resolvePeriod", () => {
  it("custom range → date logic, no sprint scope", () => {
    const p = resolvePeriod({ period: "custom", from: "2026-02-01", to: "2026-02-28" }, reg, now)
    expect(p.usesSprintLogic).toBe(false)
    expect(p.from).toBe("2026-02-01")
    expect(p.to).toBe("2026-02-28")
    expect(p.sprintIds).toEqual([])
  })

  it("bare from/to (no preset) is treated as custom", () => {
    const p = resolvePeriod({ from: "2026-03-01", to: "2026-03-15" }, reg, now)
    expect(p.usesSprintLogic).toBe(false)
    expect(p.preset).toBe("custom")
  })

  it("current year → window stops today, not on 31/12", () => {
    const p = resolvePeriod({ period: "year" }, reg, now)
    expect(p.usesSprintLogic).toBe(true)
    expect(p.from).toBe("2026-01-01")
    expect(p.to).toBe("2026-07-14") // today, not the end of the year
    expect(p.sprintIds.sort()).toEqual([1, 2, 3])
  })

  it("current quarter → window stops today, not on 30/09", () => {
    const p = resolvePeriod({ period: "quarter" }, reg, now)
    expect(p.from).toBe("2026-07-01")
    expect(p.to).toBe("2026-07-14")
    expect(p.sprintIds.sort()).toEqual([2, 3])
  })

  it("previous quarter → Q2 window + Q2 sprints", () => {
    const p = resolvePeriod({ period: "prev-quarter" }, reg, now)
    expect(p.from).toBe("2026-04-01")
    expect(p.to).toBe("2026-06-30")
    expect(p.sprintIds).toEqual([1])
  })

  it("current sprint → active sprints, window stops today mid-sprint", () => {
    const p = resolvePeriod({ period: "sprint-current" }, reg, now)
    expect(p.sprintIds.sort()).toEqual([2, 3])
    expect(p.from).toBe("2026-07-06") // earliest active start
    expect(p.to).toBe("2026-07-14") // today, not the 21/07 sprint end
  })

  it("previous sprint → latest closed sprint per board", () => {
    const p = resolvePeriod({ period: "sprint-past" }, reg, now)
    expect(p.sprintIds).toEqual([1])
  })

  it("defaults to the current quarter when nothing is provided", () => {
    const p = resolvePeriod({}, reg, now)
    expect(p.preset).toBe("quarter:2026-3")
  })

  // An in-progress period must not claim a window that runs into the future:
  // it would make the KPIs look like a full quarter/year had been measured, and
  // pastWindow() derives the comparison span from that duration.
  it("leaves finished periods alone — clamping is a no-op in the past", () => {
    expect(resolvePeriod({ period: "prev-quarter" }, reg, now).to).toBe("2026-06-30")
    expect(resolvePeriod({ period: "sprint-past" }, reg, now).to).toBe("2026-07-01")
  })

  it("never clamps the custom picker — an explicit choice wins", () => {
    const p = resolvePeriod({ period: "custom", from: "2026-01-01", to: "2026-12-31" }, reg, now)
    expect(p.to).toBe("2026-12-31")
  })

  // Clamping the date window is not enough: the sprint scope drives velocity,
  // spillover and the chart buckets. A sprint that has not started yet scores 0
  // story points, which drags the averages down and adds empty columns.
  it("drops sprints that have not started yet", () => {
    const withFuture = buildSprintRegistry([
      ...RAW,
      { id: 4, name: "Mobile - 26Q3.S6", state: "future", boardId: 226, startDate: "2026-09-15T00:00:00.000Z", endDate: "2026-09-29T00:00:00.000Z", completeDate: null },
    ])
    expect(resolvePeriod({ period: "year" }, withFuture, now).sprintIds).toEqual([1, 2, 3])
    expect(resolvePeriod({ period: "quarter" }, withFuture, now).sprintIds).toEqual([2, 3])
  })

  it("keeps a sprint that is under way", () => {
    // id 2 started 08/07 and ends 21/07 — in progress on 14/07, so it counts.
    expect(resolvePeriod({ period: "sprint-current" }, reg, now).sprintIds).toContain(2)
  })

  // The "vs previous period" frame needs a calendar-aligned comparison window for
  // the quarter/year presets: an equal-duration slice starts one day before the
  // real Q1 and trips the dataSince gate (kpis.ts pastIsComparable).
  describe("prev (comparison window)", () => {
    it("prev-quarter (Q2) compares against calendar Q1", () => {
      expect(resolvePeriod({ period: "prev-quarter" }, reg, now).prev).toEqual({ from: "2026-01-01", to: "2026-03-31" })
    })
    it("current quarter (Q3) compares against the full previous quarter Q2", () => {
      expect(resolvePeriod({ period: "quarter" }, reg, now).prev).toEqual({ from: "2026-04-01", to: "2026-06-30" })
    })
    it("current year compares against the full previous year", () => {
      expect(resolvePeriod({ period: "year" }, reg, now).prev).toEqual({ from: "2025-01-01", to: "2025-12-31" })
    })
    it("sprint and custom presets carry no calendar prev (kpis.ts falls back to pastWindow)", () => {
      expect(resolvePeriod({ period: "sprint-current" }, reg, now).prev).toBeUndefined()
      expect(resolvePeriod({ period: "sprint-past" }, reg, now).prev).toBeUndefined()
      expect(resolvePeriod({ period: "custom", from: "2026-02-01", to: "2026-02-28" }, reg, now).prev).toBeUndefined()
    })
  })

  // The 4 sidebar quarter chips carry a parameterized preset ("quarter:2026-2").
  describe("parameterized quarter preset", () => {
    it("parses quarter:{yyyy}-{q} and rejects everything else", () => {
      expect(parseQuarterPreset("quarter:2025-4")).toEqual({ year: 2025, quarter: 4 })
      expect(parseQuarterPreset("quarter:2025-5")).toBeNull()
      expect(parseQuarterPreset("quarter")).toBeNull()
      expect(parseQuarterPreset(undefined)).toBeNull()
    })
    it("resolves a finished quarter to its full calendar window + calendar prev", () => {
      const p = resolvePeriod({ period: "quarter:2026-2" }, reg, now)
      expect(p.usesSprintLogic).toBe(true)
      expect(p.from).toBe("2026-04-01")
      expect(p.to).toBe("2026-06-30")
      expect(p.prev).toEqual({ from: "2026-01-01", to: "2026-03-31" })
      expect(p.sprintIds).toEqual([1])
    })
    it("clamps the in-progress quarter to today, like the old preset", () => {
      const p = resolvePeriod({ period: "quarter:2026-3" }, reg, now)
      expect(p.from).toBe("2026-07-01")
      expect(p.to).toBe("2026-07-14")
      expect(p.sprintIds.sort()).toEqual([2, 3])
    })
  })
})

describe("periodSubLabels (sidebar chips)", () => {
  const dataSince = "2026-01-01"
  const labels = periodSubLabels(reg, dataSince, now)

  it("returns the current quarter + the 3 before it, newest first", () => {
    expect(labels.quarters.map((c) => c.preset)).toEqual([
      "quarter:2026-3", "quarter:2026-2", "quarter:2026-1", "quarter:2025-4",
    ])
    expect(labels.quarters.map((c) => c.value)).toEqual(["26.Q3", "26.Q2", "26.Q1", "25.Q4"])
  })

  it("clamps the in-progress quarter's dates to today and shows dd/MM ranges", () => {
    expect(labels.quarters[0].dates).toBe("01/07 – 14/07") // clamped, not 30/09
    expect(labels.quarters[1].dates).toBe("01/04 – 30/06")
  })

  it("disables only the quarters that start before dataSince", () => {
    expect(labels.quarters.map((c) => !!c.disabled)).toEqual([false, false, false, true]) // 25.Q4
  })

  it("gives the year and the sprints the same chip shape (value + dates)", () => {
    expect(labels.year).toMatchObject({ preset: "year", value: "2026", dates: "01/01 – 14/07" })
    expect(labels.sprintCurrent.preset).toBe("sprint-current")
    expect(labels.sprintCurrent.value).toMatch(/26\.Q3/)
    expect(labels.sprintCurrent.dates).toMatch(/^\d{2}\/\d{2} – \d{2}\/\d{2}$/)
    expect(labels.sprintPast.dates).toMatch(/^\d{2}\/\d{2} – \d{2}\/\d{2}$/)
  })

  it("shows the same window as resolvePeriod, not one board's dates", () => {
    const fmt = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
    for (const [chip, preset] of [[labels.sprintCurrent, "sprint-current"], [labels.sprintPast, "sprint-past"]] as const) {
      const p = resolvePeriod({ period: preset }, reg, now)
      expect(chip.dates).toBe(`${fmt(p.from)} – ${fmt(p.to)}`)
    }
  })
})

describe("resolvePeriod custom range from the URL", () => {
  const now = new Date("2026-12-15T10:00:00Z")
  const reg = new Map()
  it("clamps absurd dates to five years back / one year ahead", () => {
    const p = resolvePeriod({ from: "0001-01-01", to: "9999-12-31" }, reg, now)
    expect(p.from).toBe("2021-12-15")
    expect(p.to).toBe("2027-12-15")
  })
  it("ignores values that are not yyyy-MM-dd dates, and swaps a reversed range", () => {
    expect(resolvePeriod({ from: "nope", to: "2026-06-01" }, reg, now).from).toBe("2026-01-01")
    const p = resolvePeriod({ from: "2026-06-01", to: "2026-03-01" }, reg, now)
    expect([p.from, p.to]).toEqual(["2026-03-01", "2026-06-01"])
  })
})
