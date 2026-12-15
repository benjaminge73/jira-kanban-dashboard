import { describe, it, expect } from "vitest"
import type { KanbanTicket, StatusTransition } from "@/types/kanban"
import { TEAM_ORDER } from "../teams"
import { isInKpiScope, scopeSnapshot } from "./scope"

function ticket(p: Partial<KanbanTicket>): KanbanTicket {
  return {
    issue_key: "DEMO-1", project_key: "DEMO", team: "Squad Mobile",
    issue_type: "Story", is_bug: false, is_defect: false, is_epic: false, summary: "s",
    status: "Done", status_category: "done", created_date: "2026-06-01T09:00:00.000Z",
    resolution_date: "2026-06-10T09:00:00.000Z", story_points: 0, dev_mandays: 0,
    sprint_ids: [], epic_link: null, priority: null, ...p,
  }
}
function tr(issue: string, date: string): StatusTransition {
  return { id: 1, issue_key: issue, from_status: "In Progress", to_status: "Done", transition_date: date, author: null }
}

describe("isInKpiScope with a roster", () => {
  it("keeps every squad of the roster", () => {
    for (const team of TEAM_ORDER) expect(isInKpiScope(ticket({ team }), TEAM_ORDER)).toBe(true)
  })
  it("matches a squad name trimmed and case-insensitively (Jira casing/spacing drift)", () => {
    expect(isInKpiScope(ticket({ team: "  squad platform " }), TEAM_ORDER)).toBe(true)
  })
  it("drops a squad leaked from another department by the org-wide Team field", () => {
    expect(isInKpiScope(ticket({ team: "Some Other Team" }), TEAM_ORDER)).toBe(false)
  })
})

describe("isInKpiScope without a roster", () => {
  it("keeps any named team", () => {
    expect(isInKpiScope(ticket({ team: "Some Other Team" }), null)).toBe(true)
  })
  it("drops tickets with no resolvable team", () => {
    expect(isInKpiScope(ticket({ team: "Unknown" }), null)).toBe(false)
    expect(isInKpiScope(ticket({ team: "" }), null)).toBe(false)
  })
  it("drops cancelled work whatever the team", () => {
    expect(isInKpiScope(ticket({ status: "CANCELED" }), null)).toBe(false)
  })
})

describe("scopeSnapshot", () => {
  it("drops the transitions of the tickets it removed", () => {
    const tickets = [
      ticket({ issue_key: "A" }),
      ticket({ issue_key: "B", status: "CANCELED" }),
      ticket({ issue_key: "C", team: "Unknown" }),
    ]
    const transitions = [tr("A", "2026-06-10T09:00:00Z"), tr("B", "2026-06-11T09:00:00Z"), tr("C", "2026-06-12T09:00:00Z")]
    const out = scopeSnapshot(tickets, transitions, TEAM_ORDER)
    expect(out.tickets.map((t) => t.issue_key)).toEqual(["A"])
    expect(out.transitions.map((t) => t.issue_key)).toEqual(["A"])
  })
})
