import { TimeStatusChart } from "@/components/dashboard/time-status-chart"
import { TrendChart } from "@/components/dashboard/trend-chart"
import { EpicsCumulativeChart } from "@/components/dashboard/epics-cumulative-chart"
import { FlowKpiCards } from "@/components/dashboard/flow-kpi-cards"
import { ChartCard } from "@/components/dashboard/chart-card"
import { getFlowData } from "@/lib/actions/kpis"
import { getUiMeta } from "@/lib/actions/meta"
import { PageHeader } from "@/components/layout/page-header"
import { AxisToggle } from "@/components/layout/axis-toggle"

export const dynamic = "force-dynamic"

export default async function FlowPage({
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
    const sprintAxis = axis === "sprint"
    const trendAxisKey = sprintAxis ? "flow.trendBucketsSprint" : "flow.trendBucketsDate"
    const fortnightAxisKey = sprintAxis ? "common.bucketsSprint" : "common.bucketsDate"
    const [meta, flow] = await Promise.all([getUiMeta(), getFlowData({ period, from, to, axis })])

    return (
        <div className="p-8 space-y-8">
            <div className="flex items-start justify-between gap-4">
                <PageHeader titleKey="flow.title" subtitleKey="flow.subtitle" />
                <AxisToggle />
            </div>

            <FlowKpiCards cards={flow.cards} />

            <div className="grid gap-8">
                <ChartCard titleKey="flow.timePerStatus" subtitleKey="flow.timePerStatusSub"
                    howtoKeys={["flow.timeHow1", "flow.timeHow2"]} height={450}>
                    <TimeStatusChart data={flow.timeStatus} teams={meta.teams} teamColors={meta.teamColors} />
                </ChartCard>

                <ChartCard titleKey="flow.leadSeries" subtitleKey="flow.leadSeriesSub"
                    howtoKeys={["flow.leadSeriesHow1", "flow.leadSeriesHow2", trendAxisKey]} height={380}>
                    <TrendChart data={flow.leadSeries} teams={meta.teams} teamColors={meta.teamColors} />
                </ChartCard>

                <ChartCard titleKey="flow.cycleSeries" subtitleKey="flow.cycleSeriesSub"
                    howtoKeys={["flow.cycleSeriesHow1", "flow.cycleSeriesHow2", trendAxisKey]} height={380}>
                    <TrendChart data={flow.cycleSeries} teams={meta.teams} teamColors={meta.teamColors} />
                </ChartCard>

                {flow.epicLeadSeries && (
                    <ChartCard titleKey="flow.epicLeadSeries" subtitleKey="flow.epicLeadSeriesSub"
                        howtoKeys={["flow.epicLeadSeriesHow1", "flow.epicLeadSeriesHow2", trendAxisKey]} height={380}>
                        <TrendChart data={flow.epicLeadSeries} teams={meta.teams} teamColors={meta.teamColors} />
                    </ChartCard>
                )}

                <ChartCard titleKey="flow.epicsChart" subtitleKey="flow.epicsChartSub"
                    howtoKeys={["flow.epicsHow1", "flow.epicsHow2", fortnightAxisKey]} height={420}>
                    <EpicsCumulativeChart data={flow.epicsCumulative} teams={meta.teams} teamColors={meta.teamColors} />
                </ChartCard>
            </div>
        </div>
    )
}
