import type { KanbanTicket, StatusTransition } from "../../types/kanban"
import type { SprintInfo } from "../sprints"

/** "live" = Jira, "demo" = generated data. Decided server-side from the env. */
export type AppMode = "live" | "demo"

export interface RejectionComment {
  author: string
  created: string
  body: string
}

/**
 * The data backend, implemented twice (see data-source/index.ts): live (Jira
 * Cloud API, cached in the Next.js Data Cache) and demo (generated in memory).
 */
export interface DataSource {
  getTickets(): Promise<KanbanTicket[]>
  getTransitions(): Promise<StatusTransition[]>
  getSprints(): Promise<SprintInfo[]>
  /** When the cached snapshot was fetched from Jira (epoch ms). */
  getFetchedAt(): Promise<number>
  /**
   * yyyy-MM-dd from which the data is complete. Anything before it is only
   * partially loaded, so it cannot be compared against. See JiraConfig.dataSince.
   */
  getDataSince(): Promise<string>
  getRejectionComments(issueKey: string, transitionDate: string): Promise<RejectionComment[]>
  /** Team names in display order, derived from the data. */
  getTeams(): Promise<string[]>
  /** Hex color per team (chart fallbacks behind CSS variables). */
  getTeamColors(): Promise<Record<string, string>>
}
