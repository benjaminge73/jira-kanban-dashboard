"use server"

import { getDataSource, getMode } from "../data-source"
import { getJiraConfig } from "../jira/config"
import { teamCode, AVERAGE_COLOR } from "../teams"

export interface UiMeta {
  teams: string[]
  teamColors: Record<string, string>
  teamCodes: Record<string, string>
  averageColor: string
  /** Browsable Jira site, for the ticket links. undefined when JIRA_SITE_URL is unset. */
  jiraSiteUrl?: string
}

/** Single call for pages to retrieve team metadata to pass to client components. */
export async function getUiMeta(): Promise<UiMeta> {
  const source = getDataSource()
  const [teams, teamColors] = await Promise.all([source.getTeams(), source.getTeamColors()])
  const teamCodes = Object.fromEntries(teams.map((t) => [t, teamCode(t)]))
  return { teams, teamColors, teamCodes, averageColor: AVERAGE_COLOR, jiraSiteUrl: getMode() === "live" ? getJiraConfig().siteUrl : undefined }
}
