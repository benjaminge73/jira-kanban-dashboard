import { getQualityData } from "@/lib/actions/kpis"
import { getUiMeta } from "@/lib/actions/meta"
import { QualityKpiCards } from "@/components/dashboard/quality-kpi-cards"
import { QualityReasonsChart } from "@/components/dashboard/quality-reasons-chart"
import { QualityTeamBreakdown } from "@/components/dashboard/quality-team-breakdown"
import { QualityRejectionsDetail } from "@/components/dashboard/quality-rejections-detail"
import { BugsOpenClosedChart } from "@/components/dashboard/bugs-open-closed-chart"
import { ChartCard } from "@/components/dashboard/chart-card"
import { PageHeader, SectionHeader, TranslatedText } from "@/components/layout/page-header"
import { AxisToggle } from "@/components/layout/axis-toggle"

export const dynamic = "force-dynamic"

export default async function QualityPage({
    searchParams,
}: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
    const params = await searchParams
    const period = typeof params.period === "string" ? params.period : undefined
    const from = typeof params.from === "string" ? params.from : undefined
    const to = typeof params.to === "string" ? params.to : undefined
    const axis = typeof params.axis === "string" ? params.axis : undefined

    // The "how to read" notes describe the x-axis, which changes with the toggle.
    const fortnightAxisKey = axis === "sprint" ? "common.bucketsSprint" : "common.bucketsDate"
    const [meta, quality] = await Promise.all([getUiMeta(), getQualityData({ period, from, to, axis })])

    return (
        <div className="p-8 space-y-8">
            <div className="flex items-start justify-between gap-4">
                <PageHeader titleKey="quality.title" />
                <AxisToggle />
            </div>

            <div className="pt-4 border-t border-border/50">
                <h2 className="text-2xl font-semibold tracking-tight mb-2 text-foreground/90">
                    <TranslatedText k="quality.ftrTitle" />
                </h2>
                <p className="text-muted-foreground mb-6"><TranslatedText k="quality.ftrSub" /></p>

                <QualityKpiCards cards={quality.cards} />

                <div className="mt-8 grid gap-8 md:grid-cols-2">
                    <div className="rounded-xl border bg-card text-card-foreground shadow-sm overflow-hidden flex flex-col">
                        <div className="p-6 border-b border-border/50 bg-muted/20">
                            <SectionHeader titleKey="quality.byTeam" subtitleKey="quality.byTeamSub" />
                        </div>
                        <div className="p-6">
                            <QualityTeamBreakdown data={quality.teamRejections} />
                        </div>
                    </div>

                    <div className="rounded-xl border bg-card text-card-foreground shadow-sm overflow-hidden flex flex-col">
                        <div className="p-6 border-b border-border/50 bg-muted/20">
                            <SectionHeader titleKey="quality.rejectionOrigins" subtitleKey="quality.rejectionOriginsSub" />
                        </div>
                        <div className="p-6">
                            <QualityReasonsChart data={quality.reasons} />
                        </div>
                    </div>
                </div>

            </div>

            <div className="pt-8 border-t border-border/50">
                <h2 className="text-2xl font-semibold tracking-tight mb-2 text-foreground/90">
                    <TranslatedText k="quality.rejectionOverview" />
                </h2>
                <p className="text-muted-foreground mb-6"><TranslatedText k="quality.rejectionOverviewSub" /></p>
                <QualityRejectionsDetail data={quality.rejectionsDetailByTeam} jiraSiteUrl={meta.jiraSiteUrl} />
            </div>

            {/* Bugs & Defects open/closed — last on the page (owner ask 22/07), same chart shape. */}
            <div className="pt-8 border-t border-border/50 grid gap-8">
                <ChartCard titleKey="quality.bugsOpenClosed" subtitleKey="quality.bugsOpenClosedSub"
                    howtoKeys={["quality.bugsHow1", "quality.bugsHow2", fortnightAxisKey]} height={380}>
                    <BugsOpenClosedChart data={quality.bugs} />
                </ChartCard>
                <ChartCard titleKey="quality.defectsOpenClosed" subtitleKey="quality.defectsOpenClosedSub"
                    howtoKeys={["quality.defectsHow1", "quality.defectsHow2", fortnightAxisKey]} height={380}>
                    <BugsOpenClosedChart data={quality.defects} />
                </ChartCard>
            </div>
        </div>
    )
}
