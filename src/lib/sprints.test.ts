import { describe, it, expect } from "vitest"
import {
  parseSprintQuarter,
  buildSprintRegistry,
  getActiveSprints,
  getPreviousSprints,
  getSprintsForQuarter,
  getSprintsForYear,
  quarterBuckets,
  sprintBucket,
  calendarBuckets,
  type RawSprint,
  type SprintInfo,
} from "./sprints"

describe("parseSprintQuarter", () => {
  it("parses the various sprint name formats to {year, quarter}", () => {
    expect(parseSprintQuarter("Mobile - 26Q3.S1")).toEqual({ year: 2026, quarter: 3 })
    expect(parseSprintQuarter("DMA 26.Q3 - S3")).toEqual({ year: 2026, quarter: 3 })
    expect(parseSprintQuarter("Mobile - 26Q2.S6.1W25")).toEqual({ year: 2026, quarter: 2 })
    expect(parseSprintQuarter("Mobile - 26Q1.W04")).toEqual({ year: 2026, quarter: 1 })
    expect(parseSprintQuarter("26.Q1 - S1")).toEqual({ year: 2026, quarter: 1 })
  })

  it("returns null when no quarter can be parsed", () => {
    expect(parseSprintQuarter("Some random sprint")).toBeNull()
  })
})

const RAW: RawSprint[] = [
  { id: 1, name: "Mobile - 26Q1.S1", state: "closed", boardId: 226, startDate: "2026-01-05T00:00:00.000Z", endDate: "2026-01-19T00:00:00.000Z", completeDate: "2026-01-20T00:00:00.000Z" },
  { id: 2, name: "Mobile - 26Q2.S6", state: "closed", boardId: 226, startDate: "2026-06-17T00:00:00.000Z", endDate: "2026-06-30T00:00:00.000Z", completeDate: "2026-07-01T00:00:00.000Z" },
  { id: 3, name: "Mobile - 26Q3.S1", state: "active", boardId: 226, startDate: "2026-07-08T00:00:00.000Z", endDate: "2026-07-21T00:00:00.000Z", completeDate: null },
  { id: 4, name: "DMA 26.Q2 - S6", state: "closed", boardId: 119, startDate: "2026-06-15T00:00:00.000Z", endDate: "2026-06-28T00:00:00.000Z", completeDate: "2026-06-29T00:00:00.000Z" },
  { id: 5, name: "DMA 26.Q3 - S1", state: "active", boardId: 119, startDate: "2026-07-06T00:00:00.000Z", endDate: "2026-07-19T00:00:00.000Z", completeDate: null },
  // duplicate of id 3 (same sprint appears on multiple tickets)
  { id: 3, name: "Mobile - 26Q3.S1", state: "active", boardId: 226, startDate: "2026-07-08T00:00:00.000Z", endDate: "2026-07-21T00:00:00.000Z", completeDate: null },
  // dormant board: last ran in 2025, nothing active since (real case: board 12)
  { id: 6, name: "25.Q3 - S1 - Amer Service", state: "closed", boardId: 12, startDate: "2025-06-25T00:00:00.000Z", endDate: "2025-07-09T00:00:00.000Z", completeDate: "2025-07-11T00:00:00.000Z" },
  { id: 7, name: "25.Q2 - S6 - Amer Service", state: "closed", boardId: 12, startDate: "2025-06-11T00:00:00.000Z", endDate: "2025-06-24T00:00:00.000Z", completeDate: "2025-06-24T00:00:00.000Z" },
]

const NOW = new Date("2026-07-15T00:00:00.000Z")

describe("buildSprintRegistry", () => {
  it("dedupes by id and enriches with year/quarter", () => {
    const reg = buildSprintRegistry(RAW)
    expect(reg.size).toBe(7)
    expect(reg.get(3)?.quarter).toBe(3)
    expect(reg.get(3)?.year).toBe(2026)
  })
})

describe("getActiveSprints", () => {
  it("returns all sprints in the active state", () => {
    const reg = buildSprintRegistry(RAW)
    expect(getActiveSprints(reg).map((s) => s.id).sort()).toEqual([3, 5])
  })
})

describe("getPreviousSprints", () => {
  it("returns, per board, the sprint that precedes the one running now", () => {
    const reg = buildSprintRegistry(RAW)
    // board 226: current = 3 (July) → previous = 2 (June). board 119: current = 5 → previous = 4.
    expect(getPreviousSprints(reg, NOW).map((s) => s.id).sort()).toEqual([2, 4])
  })

  it("ignores a board with no sprint running now", () => {
    const reg = buildSprintRegistry(RAW)
    // board 12 last ran in 2025: anchoring on its latest closed sprint used to
    // stretch the window to 13 months.
    expect(getPreviousSprints(reg, NOW).map((s) => s.boardId)).not.toContain(12)
  })

  it("takes the preceding sprint even when it is still open", () => {
    const reg = buildSprintRegistry([
      { id: 10, name: "26.Q2 - S6", state: "active", boardId: 99, startDate: "2026-06-17T00:00:00.000Z", endDate: "2026-06-30T00:00:00.000Z", completeDate: null },
      { id: 11, name: "26.Q3 - S1", state: "active", boardId: 99, startDate: "2026-07-08T00:00:00.000Z", endDate: "2026-07-21T00:00:00.000Z", completeDate: null },
    ])
    expect(getPreviousSprints(reg, NOW).map((s) => s.id)).toEqual([10])
  })

  it("returns nothing for a board on its first sprint", () => {
    const reg = buildSprintRegistry([
      { id: 20, name: "26.Q3 - S1", state: "active", boardId: 98, startDate: "2026-07-08T00:00:00.000Z", endDate: "2026-07-21T00:00:00.000Z", completeDate: null },
    ])
    expect(getPreviousSprints(reg, NOW)).toEqual([])
  })
})

