/**
 * The mode switch. Live mode (all four required JIRA_* variables set): tickets,
 * transitions, sprints and comments come from Jira, cached in the Next.js Data
 * Cache. Demo mode (anything else): the same shapes come from the in-memory demo
 * generator, so the whole app can be browsed with zero configuration.
 * Teams + colors are derived from the scoped snapshot in both modes.
 */

import { getJiraData, getJiraRejectionComments } from "../jira"
import { getJiraConfig, isJiraConfigured } from "../jira/config"
import { demoRejectionComments, generateDemoSnapshot, type DemoSnapshot } from "../mock/generator"
import { filterBilledDays, generateDemoFinancials, type DemoFinancials } from "../mock/financial"
import { orderTeams, colorForTeams, TEAM_ORDER } from "../teams"
import { scopeSnapshot } from "./scope"
import type { AppMode, DataSource } from "./types"

export type { AppMode, DataSource, RejectionComment } from "./types"

/** Server-only: never pass JIRA_* values to the client, only this flag. */
export function getMode(): AppMode {
  return isJiraConfigured() ? "live" : "demo"
}

// ── Demo: regenerated once per UTC day and per server process (it takes ~100 ms).
const demoCache = globalThis as typeof globalThis & { __demo?: { day: string; snap: DemoSnapshot; at: number } }
function getDemo() {
  const day = new Date().toISOString().slice(0, 10)
  if (demoCache.__demo?.day !== day) {
    demoCache.__demo = { day, snap: generateDemoSnapshot(new Date()), at: Date.now() }
  }
  return demoCache.__demo
}

// Budget figures: same once-per-day regeneration, separate entry since only /budget needs them.
const financialCache = globalThis as typeof globalThis & { __demoFinancials?: { day: string; data: DemoFinancials } }
function getDemoFinancials() {
  const day = new Date().toISOString().slice(0, 10)
  if (financialCache.__demoFinancials?.day !== day) {
    financialCache.__demoFinancials = { day, data: generateDemoFinancials(new Date()) }
  }
  return financialCache.__demoFinancials.data
}

const demoSource: DataSource = {
  getTickets: async () => scopeSnapshot(getDemo().snap.tickets, getDemo().snap.transitions, TEAM_ORDER).tickets,
  getTransitions: async () => scopeSnapshot(getDemo().snap.tickets, getDemo().snap.transitions, TEAM_ORDER).transitions,
  getSprints: async () => getDemo().snap.sprints,
  getFetchedAt: async () => getDemo().at,
  getDataSince: async () => getDemo().snap.dataSince,
  getRejectionComments: async (issueKey, transitionDate) => demoRejectionComments(issueKey, transitionDate),
  getTeams: async () => [...TEAM_ORDER],
  getTeamColors: async () => colorForTeams([...TEAM_ORDER]),
  getBilledDays: async (periodType, range) => filterBilledDays(getDemoFinancials().billed, periodType, range),
  getPlannedRates: async () => getDemoFinancials().plannedRates,
}

// ── Live: Jira.
/** The snapshot narrowed to what the KPIs may count. See scope.ts. */
async function getScoped() {
  const { tickets, transitions } = await getJiraData()
  return scopeSnapshot(tickets, transitions, getJiraConfig().teams)
}

async function getAllTeams(): Promise<string[]> {
  const { tickets } = await getScoped()
  const teams = new Set<string>()
  for (const t of tickets) if (t.team) teams.add(t.team)
  return orderTeams([...teams], getJiraConfig().teams ?? [])
}

const liveSource: DataSource = {
  getTickets: async () => (await getScoped()).tickets,
  getTransitions: async () => (await getScoped()).transitions,
  getSprints: async () => (await getJiraData()).sprints,
  getFetchedAt: async () => (await getJiraData()).fetchedAt,
  getDataSince: async () => getJiraConfig().dataSince,
  getRejectionComments: (issueKey, transitionDate) =>
    getJiraRejectionComments(issueKey, transitionDate),
  getTeams: getAllTeams,
  getTeamColors: async () => colorForTeams(await getAllTeams()),
  // No financial data in Jira and no store (see types.ts): the Budget tab is demo-only.
  getBilledDays: async () => [],
  getPlannedRates: async () => [],
}

export function getDataSource(): DataSource {
  return getMode() === "live" ? liveSource : demoSource
}
