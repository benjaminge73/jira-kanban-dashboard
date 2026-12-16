/**
 * What the KPIs are allowed to see. The snapshot stays raw (it is the cached
 * copy of what Jira — or the demo generator — answered); this narrows it down at
 * the data-source boundary, so every KPI shares one definition of "in scope".
 *
 * Out of scope:
 *  - Teams outside the roster. The Atlassian Team field is org-wide, so a ticket
 *    of the project can be tagged with another department's squad, or left blank
 *    ("Unknown"). With a roster (`JIRA_TEAMS` in live mode, `TEAM_ORDER` in demo
 *    mode) it is an allow-list; without one, every named team is kept and only
 *    "Unknown" is dropped (it cannot be attributed, so it would only add noise).
 *  - Cancelled work: terminal but never delivered, so it must not weigh on epics,
 *    lead/cycle time or the first-time-right cohort.
 */

import type { KanbanTicket, StatusTransition } from "@/types/kanban"
import { isCanceled } from "../status-map"

const norm = (team: string) => team.trim().toLowerCase()

/**
 * `roster` null → no allow-list. Matched trimmed + case-insensitively so a
 * casing/spacing drift in the Jira Team name does not silently drop a squad.
 */
export function isInKpiScope(t: KanbanTicket, roster: readonly string[] | null): boolean {
  if (isCanceled(t.status)) return false
  if (!t.team || norm(t.team) === "unknown") return false
  return roster === null || roster.some((r) => norm(r) === norm(t.team))
}

/** Narrow tickets to the KPI scope, dropping the transitions left orphaned. */
export function scopeSnapshot(
  tickets: KanbanTicket[],
  transitions: StatusTransition[],
  roster: readonly string[] | null
) {
  const kept = tickets.filter((t) => isInKpiScope(t, roster))
  const keys = new Set(kept.map((t) => t.issue_key))
  return { tickets: kept, transitions: transitions.filter((tr) => keys.has(tr.issue_key)) }
}
