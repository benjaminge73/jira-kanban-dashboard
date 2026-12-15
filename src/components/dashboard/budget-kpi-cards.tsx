"use client"

import { TrendMetricCard } from "./trend-metric-card"
import { useLanguage } from "@/lib/i18n/context"
import type { BudgetData } from "@/lib/actions/budget"

/** `past` null = no comparable previous period: no frame, never a fake 0. */
export function BudgetKpiCards({ cards, past }: { cards: BudgetData["cards"]; past: BudgetData["past"] }) {
    const { t } = useLanguage()
    const u = t("budget.unit")
    const sign = (n: number) => (n > 0 ? "+" : "")
    return (
        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            <TrendMetricCard titleKey="budget.totalBilled" value={`${cards.totalBilled} ${u}`}
                pastValue={past ? String(past.totalBilled) : null} higherIsBetter={false} deltaUnit={u} tooltip={t("budget.totalBilledTooltip")} />
            <TrendMetricCard titleKey="budget.totalPlanned" value={`${cards.totalPlanned} ${u}`}
                pastValue={past ? String(past.totalPlanned) : null} higherIsBetter={false} deltaUnit={u} tooltip={t("budget.totalPlannedTooltip")} />
            <TrendMetricCard titleKey="budget.gap" value={`${sign(cards.gapPct)}${cards.gapPct}%`}
                pastValue={past ? String(past.gapPct) : null} higherIsBetter={false} deltaUnit={t("unit.pts")} tooltip={t("budget.gapTooltip")} />
            <TrendMetricCard titleKey="budget.burnRate" value={`${cards.burnRate}%`}
                pastValue={past ? String(past.burnRate) : null} higherIsBetter={false} deltaUnit={t("unit.pts")} tooltip={t("budget.burnRateTooltip")} />
        </div>
    )
}
