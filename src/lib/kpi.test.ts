import { describe, it, expect, vi } from "vitest"
import type { KanbanTicket, StatusTransition } from "@/types/kanban"
import { emptyRejectionRecord, REJECTION_CATEGORIES } from "@/lib/status-map"
import { bucketsOfSprints, parseSprintQuarter, type SprintInfo } from "@/lib/sprints"
import {
  workingDaysBetween, workingDaysHalfOpen, firstDoneDate, firstInProgressDate,
  calcLeadTime, calcCycleTime, calcSprintMetrics, calcEpicsCumulative, calcTimeInStatus,
  calcLeadTimeInStatus, calcDurationSeries, calcBugsCreated, calcAvgBugResolution, calcBugsOpenClosed, calcBackflow,
} from "./kpi"

function ticket(p: Partial<KanbanTicket>): KanbanTicket {
  return {
    issue_key: "DEMO-1", project_key: "DEMO", team: "Squad Mobile",
    issue_type: "Story", is_bug: false, is_defect: false, is_epic: false, summary: "s",
    status: "Done", status_category: "done", created_date: "2026-06-01T09:00:00.000Z",
    resolution_date: "2026-06-10T09:00:00.000Z", story_points: 0, dev_mandays: 0,
    sprint_ids: [], epic_link: null, priority: null, ...p,
  }
}
let seq = 0
function tr(issue: string, from: string | null, to: string, date: string): StatusTransition {
  return { id: seq++, issue_key: issue, from_status: from, to_status: to, transition_date: date, author: null }
}

describe("firstDoneDate / firstInProgressDate", () => {
  it("keeps the FIRST real Done and ignores phantom Done→Done", () => {
    const g = [
      tr("A", "Backlog", "In Progress", "2026-06-02T09:00:00Z"),
      tr("A", "In Progress", "Done", "2026-06-10T09:00:00Z"),
      tr("A", "Done", "Done", "2026-06-15T09:00:00Z"), // phantom automation noise
    ]
    expect(firstDoneDate(g)).toBe("2026-06-10T09:00:00Z")
    expect(firstInProgressDate(g)).toBe("2026-06-02T09:00:00Z")
  })

  // The 2026-06-10 workflow migration moved 38 already-Closed epics to Done in one
  // batch. Closed is terminal too, so that move is not a delivery: the real Done is
  // the earlier In Progress→Closed, not the migration.
  it("keeps the original close and ignores the Closed→Done migration", () => {
    const g = [
      tr("A", "Backlog", "In Progress", "2026-01-05T09:00:00Z"),
      tr("A", "In Progress", "Closed", "2026-01-30T09:00:00Z"),
      tr("A", "Closed", "Done", "2026-06-10T09:00:00Z"), // workflow migration
    ]
    expect(firstDoneDate(g)).toBe("2026-01-30T09:00:00Z")
  })

  it("falls back to null when the only Done comes from an already-terminal status", () => {
    const g = [tr("A", "Closed", "Done", "2026-06-10T09:00:00Z")]
    expect(firstDoneDate(g)).toBeNull()
  })

  it("still counts Ready for Release → Done as a real delivery", () => {
    const g = [
      tr("A", "Business Testing", "Ready for Release", "2026-06-08T09:00:00Z"),
      tr("A", "Ready for Release", "Done", "2026-06-09T09:00:00Z"),
    ]
    expect(firstDoneDate(g)).toBe("2026-06-09T09:00:00Z")
  })
})

