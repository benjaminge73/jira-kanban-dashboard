/**
 * Jira Cloud configuration, read from environment variables (server-side only).
 * Live mode is on when the four required variables are set (see isJiraConfigured);
 * otherwise the app serves the demo snapshot. Custom-field IDs default to common
 * Jira Cloud values so minimal env is required.
 */

import { z } from "zod"
import { rollingDataSince } from "../data-since"

const requiredVars = [
  "JIRA_BASE_URL",
  "JIRA_EMAIL",
  "JIRA_API_TOKEN",
  "JIRA_PROJECT_KEY",
] as const

const configSchema = z.object({
  baseUrl: z.url().transform((u) => u.replace(/\/+$/, "")),
  email: z.string().min(1),
  apiToken: z.string().min(1),
  projectKey: z.string().min(1),
  // Custom fields (common Jira Cloud defaults; override via env if needed)
  teamField: z.string().min(1).default("customfield_10001"),
  sprintField: z.string().min(1).default("customfield_10020"),
  storyPointsField: z.string().min(1).default("customfield_10034"),
  epicLinkField: z.string().min(1).default("customfield_10014"),
  // Issue types treated as "bugs" for the quality metrics
  bugIssueTypes: z.array(z.string()).default(["Bug", "Defect"]),
  // Which Jira time field feeds dev_mandays (seconds, converted to 8h days)
  mandaysSource: z.enum(["timespent", "timeoriginalestimate"]).default("timespent"),
  /**
   * The browsable site URL (https://<org>.atlassian.net), used only to link a
   * ticket from the UI. It is NOT baseUrl: that one has to be the Atlassian
   * gateway (https://api.atlassian.com/ex/jira/<cloudId>) when the token is
   * scoped, and no browser can open the gateway. Unset → no link, no crash.
   */
  siteUrl: z.url().transform((u) => u.replace(/\/+$/, "")).optional(),
  extraJql: z.string().optional(),
  /**
   * The date from which the snapshot holds COMPLETE data — the boundary used by
   * the default JQL below. It also gates the previous-period comparison on the
   * KPI cards: a window starting before it is only *partially* loaded, because
   * tickets created earlier still come in when they were resolved after it — a
   * thousand completed tickets compared against a handful of stragglers would
   * read as a trend. Override it together with JIRA_JQL. Default: rolling, the
   * first day of the quarter four quarters back (see data-since.ts).
   */
  dataSince: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(() => rollingDataSince()),
  // Maps real Jira status names (lowercase) → canonical pipeline names
  statusMapping: z.record(z.string(), z.string()).default({}),
  maxIssues: z.coerce.number().int().positive().default(5000),
  /**
   * Squad roster (JIRA_TEAMS, comma-separated, in display order). Set → only
   * these teams reach the KPIs (allow-list, see data-source/scope.ts). Unset →
   * every named team is kept.
   */
  teams: z.array(z.string().min(1)).nullable().default(null),
})

export type JiraConfig = z.infer<typeof configSchema>

export function isJiraConfigured(): boolean {
  return requiredVars.every((v) => !!process.env[v])
}

let cachedConfig: JiraConfig | null = null

export function getJiraConfig(): JiraConfig {
  if (cachedConfig) return cachedConfig

  let statusMapping: Record<string, string> = {}
  if (process.env.JIRA_STATUS_MAPPING) {
    try {
      const parsed = JSON.parse(process.env.JIRA_STATUS_MAPPING)
      statusMapping = Object.fromEntries(
        Object.entries(parsed).map(([k, v]) => [k.toLowerCase(), String(v)])
      )
    } catch {
      throw new Error("JIRA_STATUS_MAPPING is not valid JSON")
    }
  }

  const bugTypes = process.env.JIRA_BUG_ISSUE_TYPES
    ? process.env.JIRA_BUG_ISSUE_TYPES.split(",").map((s) => s.trim()).filter(Boolean)
    : undefined

  cachedConfig = configSchema.parse({
    baseUrl: process.env.JIRA_BASE_URL,
    email: process.env.JIRA_EMAIL,
    apiToken: process.env.JIRA_API_TOKEN,
    projectKey: process.env.JIRA_PROJECT_KEY,
    teamField: process.env.JIRA_TEAM_FIELD || undefined,
    sprintField: process.env.JIRA_SPRINT_FIELD || undefined,
    storyPointsField: process.env.JIRA_STORY_POINTS_FIELD || undefined,
    epicLinkField: process.env.JIRA_EPIC_LINK_FIELD || undefined,
    bugIssueTypes: bugTypes,
    mandaysSource: process.env.JIRA_MANDAYS_SOURCE || undefined,
    siteUrl: process.env.JIRA_SITE_URL || undefined,
    extraJql: process.env.JIRA_JQL || undefined,
    dataSince: process.env.JIRA_DATA_SINCE || undefined,
    statusMapping,
    maxIssues: process.env.JIRA_MAX_ISSUES || undefined,
    teams: process.env.JIRA_TEAMS
      ? process.env.JIRA_TEAMS.split(",").map((s) => s.trim()).filter(Boolean)
      : undefined,
  })
  return cachedConfig
}
