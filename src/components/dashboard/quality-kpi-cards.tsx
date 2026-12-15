"use client"

import { TrendMetricCard } from "./trend-metric-card"
import { useLanguage } from "@/lib/i18n/context"
import type { QualityData } from "@/lib/actions/kpis"

/** null (no previous period) must stay null — String(null) would read as a value. */
const past = (v: number | null) => (v === null ? null : String(v))

export function QualityKpiCards({ cards }: { cards: QualityData["cards"] }) {
    const { t } = useLanguage()
    const d = t("unit.days")
    return (
        <div className="grid gap-6 grid-cols-2 xl:grid-cols-4">
            <TrendMetricCard titleKey="quality.ftrVolume" value={`${cards.ftrVolume}%`} currentPct={cards.ftrVolume} pastPct={cards.ftrVolumePast} higherIsBetter tooltip={t("quality.ftrTooltip")} />
            <TrendMetricCard titleKey="quality.ftrPoints" value={`${cards.ftrPoints}%`} currentPct={cards.ftrPoints} pastPct={cards.ftrPointsPast} higherIsBetter tooltip={t("quality.ftrPointsTooltip")} />
            <TrendMetricCard titleKey="quality.bugsCreated" value={String(cards.bugsCreated)} pastValue={past(cards.bugsCreatedPast)} higherIsBetter={false} tooltip={t("quality.bugsCreatedTooltip")} />
            <TrendMetricCard titleKey="quality.bugResolve" value={`${cards.bugResolution} ${d}`} pastValue={past(cards.bugResolutionPast)} higherIsBetter={false} deltaUnit={d} tooltip={t("quality.bugResolveTooltip")} />
        </div>
    )
}