describe("calcLeadTime", () => {
  it("measures created → first Done in working days, ignoring the phantom", () => {
    const t = ticket({ issue_key: "A", created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-15T09:00:00Z" })
    const trans = [
      tr("A", "Backlog", "In Progress", "2026-06-02T09:00:00Z"),
      tr("A", "In Progress", "Done", "2026-06-10T09:00:00Z"),
      tr("A", "Done", "Done", "2026-06-15T09:00:00Z"),
    ]
    // Mon 2026-06-01 → Wed 2026-06-10 = working days (excludes 2 weekend days)
    const expected = workingDaysBetween(new Date("2026-06-01T09:00:00Z"), new Date("2026-06-10T09:00:00Z"))
    expect(calcLeadTime([t], trans, "2026-06-01", "2026-06-30")).toBe(expected)
    expect(expected).toBe(8)
  })
})

describe("calcLeadTime — median, not mean", () => {
  it("returns the middle ticket, unmoved by an outlier (owner decision 22/07)", () => {
    // Three tickets: leads of 2, 4 and ~44 working days (inclusive). The mean is
    // dragged near ~17 by the tail; the median is the middle value, 4.
    const mk = (key: string, created: string, done: string) => ({
      t: ticket({ issue_key: key, created_date: created, resolution_date: done, status: "Done" }),
      trs: [tr(key, "In Progress", "Done", done)],
    })
    const a = mk("A", "2026-06-01T09:00:00Z", "2026-06-02T09:00:00Z") // 2 wd (Mon→Tue)
    const b = mk("B", "2026-06-01T09:00:00Z", "2026-06-04T09:00:00Z") // 4 wd (Mon→Thu)
    const c = mk("C", "2026-06-01T09:00:00Z", "2026-07-31T09:00:00Z") // long tail
    const tickets = [a.t, b.t, c.t]
    const trans = [...a.trs, ...b.trs, ...c.trs]
    expect(calcLeadTime(tickets, trans, "2026-06-01", "2026-07-31")).toBe(4)
  })
})

describe("calcCycleTime", () => {
  it("measures first In-Progress → first Done", () => {
    const t = ticket({ issue_key: "A" })
    const trans = [
      tr("A", "Backlog", "READY", "2026-06-01T09:00:00Z"), // still todo
      tr("A", "READY", "In Progress", "2026-06-03T09:00:00Z"), // first in_progress
      tr("A", "In Progress", "Done", "2026-06-09T09:00:00Z"),
    ]
    const expected = workingDaysBetween(new Date("2026-06-03T09:00:00Z"), new Date("2026-06-09T09:00:00Z"))
    expect(calcCycleTime([t], trans, "2026-06-01", "2026-06-30")).toBe(expected)
  })
})

describe("calcSprintMetrics", () => {
  const sprint: SprintInfo = {
    id: 10, name: "Mobile - 26Q2.S1", state: "closed", boardId: 226,
    startDate: "2026-04-01T00:00:00Z", endDate: "2026-04-14T00:00:00Z",
    completeDate: "2026-04-15T00:00:00Z", quarter: 2, year: 2026,
  }
  it("velocity = SP done by sprint end; spillover = committed − done", () => {
    const done = ticket({ issue_key: "A", story_points: 5, sprint_ids: [10], status: "Done", resolution_date: "2026-04-10T09:00:00Z" })
    const spilled = ticket({ issue_key: "B", story_points: 3, sprint_ids: [10], status: "In Progress", status_category: "in_progress", resolution_date: null })
    const m = calcSprintMetrics([done, spilled], [sprint])
    expect(m.velocity).toBe(5)
    expect(m.spillover).toBe(3)
  })
})

describe("calcEpicsCumulative", () => {
  const sprintInfo = (id: number, name: string, boardId: number, start: string, end: string): SprintInfo => ({
    id, name, state: "closed", boardId, startDate: `${start}T00:00:00Z`, endDate: `${end}T00:00:00Z`,
    completeDate: null, ...parseSprintQuarter(name)!,
  })
  // Two boards running in parallel over the same fortnight, then one the next.
  const scope = [
    sprintInfo(1, "26.Q2 - S5 - Checkout", 11, "2026-06-01", "2026-06-14"),
    sprintInfo(2, "Mobile - 26Q2.S5", 226, "2026-06-01", "2026-06-12"),
    sprintInfo(3, "26.Q2 - S6 - Checkout", 11, "2026-06-15", "2026-06-28"),
  ]
  const epic = (key: string, team: string, resolved: string) =>
    ticket({ issue_key: key, team, is_epic: true, status: "Done", resolution_date: `${resolved}T09:00:00Z` })

  it("counts an epic once per fortnight, not once per parallel sprint", () => {
    // Both June-1 sprints cover 2026-06-05: one bucket, so one count.
    const out = calcEpicsCumulative([epic("E1", "Squad Catalog", "2026-06-05")], [], bucketsOfSprints(scope), ["Squad Catalog"])
    expect(out.map((b) => b.sprint)).toEqual(["26.Q2-S5", "26.Q2-S6"])
    expect(out[0]["Squad Catalog"]).toBe(1)
  })

  it("keeps a running total across buckets", () => {
    const epics = [
      epic("E1", "Squad Catalog", "2026-06-05"),
      epic("E2", "Squad Catalog", "2026-06-18"),
      epic("E3", "Squad Data", "2026-06-20"),
    ]
    const out = calcEpicsCumulative(epics, [], bucketsOfSprints(scope), ["Squad Catalog", "Squad Data"])
    expect(out[0]).toMatchObject({ sprint: "26.Q2-S5", "Squad Catalog": 1, "Squad Data": 0, Total: 1 })
    expect(out[1]).toMatchObject({ sprint: "26.Q2-S6", "Squad Catalog": 2, "Squad Data": 1, Total: 3 })
  })

  it("attributes an epic by its first real Done, not a migration-restamped resolution_date", () => {
    // resolution_date sits in the S6 bucket (2026-06-18) but the ticket actually
    // reached Done on 2026-06-05 (S5). The later Closed→Done re-stamp (the kind the
    // 2026-06-10 migration played) must be ignored, or the curve rises in the wrong bucket.
    const e = ticket({ issue_key: "E1", team: "Squad Catalog", is_epic: true, status: "Done", resolution_date: "2026-06-18T09:00:00Z" })
    const trs = [
      tr("E1", "In Progress", "Done", "2026-06-05T09:00:00Z"),
      tr("E1", "Closed", "Done", "2026-06-18T09:00:00Z"), // re-stamp out of a terminal status — ignored
    ]
    const out = calcEpicsCumulative([e], trs, bucketsOfSprints(scope), ["Squad Catalog"])
    expect(out[0]).toMatchObject({ sprint: "26.Q2-S5", "Squad Catalog": 1 }) // counted in S5, not S6
    expect(out[1]["Squad Catalog"]).toBe(1) // still 1 cumulatively (not double-counted)
  })
})

describe("calcBugsCreated (by created date, not sprint)", () => {
  it("counts every bug created in the window even with no sprint", () => {
    const bugs = [
      ticket({ issue_key: "B1", is_bug: true, issue_type: "Bug", sprint_ids: [], created_date: "2026-06-05T09:00:00Z" }),
      ticket({ issue_key: "B2", is_bug: true, issue_type: "Defect", sprint_ids: [10], created_date: "2026-06-20T09:00:00Z" }),
      ticket({ issue_key: "B3", is_bug: true, issue_type: "Bug", created_date: "2026-05-01T09:00:00Z" }), // out of window
      ticket({ issue_key: "S1", is_bug: false, created_date: "2026-06-06T09:00:00Z" }), // not a bug
    ]
    expect(calcBugsCreated(bugs, "2026-06-01", "2026-06-30")).toBe(2)
  })
})

describe("calcAvgBugResolution", () => {
  it("averages working-day resolution time for bugs resolved in window", () => {
    const b = ticket({ issue_key: "B", is_bug: true, created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-05T09:00:00Z", status: "Done" })
    const expected = workingDaysBetween(new Date("2026-06-01T09:00:00Z"), new Date("2026-06-05T09:00:00Z"))
    expect(calcAvgBugResolution([b], "2026-06-01", "2026-06-30")).toBe(expected)
  })
})

describe("calcBugsOpenClosed", () => {
  it("tallies opened/closed per bucket", () => {
    const bugs = [
      ticket({ issue_key: "B1", is_bug: true, created_date: "2026-06-02T09:00:00Z", resolution_date: "2026-06-20T09:00:00Z" }),
      ticket({ issue_key: "B2", is_bug: true, created_date: "2026-06-18T09:00:00Z", resolution_date: null, status: "In Progress" }),
    ]
    const res = calcBugsOpenClosed(bugs, [
      { label: "S1", from: "2026-06-01", to: "2026-06-15" },
      { label: "S2", from: "2026-06-16", to: "2026-06-30" },
    ])
    expect(res).toEqual([
      { bucket: "S1", opened: 1, closed: 0 },
      { bucket: "S2", opened: 1, closed: 1 },
    ])
  })

  it("splits Bug-only from Defect-only via the match predicate", () => {
    const tickets = [
      ticket({ issue_key: "B1", is_bug: true, is_defect: false, issue_type: "Bug", created_date: "2026-06-02T09:00:00Z" }),
      ticket({ issue_key: "D1", is_bug: true, is_defect: true, issue_type: "Defect", created_date: "2026-06-03T09:00:00Z" }),
    ]
    const buckets = [{ label: "S1", from: "2026-06-01", to: "2026-06-30" }]
    const bugsOnly = calcBugsOpenClosed(tickets, buckets, (t) => t.is_bug && !t.is_defect)
    const defectsOnly = calcBugsOpenClosed(tickets, buckets, (t) => t.is_defect)
    expect(bugsOnly[0].opened).toBe(1) // B1 only
    expect(defectsOnly[0].opened).toBe(1) // D1 only
  })
})

describe("calcDurationSeries (lead/cycle time trend)", () => {
  const dma = "Squad Catalog"
  it("places each ticket in the bucket of its Done date, median per team", () => {
    const t1 = ticket({ issue_key: "A", team: dma, status: "Done", created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-03T09:00:00Z" })
    const t2 = ticket({ issue_key: "B", team: dma, status: "Done", created_date: "2026-06-16T09:00:00Z", resolution_date: "2026-06-18T09:00:00Z" })
    const trs = [
      tr("A", "In Progress", "Done", "2026-06-03T09:00:00Z"),
      tr("B", "In Progress", "Done", "2026-06-18T09:00:00Z"),
    ]
    const buckets = [
      { label: "S1", from: "2026-06-01", to: "2026-06-15" },
      { label: "S2", from: "2026-06-16", to: "2026-06-30" },
    ]
    const lead = calcDurationSeries([t1, t2], trs, buckets, [dma], "lead")
    expect(lead.map((p) => p.bucket)).toEqual(["S1", "S2"])
    expect(lead[0][dma]).toBe(3) // A done in S1: Mon 01 → Wed 03 inclusive
    expect(lead[1][dma]).toBe(3) // B done in S2
    expect(lead[0]["Médiane"]).toBe(3)
  })

  it("cycle mode drops tickets that never started", () => {
    const started = ticket({ issue_key: "A", team: dma, status: "Done", created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-05T09:00:00Z" })
    const direct = ticket({ issue_key: "B", team: dma, status: "Done", created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-05T09:00:00Z" })
    const trs = [
      tr("A", "Backlog", "In Progress", "2026-06-02T09:00:00Z"),
      tr("A", "In Progress", "Done", "2026-06-05T09:00:00Z"),
      tr("B", "Backlog", "Done", "2026-06-05T09:00:00Z"), // no in-progress → dropped
    ]
    const buckets = [{ label: "S1", from: "2026-06-01", to: "2026-06-30" }]
    const cycle = calcDurationSeries([started, direct], trs, buckets, [dma], "cycle")
    expect(cycle[0][dma]).toBe(4) // only A: Tue 02 → Fri 05 inclusive = 4 working days
  })
})

describe("workingDaysHalfOpen", () => {
  it("is additive over a partition (unlike inclusive workingDaysBetween)", () => {
    const a = new Date("2026-06-01T09:00:00Z") // Mon
    const b = new Date("2026-06-03T09:00:00Z") // Wed
    const c = new Date("2026-06-05T09:00:00Z") // Fri
    expect(workingDaysHalfOpen(a, b) + workingDaysHalfOpen(b, c)).toBe(workingDaysHalfOpen(a, c))
    expect(workingDaysBetween(a, b) + workingDaysBetween(b, c)).toBeGreaterThan(workingDaysBetween(a, c))
  })
})

describe("calcTimeInStatus", () => {
  const dma = "Squad Catalog"
  const col = (rows: ReturnType<typeof calcTimeInStatus>, status: string) =>
    rows.find((r) => r.status === status)?.[dma] as number

  it("counts the TOTAL time per status (every visit, re-work included) + a Cycle time point", () => {
    // Rejected back to In Progress then Testing again: both stints must be counted.
    const t = ticket({ issue_key: "A", team: dma, status: "Done", resolution_date: "2026-06-08T09:00:00Z" })
    const trs = [
      tr("A", "Backlog", "In Progress", "2026-06-01T09:00:00Z"),
      tr("A", "In Progress", "Testing IT", "2026-06-02T09:00:00Z"),
      tr("A", "Testing IT", "In Progress", "2026-06-03T09:00:00Z"), // rejected back
      tr("A", "In Progress", "Testing IT", "2026-06-04T09:00:00Z"),
      tr("A", "Testing IT", "Done", "2026-06-08T09:00:00Z"),
    ]
    const rows = calcTimeInStatus([t], trs, [dma], "2026-06-01", "2026-06-30")
    expect(col(rows, "In progress")).toBe(2) // two stints summed
    expect(col(rows, "Testing")).toBe(3) // two stints summed
    expect(col(rows, "Cycle time")).toBe(6)
    expect(rows.map((r) => r.status)).toEqual(["In progress", "Blocked", "In review", "Testing", "Ready for release", "Cycle time"])
  })

  it("folds the three parking statuses (Blocked / On hold / In hold) into the Blocked column", () => {
    // Mapped by NAME, not index: they stay at index 0 so statusCategory still
    // reads them as "todo" everywhere else.
    const t = ticket({ issue_key: "A", team: dma, status: "Done", resolution_date: "2026-06-08T09:00:00Z" })
    const trs = [
      tr("A", "Backlog", "In Progress", "2026-06-01T09:00:00Z"),
      tr("A", "In Progress", "On Hold", "2026-06-02T09:00:00Z"), // parking → Blocked column
      tr("A", "On Hold", "Blocked", "2026-06-03T09:00:00Z"), // still parking
      tr("A", "Blocked", "In Progress", "2026-06-04T09:00:00Z"),
      tr("A", "In Progress", "Done", "2026-06-08T09:00:00Z"),
    ]
    const rows = calcTimeInStatus([t], trs, [dma], "2026-06-01", "2026-06-30")
    expect(col(rows, "Blocked")).toBe(2) // On Hold (1) + Blocked (1), half-open days
    // Blocked now counted in a column → nothing off-flow remains: the columns
    // (half-open) reach Cycle time minus only the inclusive-count boundary day.
    const columns = col(rows, "In progress") + col(rows, "Blocked") + col(rows, "In review")
      + col(rows, "Testing") + col(rows, "Ready for release")
    expect(col(rows, "Cycle time") - columns).toBe(1)
  })

  it("keeps the residual off-flow time (backlog re-entry) out of every column", () => {
    const t = ticket({ issue_key: "A", team: dma, status: "Done", resolution_date: "2026-06-05T09:00:00Z" })
    const trs = [
      tr("A", "Backlog", "In Progress", "2026-06-01T09:00:00Z"),
      tr("A", "In Progress", "Backlog", "2026-06-02T09:00:00Z"), // idx 0, NOT parking → no column
      tr("A", "Backlog", "In Progress", "2026-06-04T09:00:00Z"),
      tr("A", "In Progress", "Done", "2026-06-05T09:00:00Z"),
    ]
    const rows = calcTimeInStatus([t], trs, [dma], "2026-06-01", "2026-06-30")
    const columns = col(rows, "In progress") + col(rows, "Blocked") + col(rows, "In review")
      + col(rows, "Testing") + col(rows, "Ready for release")
    // the Backlog stretch is in the cycle time but in no column → a positive gap
    expect(col(rows, "Cycle time")).toBeGreaterThan(columns)
    expect(col(rows, "Blocked")).toBe(0)
  })

  it("averages over the Done cohort, excludes never-started tickets, ends on Cycle time", () => {
    const started = ticket({ issue_key: "A", team: dma, status: "Done", resolution_date: "2026-06-03T09:00:00Z" })
    const neverStarted = ticket({ issue_key: "B", team: dma, status: "Done", resolution_date: "2026-06-03T09:00:00Z" })
    const trs = [
      tr("A", "Backlog", "In Progress", "2026-06-01T09:00:00Z"),
      tr("A", "In Progress", "Done", "2026-06-03T09:00:00Z"),
      tr("B", "Backlog", "Done", "2026-06-03T09:00:00Z"), // no in-progress → excluded
    ]
    const rows = calcTimeInStatus([started, neverStarted], trs, [dma], "2026-06-01", "2026-06-30")
    expect(col(rows, "Cycle time")).toBe(3) // A only; B did not count
    expect(rows[rows.length - 1].status).toBe("Cycle time")
    expect(rows.some((r) => r["Médiane"] !== undefined)).toBe(true)
  })
})

describe("calcLeadTimeInStatus (lead-time twin, from creation)", () => {
  const dma = "Squad Catalog"
  const col = (rows: ReturnType<typeof calcLeadTimeInStatus>, status: string) =>
    rows.find((r) => r.status === status)?.[dma] as number

  it("counts the upstream wait in a Backlog column and ends on a Lead time point", () => {
    const t = ticket({
      issue_key: "A", team: dma, status: "Done",
      created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-05T09:00:00Z",
    })
    const trs = [
      tr("A", "Backlog", "In Progress", "2026-06-03T09:00:00Z"),
      tr("A", "In Progress", "Done", "2026-06-05T09:00:00Z"),
    ]
    const rows = calcLeadTimeInStatus([t], trs, [dma], "2026-06-01", "2026-06-30")
    expect(rows.map((r) => r.status)).toEqual(
      ["Backlog", "Analyse", "To Do", "In progress", "Blocked", "In review",
        "Testing IT", "Testing QA", "Testing BU", "Ready for release", "Lead time"])
    expect(col(rows, "Backlog")).toBe(2) // Mon 01 → Wed 03, half-open
    expect(col(rows, "In progress")).toBe(2)
    // Final point = calcLeadTime's formula (created → first Done, inclusive)
    expect(col(rows, "Lead time")).toBe(calcLeadTime([t], trs, "2026-06-01", "2026-06-30"))
    expect(col(rows, "Lead time")).toBe(5)
  })

  it("keeps never-started tickets in the cohort — calcLeadTime has no in-progress gate", () => {
    const direct = ticket({
      issue_key: "B", team: dma, status: "Done",
      created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-03T09:00:00Z",
    })
    const trs = [tr("B", "Backlog", "Done", "2026-06-03T09:00:00Z")]
    const rows = calcLeadTimeInStatus([direct], trs, [dma], "2026-06-01", "2026-06-30")
    expect(col(rows, "Backlog")).toBe(2) // its whole life was upstream wait
    expect(col(rows, "Lead time")).toBe(3) // counted, unlike in calcTimeInStatus
  })

  it("folds parking into Blocked here too", () => {
    const t = ticket({
      issue_key: "C", team: dma, status: "Done",
      created_date: "2026-06-01T09:00:00Z", resolution_date: "2026-06-08T09:00:00Z",
    })
    const trs = [
      tr("C", "Backlog", "In Progress", "2026-06-01T09:00:00Z"),
      tr("C", "In Progress", "On Hold", "2026-06-02T09:00:00Z"),
      tr("C", "On Hold", "In Progress", "2026-06-04T09:00:00Z"),
      tr("C", "In Progress", "Done", "2026-06-08T09:00:00Z"),
    ]
    const rows = calcLeadTimeInStatus([t], trs, [dma], "2026-06-01", "2026-06-30")
    expect(col(rows, "Blocked")).toBe(2) // Tue 02 → Thu 04, half-open
  })
})

describe("calcBackflow (FTR + rejection origins)", () => {
  // An unmapped status scores -1 and its transitions are dropped with no error.
  // That is how most legacy transitions vanished before the mapping landed.
  it("warns about a status missing from the mapping instead of dropping it silently", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    calcBackflow([ticket({ issue_key: "A", status: "Done" })], [tr("A", "Zorglub", "In Progress", "2026-06-02T09:00:00Z")])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Zorglub"))
    warn.mockRestore()
  })

  it("computes FTR and classifies backflows by team & category", () => {
    const good = ticket({ issue_key: "G", team: "Squad Catalog", story_points: 3, status: "Done" })
    const bad = ticket({ issue_key: "R", team: "Squad Catalog", story_points: 5, status: "Done" })
    const trans = [
      // good: straight through
      tr("G", "In Progress", "In Review", "2026-06-02T09:00:00Z"),
      tr("G", "In Review", "Done", "2026-06-03T09:00:00Z"),
      // bad: QA Testing → In Progress (origin index 4 → Test QA bucket)
      tr("R", "Testing QA", "In Progress", "2026-06-05T09:00:00Z"),
      tr("R", "In Progress", "Done", "2026-06-09T09:00:00Z"),
    ]
    const k = calcBackflow([good, bad], trans)
    expect(k.total_tickets).toBe(2)
    expect(k.tickets_with_rejection).toBe(1)
    expect(k.first_time_right_pct).toBe(50)
    expect(k.rejections_by_category).toEqual({ ...emptyRejectionRecord(), "Test QA": 1 })
    // FTR by points: (8-5)/8 = 37.5%
    expect(k.first_time_right_points_pct).toBeCloseTo(37.5)
    expect(k.rejections_detail_by_team["Squad Catalog"]).toHaveLength(1)
    // Per-team category counts must exist and sum to the global totals — the
    // stacked "rejects by team" chart is built from this per-team breakdown.
    expect(k.teams["Squad Catalog"].rejections_by_category).toEqual({ ...emptyRejectionRecord(), "Test QA": 1 })
  })

  it("classifies a backflow from Ready for release or a terminal status as « Release »", () => {
    const late = ticket({ issue_key: "L", team: "Squad Catalog", status: "Done" })
    const reopened = ticket({ issue_key: "C", team: "Squad Catalog", status: "Done" })
    const trans = [
      // late rejection: Ready for release → Testing QA (6 → 4)
      tr("L", "Ready for release", "Testing QA", "2026-06-02T09:00:00Z"),
      tr("L", "Testing QA", "Done", "2026-06-04T09:00:00Z"),
      // post-release rework: Closed → Reopened (7 → 1), the legacy pattern (×36 real)
      tr("C", "Closed", "Reopened", "2026-05-02T09:00:00Z"),
      tr("C", "Reopened", "Done", "2026-05-06T09:00:00Z"),
    ]
    const k = calcBackflow([late, reopened], trans)
    expect(k.rejections_by_category).toEqual({ ...emptyRejectionRecord(), "Release": 2 })
    expect(k.tickets_with_rejection).toBe(2)
  })

  it("ignores Resolved-origin backflows entirely (owner decision 2026-07-22)", () => {
    // Resolved sits at index 6 but its exits were NORMAL legacy progression:
    // Resolved→Testing_BU (6→4) must count as neither a rejection
    // nor an FTR penalty — otherwise « Autres » would be 84% noise.
    const legacy = ticket({ issue_key: "LG", team: "Squad Catalog", status: "Done" })
    const trans = [
      tr("LG", "Peer Review", "Resolved", "2026-05-02T09:00:00Z"),
      tr("LG", "Resolved", "Testing_BU", "2026-05-03T09:00:00Z"), // 6→4: skipped
      tr("LG", "Resolved", "In Progress", "2026-05-04T09:00:00Z"), // 6→1: skipped too
      tr("LG", "In Progress", "Done", "2026-05-08T09:00:00Z"),
    ]
    const k = calcBackflow([legacy], trans)
    expect(k.rejections_by_category).toEqual(emptyRejectionRecord())
    expect(k.tickets_with_rejection).toBe(0)
    expect(k.first_time_right_pct).toBe(100)
  })

  it("sums per-team rejection categories to the global totals across several teams", () => {
    const dmaBad = ticket({ issue_key: "D1", team: "Squad Catalog", status: "Done" })
    const msBad = ticket({ issue_key: "M1", team: "Squad Mobile", status: "Done" })
    const trans = [
      // DMA: rejected from Review → "In review"
      tr("D1", "In Review", "In Progress", "2026-06-02T09:00:00Z"),
      tr("D1", "In Progress", "Done", "2026-06-03T09:00:00Z"),
      // Microservices: rejected from Testing IT (idx 3) → "Test IT"
      tr("M1", "Testing IT", "In Progress", "2026-06-05T09:00:00Z"),
      tr("M1", "In Progress", "Done", "2026-06-06T09:00:00Z"),
    ]
    const k = calcBackflow([dmaBad, msBad], trans)
    expect(k.teams["Squad Catalog"].rejections_by_category).toEqual({ ...emptyRejectionRecord(), "In review": 1 })
    expect(k.teams["Squad Mobile"].rejections_by_category).toEqual({ ...emptyRejectionRecord(), "Test IT": 1 })
    // Invariant: per-team sums equal the global rejections_by_category totals.
    const summed = emptyRejectionRecord()
    for (const stats of Object.values(k.teams)) {
      for (const c of REJECTION_CATEGORIES) summed[c] += stats.rejections_by_category[c]
    }
    expect(summed).toEqual(k.rejections_by_category)
  })
})
