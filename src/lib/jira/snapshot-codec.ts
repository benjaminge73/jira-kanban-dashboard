/**
 * The Jira snapshot is ~3MB of JSON, over the 2MB-per-entry limit of the
 * Next.js Data Cache. Gzipping it before it goes into `unstable_cache` brings it
 * to a few hundred KB, so the cache write actually succeeds.
 */

import { gzipSync, gunzipSync } from "node:zlib"
import type { KanbanTicket, StatusTransition } from "../../types/kanban"
import type { SprintInfo } from "../sprints"

export interface JiraSnapshot {
  tickets: KanbanTicket[]
  transitions: StatusTransition[]
  sprints: SprintInfo[]
  fetchedAt: number
}

export function encodeSnapshot(snapshot: JiraSnapshot): string {
  return gzipSync(Buffer.from(JSON.stringify(snapshot))).toString("base64")
}

export function decodeSnapshot(encoded: string): JiraSnapshot {
  return JSON.parse(gunzipSync(Buffer.from(encoded, "base64")).toString()) as JiraSnapshot
}
