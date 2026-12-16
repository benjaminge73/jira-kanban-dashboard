/**
 * Maps Jira Cloud API payloads to the app's internal data model.
 */

import type { KanbanTicket, StatusTransition } from "../../types/kanban"
import type { JiraChangeHistory, JiraIssue } from "./client"
import type { JiraConfig } from "./config"
import type { RawSprint } from "../sprints"
import { statusCategory } from "../status-map"

const SECONDS_PER_MANDAY = 28_800 // 8h working day

/** Applies the optional JIRA_STATUS_MAPPING (case-insensitive on input). */
export function mapStatus(name: string | null | undefined, cfg: JiraConfig): string {
  if (!name) return ""
  return cfg.statusMapping[name.toLowerCase()] ?? name
}

/**
 * Extracts the team label from the Jira Team field (customfield_10001), which is
 * an object { id, name, title }. Falls back to select-option / string shapes.
 */
export function extractTeam(fieldValue: unknown): string {
  const first = Array.isArray(fieldValue) ? fieldValue[0] : fieldValue
  if (typeof first === "string" && first.trim()) return first.trim()
  if (first && typeof first === "object") {
    const obj = first as { name?: unknown; title?: unknown; value?: unknown }
    for (const key of ["name", "title", "value"] as const) {
      if (typeof obj[key] === "string" && (obj[key] as string).trim()) return (obj[key] as string).trim()
    }
  }
  return "Unknown"
}

/** Parses the Jira sprint field (array of sprint objects) into RawSprint[]. */
export function extractSprints(fieldValue: unknown): RawSprint[] {
  if (!Array.isArray(fieldValue)) return []
  const out: RawSprint[] = []
  for (const s of fieldValue) {
    if (!s || typeof s !== "object") continue
    const o = s as Record<string, unknown>
    if (typeof o.id !== "number") continue
    out.push({
      id: o.id,
      name: typeof o.name === "string" ? o.name : String(o.id),
      state: (o.state as RawSprint["state"]) ?? "closed",
      boardId: typeof o.boardId === "number" ? o.boardId : 0,
      startDate: typeof o.startDate === "string" ? o.startDate : null,
      endDate: typeof o.endDate === "string" ? o.endDate : null,
      completeDate: typeof o.completeDate === "string" ? o.completeDate : null,
    })
  }
  return out
}

/** Flattens an Atlassian Document Format node tree to plain text. */
export function adfToPlainText(adf: unknown): string {
  if (typeof adf === "string") return adf
  if (!adf || typeof adf !== "object") return ""
  const node = adf as { type?: string; text?: string; content?: unknown[] }
  if (node.type === "text" && typeof node.text === "string") return node.text
  if (!Array.isArray(node.content)) return ""
  const parts = node.content.map(adfToPlainText).filter(Boolean)
  const isBlock = node.type === "paragraph" || node.type === "heading"
  return parts.join(isBlock ? " " : "\n").trim()
}

function toIsoDate(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null
  const d = new Date(value)
  return isNaN(d.getTime()) ? null : d.toISOString()
}

export interface MappedIssue {
  ticket: KanbanTicket
  sprints: RawSprint[]
}

export function mapIssueToTicket(issue: JiraIssue, cfg: JiraConfig): MappedIssue {
  const f = issue.fields
  const rawStatus = (f.status as { name?: string } | undefined)?.name ?? "Unknown"
  const status = mapStatus(rawStatus, cfg)
  const issueType = (f.issuetype as { name?: string } | undefined)?.name ?? "Task"
  const timeSeconds = Number(f[cfg.mandaysSource]) || 0
  const sprints = extractSprints(f[cfg.sprintField])
  const epicLinkRaw = f[cfg.epicLinkField]

  const ticket: KanbanTicket = {
    issue_key: issue.key,
    project_key: (f.project as { key?: string } | undefined)?.key ?? cfg.projectKey,
    team: extractTeam(f[cfg.teamField]),
    issue_type: issueType,
    is_bug: cfg.bugIssueTypes.some((b) => b.toLowerCase() === issueType.toLowerCase()),
    is_defect: issueType.toLowerCase() === "defect",
    is_epic: issueType.toLowerCase() === "epic",
    summary: typeof f.summary === "string" ? f.summary : "",
    status,
    status_category: statusCategory(status),
    created_date: toIsoDate(f.created) ?? new Date().toISOString(),
    resolution_date: toIsoDate(f.resolutiondate),
    story_points: Number(f[cfg.storyPointsField]) || 0,
    dev_mandays: timeSeconds / SECONDS_PER_MANDAY,
    sprint_ids: sprints.map((s) => s.id),
    epic_link: typeof epicLinkRaw === "string" ? epicLinkRaw : null,
    priority: (f.priority as { name?: string } | undefined)?.name ?? null,
  }
  return { ticket, sprints }
}

export function mapChangelogToTransitions(
  issueKey: string,
  histories: JiraChangeHistory[],
  cfg: JiraConfig,
  startId: number
): StatusTransition[] {
  const transitions: StatusTransition[] = []
  let id = startId

  const sorted = [...histories].sort(
    (a, b) => new Date(a.created).getTime() - new Date(b.created).getTime()
  )

  for (const history of sorted) {
    for (const item of history.items ?? []) {
      if (item.field !== "status") continue
      transitions.push({
        id: id++,
        issue_key: issueKey,
        from_status: item.fromString ? mapStatus(item.fromString, cfg) : null,
        to_status: mapStatus(item.toString, cfg),
        transition_date: new Date(history.created).toISOString(),
        author: history.author?.displayName ?? null,
      })
    }
  }

  return transitions
}
