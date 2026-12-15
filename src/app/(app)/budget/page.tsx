import { Suspense } from "react"
import { redirect } from "next/navigation"
import { BudgetChart } from "@/components/dashboard/budget-chart"
import { BudgetForecastToggle } from "@/components/dashboard/budget-forecast-toggle"
import { BudgetGroupingSelector } from "@/components/dashboard/budget-grouping-selector"
import { BudgetKpiCards } from "@/components/dashboard/budget-kpi-cards"
import { getBudgetData } from "@/lib/actions/budget"
import { getUiMeta } from "@/lib/actions/meta"
import { getMode } from "@/lib/data-source"
import { PageHeader, TranslatedText } from "@/components/layout/page-header"

export const dynamic = "force-dynamic"

export default async function BudgetPage({
    searchParams,
}: {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>
}) {
    // Jira carries no financial data and the app has no store: in live mode there
    // is nothing to show, so the tab is hidden and a direct link lands on Flow.
    if (getMode() === "live") redirect("/dashboard")

    const params = await searchParams
    const period = typeof params.period === "string" ? params.period : undefined
    const from = typeof params.from === "string" ? params.from : undefined
    const to = typeof params.to === "string" ? params.to : undefined
    const view = params.view === "month" ? "month" : "week"
    const forecast = params.forecast === "true"

    const [meta, budget] = await Promise.all([
        getUiMeta(),
        getBudgetData({ period, from, to, view, forecast }),
    ])

    return (
        <div className="p-8 space-y-8">
            <PageHeader titleKey="budget.title" subtitleKey="budget.subtitle" />

            <BudgetKpiCards cards={budget.cards} past={budget.past} />

            <div className="rounded-xl border bg-card text-card-foreground shadow-sm flex flex-col">
                <div className="p-6 border-b border-border/50 bg-muted/20">
                    <div className="flex w-full justify-between items-start gap-4">
                        <div>
                            <h3 className="text-lg font-bold tracking-tight"><TranslatedText k="budget.chartTitle" /></h3>
                            <p className="text-sm text-muted-foreground mt-1"><TranslatedText k="budget.chartDesc" /></p>
                        </div>
                        <span className="text-xs font-medium text-muted-foreground bg-muted/40 px-2.5 py-1 rounded-full border border-border/50 whitespace-nowrap">
                            <TranslatedText k="budget.demoData" />
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 mt-4">
                        <Suspense fallback={<div className="h-8 w-32 animate-pulse bg-muted rounded-lg" />}>
                            <BudgetGroupingSelector currentGrouping={view} />
                        </Suspense>
                        <Suspense fallback={<div className="h-6 w-40 animate-pulse bg-muted rounded-full" />}>
                            <BudgetForecastToggle currentForecast={forecast} />
                        </Suspense>
                    </div>

                    <details className="mt-4 bg-background/50 rounded-lg border border-border/50 group">
                        <summary className="cursor-pointer p-3 text-sm font-medium text-foreground flex items-center justify-between">
                            <span>💡 <TranslatedText k="budget.howToRead" /></span>
                            <span className="transition group-open:rotate-180">↓</span>
                        </summary>
                        <div className="px-3 pb-3 space-y-1.5 text-sm text-muted-foreground">
                            <p className="pl-2 border-l-2 border-primary/50"><TranslatedText k="budget.howToReadBody" /></p>
                            <p className="pl-2 border-l-2 border-primary/50"><TranslatedText k="budget.solidLines" /></p>
                            <p className="pl-2 border-l-2 border-primary/50"><TranslatedText k="budget.dashedLines" /></p>
                            <p className="pl-2 border-l-2 border-primary/50"><TranslatedText k="budget.totalLine" /></p>
                            <p className="pl-2 border-l-2 border-primary/50"><TranslatedText k="budget.forecastHow" /></p>
                        </div>
                    </details>
                </div>

                <div className="w-full p-6">
                    {budget.chart.length > 0 ? (
                        <div className="md:h-[450px]">
                            <BudgetChart data={budget.chart} view={view} teams={meta.teams} teamColors={meta.teamColors} />
                        </div>
                    ) : (
                        <div className="h-[300px] w-full flex items-center justify-center border-2 border-dashed rounded-lg opacity-50">
                            <div className="text-center space-y-2">
                                <p className="text-lg font-medium"><TranslatedText k="budget.noData" /></p>
                                <p className="text-sm text-muted-foreground"><TranslatedText k="budget.noDataDesc" /></p>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>
    )
}
