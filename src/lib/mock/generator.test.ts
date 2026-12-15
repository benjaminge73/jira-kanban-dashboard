import { describe, it, expect } from "vitest"
import { periodSubLabels, resolvePeriod } from "../period"
import { statusIndex } from "../status-map"
import { TEAM_ORDER } from "../teams"
import { demoDataSince, demoRejectionComments, generateDemoSnapshot } from "./generator"

const NOW = new Date("2026-12-15T10:00:00Z")
const snap = generateDemoSnapshot(NOW)

describe("generateDemoSnapshot", () => {
  it("is deterministic for a given now", () => {
    const again = generateDemoSnapshot(NOW)
    expect(again.tickets).toEqual(snap.tickets)
    expect(again.transitions).toEqual(snap.transitions)
  })

  it("starts four quarters before the current one", () => {
    expect(demoDataSince(NOW)).toBe("2025-10-01")
    expect(demoDataSince(new Date("2027-02-01T00:00:00Z"))).toBe("2026-01-01")
    expect(snap.dataSince).toBe("2025-10-01")
  })

  it("produces a project big enough to fill every chart", () => {
    expect(snap.tickets.length).toBeGreaterThan(800)
    for (const type of ["Story", "Task", "Bug", "Defect", "Epic"]) {
      expect(snap.tickets.some((t) => t.issue_type === type)).toBe(true)
    }
    for (const team of TEAM_ORDER) expect(snap.tickets.some((t) => t.team === team)).toBe(true)
  })

  it("never invents the future", () => {
    for (const tr of snap.transitions) expect(Date.parse(tr.transition_date)).toBeLessThanOrEqual(NOW.getTime())
    for (const t of snap.tickets) expect(Date.parse(t.created_date)).toBeLessThanOrEqual(NOW.getTime())
  })

  it("uses only statuses the pipeline knows (an unmapped one would vanish from the KPIs)", () => {
    for (const tr of snap.transitions) {
      expect(statusIndex(tr.to_status), tr.to_status).toBeGreaterThanOrEqual(0)
      expect(statusIndex(tr.from_status), String(tr.from_status)).toBeGreaterThanOrEqual(0)
    }
  })

  it("chains transitions: each one starts where the previous ended, ending on the ticket status", () => {
    const byKey = new Map<string, typeof snap.transitions>()
    for (const tr of snap.transitions) byKey.set(tr.issue_key, [...(byKey.get(tr.issue_key) ?? []), tr])
    for (const t of snap.tickets) {
      const trs = byKey.get(t.issue_key) ?? []
      let status = "Backlog"
      for (const tr of trs) {
        expect(tr.from_status).toBe(status)
        status = tr.to_status
      }
      expect(t.status).toBe(status)
    }
  })

  it("has work in progress, delivered work and rejections", () => {
    expect(snap.tickets.some((t) => t.status_category === "in_progress")).toBe(true)
    expect(snap.tickets.filter((t) => t.resolution_date).length).toBeGreaterThan(400)
    const rejections = snap.transitions.filter((tr) => statusIndex(tr.from_status) >= 2 && statusIndex(tr.to_status) < statusIndex(tr.from_status))
    expect(rejections.length).toBeGreaterThan(50)
  })

  it("has exactly one active sprint per board", () => {
    const boards = new Set(snap.sprints.map((s) => s.boardId))
    for (const b of boards) {
      expect(snap.sprints.filter((s) => s.boardId === b && s.state === "active")).toHaveLength(1)
    }
  })
})

describe("demoRejectionComments", () => {
  it("is deterministic and dated around the rejection", () => {
    const a = demoRejectionComments("DEMO-42", "2026-06-10T09:00:00.000Z")
    expect(a).toEqual(demoRejectionComments("DEMO-42", "2026-06-10T09:00:00.000Z"))
    expect(a.length).toBeGreaterThan(0)
    for (const c of a) expect(Math.abs(Date.parse(c.created) - Date.parse("2026-06-10T09:00:00.000Z"))).toBeLessThan(86_400_000)
  })
})

// The demo is a showcase that must still look alive months from now: nothing in
// the generator, the sidebar chips or the period resolver may hinge on a fixed
// date. Replay the whole chain at several future "today"s.
describe("stays valid over time", () => {
  const futures = [
    "2027-01-02T08:00:00Z", // first days of a quarter: the current one is almost empty
    "2027-03-15T10:00:00Z", // +3 months
    "2027-06-15T10:00:00Z", // +6 months
    "2027-12-15T10:00:00Z", // +12 months
    "2028-12-15T10:00:00Z", // +24 months
  ]
  for (const at of futures) {
    it(`has data for every sidebar period on ${at.slice(0, 10)}`, () => {
      const now = new Date(at)
      const s = generateDemoSnapshot(now)
      const registry = new Map(s.sprints.map((sp) => [sp.id, sp]))
      const labels = periodSubLabels(registry, s.dataSince, now)

      expect(labels.quarters.every((q) => !q.disabled)).toBe(true)
      expect(labels.year.disabled).toBe(false)

      const boards = new Set(s.sprints.map((sp) => sp.boardId))
      for (const b of boards) {
        expect(s.sprints.filter((sp) => sp.boardId === b && sp.state === "active")).toHaveLength(1)
      }

      const delivered = (from: string, to: string) =>
        s.tickets.filter((t) => t.resolution_date && t.resolution_date.slice(0, 10) >= from && t.resolution_date.slice(0, 10) <= to).length

      // The three finished quarters are full, and so is the quarter each compares to.
      for (const chip of labels.quarters.slice(1)) {
        const p = resolvePeriod({ period: chip.preset }, registry, now)
        expect(p.sprintIds.length, chip.preset).toBeGreaterThan(0)
        expect(delivered(p.from, p.to), chip.preset).toBeGreaterThan(100)
        expect(p.prev!.from >= s.dataSince, chip.preset).toBe(true)
        expect(delivered(p.prev!.from, p.prev!.to), `${chip.preset} prev`).toBeGreaterThan(100)
      }
      for (const preset of ["sprint-current", "sprint-past"]) {
        expect(resolvePeriod({ period: preset }, registry, now).sprintIds.length, preset).toBeGreaterThan(0)
      }
      // "Year" is legitimately empty in the first days of January, before any
      // sprint of the new year has started (same as on a real board).
      const yearStarted = s.sprints.some((sp) => sp.startDate && new Date(sp.startDate).getUTCFullYear() === now.getUTCFullYear() && Date.parse(sp.startDate) <= now.getTime())
      if (yearStarted) expect(resolvePeriod({ period: "year" }, registry, now).sprintIds.length).toBeGreaterThan(0)
    })
  }
})
