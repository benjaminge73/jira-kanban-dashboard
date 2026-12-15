import { describe, it, expect } from "vitest"
import { statusIndex, statusCategory, rejectionCategory, isTerminalDone, isCanceled, isIgnoredRejectionOrigin } from "./status-map"

describe("statusIndex (real-world statuses)", () => {
  it("maps real-world Jira statuses onto the canonical pipeline", () => {
    expect(statusIndex("Backlog")).toBe(0)
    expect(statusIndex("READY")).toBe(0)
    expect(statusIndex("In Progress")).toBe(1)
    expect(statusIndex("Refinement")).toBe(1)
    expect(statusIndex("In Review")).toBe(2)
    expect(statusIndex("Testing IT")).toBe(3)
    expect(statusIndex("Testing QA")).toBe(4)
    expect(statusIndex("Owner validation")).toBe(5)
    expect(statusIndex("Ready for release")).toBe(6)
    expect(statusIndex("Done")).toBe(7)
    expect(statusIndex("CANCELED")).toBe(7)
  })
  it("is case-insensitive and returns -1 for unknown", () => {
    expect(statusIndex("tEsTiNg qa")).toBe(4)
    expect(statusIndex("Nonsense")).toBe(-1)
    expect(statusIndex(null)).toBe(-1)
  })
  it("maps On Hold, which the schema reaches from any status", () => {
    expect(statusIndex("On Hold")).toBe(0)
  })
})

// Legacy workflow (a project migrated onto a new status schema on 2026-06-10):
// every status below disappeared that day, re-stamped onto the current one. The
// indexes follow the migration Jira actually played (fromString → toString),
// cross-checked against the pre-migration transition graph. Without them most
// older transitions score -1 and calcBackflow drops them silently.
describe("statusIndex (legacy workflow, pre 2026-06-10)", () => {
  it("maps the quotation phase onto refinement, as the migration did", () => {
    expect(statusIndex("STUDY")).toBe(1) // → Analysing
    expect(statusIndex("IN QUOTATION")).toBe(1) // → Refinement
    expect(statusIndex("QUOTED")).toBe(1) // → Refinement
    expect(statusIndex("TO QUOTE")).toBe(1)
    expect(statusIndex("To Refine")).toBe(1) // → Analysing
    expect(statusIndex("Refinement In Progress")).toBe(1) // → Refinement
  })
  it("treats VALIDATED as ready-to-start, not as delivered", () => {
    // Migration mapped it to READY, and the graph agrees: QUOTED → VALIDATED → In Progress.
    expect(statusIndex("VALIDATED")).toBe(0)
  })
  it("reads Resolved as done (index 6) — owner decision 2026-07-22", () => {
    // Resolved means dev-done. Index 6 (not 7): isTerminalDone stays === 7, so
    // Resolved never counts as a real delivery for lead/cycle/epics/FTR.
    expect(statusIndex("Resolved")).toBe(6)
    expect(statusCategory("Resolved")).toBe("done")
    expect(isTerminalDone("Resolved")).toBe(false)
  })
  it("ignores Resolved as a rejection origin (its exits were normal progression)", () => {
    // Resolved→Testing_BU was the NORMAL legacy path; at index 6 it reads
    // as a backflow, so calcBackflow skips Resolved-origin events entirely.
    expect(isIgnoredRejectionOrigin("Resolved")).toBe(true)
    expect(isIgnoredRejectionOrigin(" resolved ")).toBe(true)
    expect(isIgnoredRejectionOrigin("Ready for release")).toBe(false)
    expect(isIgnoredRejectionOrigin(null)).toBe(false)
  })
  it("maps TESTING_IT (underscore spelling, found by the 2026-07-22 API audit)", () => {
    expect(statusIndex("TESTING_IT")).toBe(3)
  })
  it("maps the BU test loop", () => {
    expect(statusIndex("Testing_BU")).toBe(4) // → Testing QA
    expect(statusIndex("TEST_OK_BU")).toBe(5) // → Owner validation
    expect(statusIndex("BU REVIEW")).toBe(5) // → Owner validation
  })
  it("maps the release tail", () => {
    expect(statusIndex("PENDING LIVE")).toBe(6) // → Ready for release
    expect(statusIndex("READY_FOR_PROD")).toBe(6)
    expect(statusIndex("PUSHED_TO_PROD")).toBe(6) // → Ready for release
    expect(statusIndex("BU_LIVE")).toBe(7) // → Done
    expect(statusIndex("Closed")).toBe(7) // → Done
  })
  it("parks In Hold with On Hold", () => {
    expect(statusIndex("In Hold")).toBe(0)
  })
  it("keeps the legacy backflows visible to calcBackflow", () => {
    // Each of these was scored -1 → silently dropped. Origin index ≥ 2 = a rejection.
    expect(rejectionCategory(statusIndex("Testing_BU"))).toBe("Test QA")        // idx 4
    expect(rejectionCategory(statusIndex("BU REVIEW"))).toBe("Validation BU")   // idx 5
    expect(rejectionCategory(statusIndex("PENDING LIVE"))).toBe("Release")      // idx 6 → late rejection
    expect(rejectionCategory(statusIndex("Closed"))).toBe("Release")            // idx 7 (Closed→Reopened ×36)
  })
})

describe("statusCategory", () => {
  it("derives todo / in_progress / done", () => {
    expect(statusCategory("Backlog")).toBe("todo")
    expect(statusCategory("In Progress")).toBe("in_progress")
    expect(statusCategory("Testing IT")).toBe("in_progress")
    expect(statusCategory("Owner validation")).toBe("in_progress")
    expect(statusCategory("Ready for release")).toBe("done")
    expect(statusCategory("Done")).toBe("done")
  })
})

describe("rejectionCategory", () => {
  it("classifies backflow origins by stage (finer 22/07 mapping)", () => {
    expect(rejectionCategory(2)).toBe("In review") // Review
    expect(rejectionCategory(3)).toBe("Test IT") // IT Testing
    expect(rejectionCategory(4)).toBe("Test QA") // QA Testing
    expect(rejectionCategory(5)).toBe("Validation BU") // Business Testing / Owner validation
    expect(rejectionCategory(6)).toBe("Release") // Ready for release → late rejection
    expect(rejectionCategory(7)).toBe("Release") // Done/Closed → post-release rework
    expect(rejectionCategory(1)).toBeNull() // In Progress is not a rejection origin
  })
})

describe("isTerminalDone", () => {
  it("only true for the final Done stage", () => {
    expect(isTerminalDone("Done")).toBe(true)
    expect(isTerminalDone("Ready for release")).toBe(false)
  })
  it("stays true for CANCELED, which is terminal even though it is not delivered", () => {
    expect(isTerminalDone("CANCELED")).toBe(true)
  })
})

describe("isCanceled", () => {
  it("recognises the real-world spellings", () => {
    expect(isCanceled("CANCELED")).toBe(true)
    expect(isCanceled("Cancelled")).toBe(true)
    expect(isCanceled(" canceled ")).toBe(true)
  })
  it("is false for delivered and unknown statuses", () => {
    expect(isCanceled("Done")).toBe(false)
    expect(isCanceled("Closed")).toBe(false)
    expect(isCanceled("Nonsense")).toBe(false)
    expect(isCanceled(null)).toBe(false)
  })
})
