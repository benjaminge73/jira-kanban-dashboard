"use server"

import { getDataSource } from "../data-source"
import { resolvePeriod, type ResolvedPeriod } from "../period"
import { deriveMonthlyFromWeekly } from "../financial/derive-monthly"
import {
  budgetComparisonWindow, budgetEvolution, budgetMetrics, forecastEnd, type BudgetMetrics,
} from "../financial/budget"
import type { BilledDayEntry, BudgetChartPoint, DateRange } from "../../types/financial"

export interface BudgetData {
  period: ResolvedPeriod
  cards: BudgetMetrics
  /** null when the previous window is not covered by the data — never a fake 0. */
  past: BudgetMetrics | null
  chart: BudgetChartPoint[]
}

/**
 * Monthly entries are authoritative; when only weekly ones exist, the monthly
 * figures are derived from them (boundary weeks split on working days).
 */
async function monthlyBilled(range: DateRange): Promise<BilledDayEntry[]> {
  const ds = getDataSource()
  const monthly = await ds.getBilledDays("month", range)
  if (monthly.length > 0) return monthly
  return deriveMonthlyFromWeekly(await ds.getBilledDays("week", range))
}

/** Budget page data for the period selected in the sidebar (same resolver as Flow/Quality). */
export async function getBudgetData(params: {
  period?: string; from?: string; to?: string; view: "week" | "month"; forecast: boolean
}): Promise<BudgetData> {
  const ds = getDataSource()
  const [sprints, teams, dataSince, rates] = await Promise.all([
    ds.getSprints(), ds.getTeams(), ds.getDataSince(), ds.getPlannedRates(),
  ])
  const now = new Date()
  const period = resolvePeriod(params, new Map(sprints.map((s) => [s.id, s])), now)
  const { from, to } = period

  const [chartBilled, cardBilled] = await Promise.all([
    params.view === "month" ? monthlyBilled({ from, to }) : ds.getBilledDays("week", { from, to }),
    monthlyBilled({ from, to }),
  ])

  const pastWindow = budgetComparisonWindow(period, dataSince)
  const past = pastWindow
    ? budgetMetrics(await monthlyBilled(pastWindow), rates, teams, pastWindow.from, pastWindow.to)
    : null

  return {
    period,
    cards: budgetMetrics(cardBilled, rates, teams, from, to),
    past,
    chart: budgetEvolution({
      billed: chartBilled, rates, teams, view: params.view, from, to,
      forecastTo: params.forecast ? forecastEnd(period, now) : undefined,
    }),
  }
}
