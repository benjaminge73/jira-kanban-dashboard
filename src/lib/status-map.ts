// Single source of truth for the canonical Kanban pipeline and how the real
// Jira statuses map onto it. Replaces the duplicated getStatusIndex
// closures that used to live in kpis.ts.
//
// Canonical pipeline (index order):
//   0 Backlog → 1 In Progress → 2 Review → 3 IT Testing → 4 QA Testing
//   → 5 Business Testing → 6 Ready for Release → 7 Done
//
// Status names met on real Jira projects are folded in as aliases so the KPIs
// work even without a JIRA_STATUS_MAPPING override.
//
// A project can also carry TWO workflows in its history: when Jira migrates a
// project onto a new status schema, every transition before the migration date
// keeps the legacy names. Those legacy statuses are aliased here too — without
// them most of the older transitions score -1 and calcBackflow drops them
// without a trace. Their indexes come from the migration Jira actually played
// (the fromString → toString pairs of the migration day), cross-checked against
// the pre-migration transition graph. The legacy workflow supported here:
//
//   Open ─┬──────────────────────────→ VALIDATED ─→ In Progress ─→ Peer Review
//         └→ STUDY ⇄ IN QUOTATION → QUOTED ↗                            │
//                                                                       ↓
//   Closed ←─ PENDING LIVE ←─┬─ TEST_OK_BU ←─ Testing_BU ←─────────  Resolved
//                            └─────────────────────────────────────────┘
//   (side branch: In Progress → BU REVIEW → READY_FOR_PROD → PUSHED_TO_PROD → BU_LIVE → Done)

export const PIPELINE = [
  "Backlog", "In Progress", "Review", "IT Testing",
  "QA Testing", "Business Testing", "Ready for Release", "Done",
] as const

const STATUS_INDEX: Record<string, number> = {
  // 0 — To Do
  "backlog": 0, "blocked": 0, "ready": 0, "to do": 0, "open": 0, "new": 0,
  "selected for development": 0, "on hold": 0,
  // 0 — legacy: VALIDATED sat right before In Progress, and the
  // migration re-stamped it as READY. Despite the name, it is not a delivery.
  "validated": 0, "in hold": 0,
  // 1 — In Progress
  "in progress": 1, "analysing": 1, "analyzing": 1, "refinement": 1,
  "in development": 1, "to fix": 1, "reopened": 1,
  // 1 — legacy quotation/refinement phase (migrated onto Analysing/Refinement)
  "study": 1, "in quotation": 1, "quoted": 1, "to quote": 1,
  "to refine": 1, "refinement in progress": 1,
  // 2 — Review
  "review": 2, "in review": 2, "code review": 2, "peer review": 2,
  // 3 — IT Testing
  "it testing": 3, "testing it": 3, "testing qual-it": 3, "testing qual it": 3,
  // 3 — legacy: TESTING_IT (underscore spelling), met on a real project — it was
  // silently dropped as unmapped before this alias.
  "testing_it": 3,
  // 4 — QA Testing
  "qa testing": 4, "testing qa": 4, "testing qual-bu": 4, "testing qual bu": 4,
  "testing_bu": 4, // legacy, migrated onto Testing QA
  // 5 — Business Testing
  "business testing": 5, "owner validation": 5, "validating on staging": 5, "uat": 5,
  "test_ok_bu": 5, "bu review": 5, // legacy, both migrated onto Owner validation
  // 6 — Ready for Release
  "ready for release": 6, "ready to release": 6,
  "pending live": 6, "ready_for_prod": 6, "pushed_to_prod": 6, // legacy
  // 6 — legacy: Resolved means dev-done. Owner decision (2026-07-22): read it as
  // "done" (index 6, statusCategory → done), NOT 7 — isTerminalDone stays === 7,
  // so lead/cycle time, epics and the FTR cohort never count Resolved as a real
  // Done, and firstDoneDate still accepts Resolved→Closed (6→7) as a delivery.
  // Its backflows are excluded from the rejection counts instead (see
  // isIgnoredRejectionOrigin below), because at index 6 the NORMAL legacy path
  // Resolved→Testing_BU (6→4, the most common legacy path) would read as a backflow.
  "resolved": 6,
  // 7 — Done
  "done": 7, "canceled": 7, "cancelled": 7, "closed": 7,
  "bu_live": 7, // legacy, migrated onto Done
}