const sprint = (name: string, startDate: string, endDate: string): SprintInfo =>
  [...buildSprintRegistry([{ id: 1, name, state: "closed", boardId: 1, startDate, endDate, completeDate: null }]).values()][0]

describe("quarterBuckets", () => {
  it("partitions the quarter into fortnights starting on the first Monday", () => {
    const b = quarterBuckets(2026, 1)
    // 2026-01-01 is a Thursday; the boards all start their sprints on Monday the 5th.
    expect(b[0]).toMatchObject({ label: "26.Q1-S1", from: "2026-01-05", to: "2026-01-18" })
    expect(b[1]).toMatchObject({ label: "26.Q1-S2", from: "2026-01-19", to: "2026-02-01" })
  })

  it("stops at the next quarter's anchor, so buckets never overlap", () => {
    const q1 = quarterBuckets(2026, 1)
    const q2 = quarterBuckets(2026, 2)
    expect(q1[q1.length - 1].to).toBe("2026-04-05")
    expect(q2[0].from).toBe("2026-04-06")
  })
})

describe("sprintBucket", () => {
  it("puts every board's S1 in the same bucket despite 6 naming conventions", () => {
    expect(sprintBucket(sprint("26.Q1 - S1 - Checkout", "2026-01-05", "2026-01-18"))?.label).toBe("26.Q1-S1")
    expect(sprintBucket(sprint("26.Q1 - S1 - Store Service", "2026-01-05", "2026-01-15"))?.label).toBe("26.Q1-S1")
    expect(sprintBucket(sprint("Data - 26Q1.S1", "2025-12-29", "2026-01-19"))?.label).toBe("26.Q1-S1")
    expect(sprintBucket(sprint("2026.Q1 - S1 (05/01-16/01)", "2026-01-05", "2026-01-16"))?.label).toBe("26.Q1-S1")
    expect(sprintBucket(sprint("26.Q1 - S4- Store Service", "2026-02-16", "2026-03-01"))?.label).toBe("26.Q1-S4")
  })

  it("merges Micro's two weekly sprints into one fortnight — the W04 case", () => {
    expect(sprintBucket(sprint("Mobile - 26Q1.W02", "2026-01-06", "2026-01-14"))?.label).toBe("26.Q1-S1")
    expect(sprintBucket(sprint("Mobile - 26Q1.W03", "2026-01-15", "2026-01-21"))?.label).toBe("26.Q1-S1")
    expect(sprintBucket(sprint("Mobile - 26Q1.W04", "2026-01-22", "2026-01-28"))?.label).toBe("26.Q1-S2")
  })

  it("buckets a sprint whose name carries no quarter, from its dates", () => {
    // board 311 — "Run Sprint 2026 - 13" is the 7th naming convention.
    expect(sprintBucket(sprint("Run Sprint 2026 - 13", "2026-06-23", "2026-07-07"))?.label).toBe("26.Q2-S7")
  })

  it("follows the dates, not the board's own sprint number", () => {
    // Checkout calls this S7 but it starts 10 days before the quarter's 7th fortnight.
    expect(sprintBucket(sprint("26.Q2 - S7 - Checkout", "2026-06-19", "2026-07-03"))?.label).toBe("26.Q2-S6")
  })

  it("returns null when the sprint has no start date", () => {
    expect(sprintBucket(sprint("26.Q1 - S1 - Checkout", "", ""))).toBeNull()
  })
})

describe("getSprintsForQuarter / Year", () => {
  it("filters by quarter and year", () => {
    const reg = buildSprintRegistry(RAW)
    expect(getSprintsForQuarter(reg, 2026, 2).map((s) => s.id).sort()).toEqual([2, 4])
    expect(getSprintsForYear(reg, 2026).map((s) => s.id).sort()).toEqual([1, 2, 3, 4, 5])
    expect(getSprintsForYear(reg, 2025).map((s) => s.id).sort()).toEqual([6, 7])
    expect(getSprintsForYear(reg, 2024)).toEqual([])
  })
})

// The ?axis=date twin of bucketsOfSprints: plain calendar fortnights, dd/MM labels.
describe("calendarBuckets", () => {
  it("tiles the window in fortnights, last one clipped, dd/MM labels", () => {
    const out = calendarBuckets("2026-01-01", "2026-02-10")
    expect(out.map((b) => b.label)).toEqual(["01/01", "15/01", "29/01"])
    expect(out[0]).toMatchObject({ from: "2026-01-01", to: "2026-01-14" })
    expect(out[2]).toMatchObject({ from: "2026-01-29", to: "2026-02-10" }) // clipped at `to`
  })

  it("covers the window exactly once — contiguous, no overlap", () => {
    const out = calendarBuckets("2026-04-01", "2026-06-30")
    for (let i = 1; i < out.length; i++) {
      const prevEnd = new Date(out[i - 1].to).getTime()
      const nextStart = new Date(out[i].from).getTime()
      expect(nextStart - prevEnd).toBe(86_400_000) // next starts the day after
    }
    expect(out[0].from).toBe("2026-04-01")
    expect(out[out.length - 1].to).toBe("2026-06-30")
  })
})
