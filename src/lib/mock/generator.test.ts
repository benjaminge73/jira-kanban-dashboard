import { describe, it, expect } from "vitest"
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
      let status = "To Do"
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