/** Pipeline index of a status name (canonical or real Jira name). -1 if unknown. */
export function statusIndex(status: string | null | undefined): number {
  if (!status) return -1
  const i = STATUS_INDEX[status.trim().toLowerCase()]
  return i === undefined ? -1 : i
}

export type StatusCategory = "todo" | "in_progress" | "done"

/** Jira-like status category derived from the pipeline index. */
export function statusCategory(status: string | null | undefined): StatusCategory {
  const i = statusIndex(status)
  if (i <= 0) return "todo"
  if (i >= 6) return "done"
  return "in_progress"
}

export const DONE_INDEX = 7
/** Whether a status is a terminal "done" pipeline stage (Done / Ready for Release). */
export function isDoneStatus(status: string | null | undefined): boolean {
  return statusIndex(status) >= 6
}
export function isTerminalDone(status: string | null | undefined): boolean {
  return statusIndex(status) === DONE_INDEX
}

const CANCELED_STATUSES = new Set(["canceled", "cancelled"])
/**
 * Cancelled work is terminal (it stays at DONE_INDEX so backflow and Done-date
 * logic keep treating it as an end state) but it was never delivered, so every
 * KPI excludes it. See isInKpiScope() in data-source/scope.ts.
 */
export function isCanceled(status: string | null | undefined): boolean {
  return !!status && CANCELED_STATUSES.has(status.trim().toLowerCase())
}

// Finer rejection categories (owner ask 22/07: "plus de catégories"), one per
// pipeline stage the ticket was pushed back FROM. Testing is now split IT/QA/BU
// and the post-release bucket is "Release". Kept in pipeline order so the ordinal
// colour ramp and the stacked bars read left→right along the flow.
export const REJECTION_CATEGORIES = [
  "In review", "Test IT", "Test QA", "Validation BU", "Release",
] as const
export type RejectionCategory = (typeof REJECTION_CATEGORIES)[number]

/** A zeroed record over every rejection category (single source, no literals). */
export function emptyRejectionRecord(): Record<RejectionCategory, number> {
  return { "In review": 0, "Test IT": 0, "Test QA": 0, "Validation BU": 0, "Release": 0 }
}

/**
 * Category of a backflow that ORIGINATES at `fromIndex` (the ticket moved back
 * from this stage). Only stages ≥ Review (2) count as rejections — a move back
 * from In Progress / Backlog is re-planning, not a reviewer/tester rejection.
 *   Review (2) → In review · IT Testing (3) → Test IT · QA Testing (4) → Test QA
 *   · Business Testing / Owner validation (5) → Validation BU · Ready for release
 *   & terminal (≥ 6) → Release (post-release rework: Closed→Reopened, Done→…).
 */
export function rejectionCategory(fromIndex: number): RejectionCategory | null {
  if (fromIndex < 2) return null
  if (fromIndex === 2) return "In review"
  if (fromIndex === 3) return "Test IT"
  if (fromIndex === 4) return "Test QA"
  if (fromIndex === 5) return "Validation BU"
  return "Release"
}

/**
 * Backflow origins excluded from the rejection counts entirely (owner decision,
 * 2026-07-22). `Resolved` sits at index 6 so its category reads "done", but in
 * the legacy workflow moving OUT of Resolved was normal progression
 * (Resolved→Testing_BU) or ordinary dev rework (Resolved→In Progress)
 * — counting those as rejections would bury the real late rejections under
 * normal progression.
 * Name-based on purpose: no other index-6 status must be skipped.
 */
const IGNORED_REJECTION_ORIGINS = new Set(["resolved"])
export function isIgnoredRejectionOrigin(status: string | null | undefined): boolean {
  return !!status && IGNORED_REJECTION_ORIGINS.has(status.trim().toLowerCase())
}
