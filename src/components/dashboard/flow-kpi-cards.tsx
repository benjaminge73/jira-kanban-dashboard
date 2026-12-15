"use client"

import { TrendMetricCard } from "./trend-metric-card"
import { useLanguage } from "@/lib/i18n/context"
import type { FlowData } from "@/lib/actions/kpis"

/** null (no previous period) must stay null — String(null) would read as a value. */
const past = (v: number | null) => (v === null ? null : String(v))

export function FlowKpiCards({ cards }: { cards: FlowData["cards"] }) {
    const { t } = useLanguage()
    const d = t("unit.days")
    const sp = t("unit.sp")
    return (
        <div className="grid gap-5 grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
            <TrendMetricCard titleKey="flow.leadTime" value={`${cards.leadTime} ${d}`} pastValue={past(cards.leadTimePast)} higherIsBetter={false} deltaUnit={d} tooltip={t("flow.leadTimeTooltip")} />
            <TrendMetricCard titleKey="flow.cycleTime" value={`${cards.cycleTime} ${d}`} pastValue={past(cards.cycleTimePast)} higherIsBetter={false} deltaUnit={d} tooltip={t("flow.cycleTimeTooltip")} />
            <TrendMetricCard titleKey="flow.velocity" value={`${cards.velocity} ${sp}`} pastValue={past(cards.velocityPast)} higherIsBetter={true} deltaUnit={sp} tooltip={t("flow.velocityTooltip")} />
            <TrendMetricCard titleKey="flow.spillover" value={`${cards.spillover} ${sp}`} pastValue={past(cards.spilloverPast)} higherIsBetter={false} deltaUnit={sp} tooltip={t("flow.spilloverTooltip")} />
            <TrendMetricCard titleKey="flow.epicsDone" value={String(cards.epicsDone)} pastValue={past(cards.epicsDonePast)} higherIsBetter={true} tooltip={t("flow.epicsDoneTooltip")} />
        </div>
    )
}
