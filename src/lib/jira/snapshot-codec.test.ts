import { describe, expect, it } from "vitest"
import { decodeSnapshot, encodeSnapshot } from "./snapshot-codec"
import type { JiraSnapshot } from "./snapshot-codec"

function snapshot(overrides: Partial<JiraSnapshot> = {}): JiraSnapshot {
  return {
    tickets: [],
    transitions: [],
    sprints: [],
    fetchedAt: 1_700_000_000_000,
    ...overrides,
  }
}

describe("snapshot codec", () => {
  it("round-trips a snapshot", () => {
    const snap = snapshot({
      tickets: [{ key: "DEMO-1", team: "CHK" }] as unknown as JiraSnapshot["tickets"],
      sprints: [{ id: 1, name: "Sprint 1" }] as unknown as JiraSnapshot["sprints"],
    })
    expect(decodeSnapshot(encodeSnapshot(snap))).toEqual(snap)
  })

  it("encodes to a payload far below the 2MB Data Cache limit", () => {
    // Repetitive but realistic-sized snapshot (~1900 tickets, ~12k transitions)
    const snap = snapshot({
      tickets: Array.from({ length: 1900 }, (_, i) => ({
        key: `DEMO-${i}`,
        summary: "Some reasonably long ticket summary that repeats a lot",
        status: "Done",
        team: "Customer Relations",
      })) as unknown as JiraSnapshot["tickets"],
      transitions: Array.from({ length: 12_000 }, (_, i) => ({
        id: i,
        issue_key: `DEMO-${i % 1900}`,
        from_status: "In Progress",
        to_status: "Review",
        transition_date: "2026-03-01T10:00:00.000Z",
      })) as unknown as JiraSnapshot["transitions"],
    })
    const encoded = encodeSnapshot(snap)
    expect(Buffer.byteLength(encoded)).toBeLessThan(2_000_000)
    expect(decodeSnapshot(encoded).transitions).toHaveLength(12_000)
  })
})
