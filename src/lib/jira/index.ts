/**
 * Jira data orchestration: search issues, fetch complete status changelogs,
 * map everything to the internal model, build the sprint registry, and cache
 * the snapshot in the Next.js Data Cache (durable on Vercel, tag-invalidated by
 * the daily cron). A per-process single-flight guard avoids duplicate fetches
 * within one request burst.
 */

import { unstable_cache } from "next/cache"
import type { KanbanTicket, StatusTransition } from "../../types/kanban"
import { bulkFetchStatusChangelogs, fetchIssueComments, searchAllIssues } from "./client"
import { getJiraConfig } from "./config"
import { adfToPlainText, mapChangelogToTransitions, mapIssueToTicket } from "./mapping"
import { decodeSnapshot, encodeSnapshot, type JiraSnapshot } from "./snapshot-codec"
import { buildSprintRegistry } from "../sprints"

export const JIRA_SNAPSHOT_TAG = "jira-snapshot"

export type { JiraSnapshot }

interface JiraCache {
  inflight: Promise<JiraSnapshot> | null
  comments: Map<string, { fetchedAt: number; comments: { author: string; created: string; body: string }[] }>
}

const globalCache = globalThis as typeof globalThis & { __jiraCache?: JiraCache }

function cache(): JiraCache {
  if (!globalCache.__jiraCache) {
    globalCache.__jiraCache = { inflight: null, comments: new Map() }
  }
  return globalCache.__jiraCache
}

function buildJql(): string {
  const cfg = getJiraConfig()
  const filter =
    cfg.extraJql ??
    `issuetype in (Story, Task, Bug, Defect, Epic) AND (created >= "${cfg.dataSince}" OR resolved >= "${cfg.dataSince}")`
  return `project = "${cfg.projectKey}" AND (${filter}) ORDER BY created ASC`
}

async function fetchSnapshot(): Promise<JiraSnapshot> {
  const cfg = getJiraConfig()
  const fields = [
    "summary",
    "status",
    "issuetype",
    "project",
    "created",
    "resolutiondate",
    "priority",
    cfg.teamField,
    cfg.sprintField,
    cfg.storyPointsField,
    cfg.epicLinkField,
    cfg.mandaysSource,
  ]

  const issues = await searchAllIssues(buildJql(), fields)
  if (issues.length === 0) {
    // Jira answers 200 with an empty result set instead of 401 when the credentials
    // are not accepted (e.g. a scoped API token used against the site URL rather
    // than https://api.atlassian.com/ex/jira/<cloudId>). Never render an empty
    // dashboard out of it.
    throw new Error(
      `Jira returned 0 issues for ${cfg.projectKey}. Check JIRA_BASE_URL / JIRA_EMAIL / JIRA_API_TOKEN.`
    )
  }
  const changelogs = await bulkFetchStatusChangelogs(
    issues.map((i) => ({ id: i.id, key: i.key }))
  )

  const tickets: KanbanTicket[] = []
  const rawSprints = []
  for (const issue of issues) {
    const { ticket, sprints } = mapIssueToTicket(issue, cfg)
    tickets.push(ticket)
    rawSprints.push(...sprints)
  }

  const transitions: StatusTransition[] = []
  for (const issue of issues) {
    const histories = changelogs.get(issue.key) ?? []
    transitions.push(
      ...mapChangelogToTransitions(issue.key, histories, cfg, transitions.length + 1)
    )
  }

  const sprints = [...buildSprintRegistry(rawSprints).values()]
  return { tickets, transitions, sprints, fetchedAt: Date.now() }
}

/**
 * Durable Data Cache wrapper. The entry never expires on its own: the daily cron
 * (/api/cron/refresh) is the only writer, so it pays the ~20s Jira fetch and page
 * requests always hit a warm cache. A time-based TTL here would silently make a
 * page request pay that fetch instead, every TTL, all day long.
 */
async function cachedSnapshot(): Promise<JiraSnapshot> {
  const encoded = await unstable_cache(
    async () => encodeSnapshot(await fetchSnapshot()),
    ["jira-snapshot"],
    { tags: [JIRA_SNAPSHOT_TAG], revalidate: false }
  )()
  return decodeSnapshot(encoded)
}

export async function getJiraData(): Promise<JiraSnapshot> {
  const c = cache()
  if (c.inflight) return c.inflight

  c.inflight = cachedSnapshot()
    .catch((err) => {
      console.error("[jira] failed to fetch data:", err)
      // Generic message: Next.js shows it via the error boundary; details stay in server logs
      throw new Error(
        "Could not load data from Jira. Check the JIRA_* environment variables and server logs."
      )
    })
    .finally(() => {
      c.inflight = null
    })

  return c.inflight
}

const COMMENTS_TTL_MS = 60_000

export async function getJiraRejectionComments(
  issueKey: string,
  transitionDate: string
): Promise<{ author: string; created: string; body: string }[]> {
  const c = cache()
  const cached = c.comments.get(issueKey)

  let all: { author: string; created: string; body: string }[]
  if (cached && Date.now() - cached.fetchedAt < COMMENTS_TTL_MS) {
    all = cached.comments
  } else {
    try {
      const raw = await fetchIssueComments(issueKey)
      all = raw.map((comment) => ({
        author: comment.author?.displayName ?? "Unknown",
        created: comment.created,
        body: adfToPlainText(comment.body),
      }))
    } catch (err) {
      console.error(`[jira] failed to fetch comments for ${issueKey}:`, err)
      return []
    }
    c.comments.set(issueKey, { fetchedAt: Date.now(), comments: all })
  }

  // Keep comments within ±24h of the rejection transition (matches the UI copy)
  const pivot = new Date(transitionDate).getTime()
  const dayMs = 86_400_000
  return all.filter((comment) => {
    const t = new Date(comment.created).getTime()
    return !isNaN(t) && Math.abs(t - pivot) <= dayMs
  })
}
