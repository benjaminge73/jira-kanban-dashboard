"use client"

import {
    LineChart, Line, CartesianGrid, XAxis, YAxis,
    Tooltip, ResponsiveContainer
} from "recharts"
import type { BudgetChartPoint } from "@/types/financial"
import { useState, useRef, useEffect } from "react"
import { format, parseISO } from "date-fns"
import { fr } from "date-fns/locale"
import { useLanguage } from "@/lib/i18n/context"
import { teamSlug } from "@/lib/teams"

// Team colour as a CSS variable (overridable in globals.css, light + dark) with
// the hex from getUiMeta() as fallback — same as TrendChart.
function teamCssColor(team: string, teamColors: Record<string, string>): string {
    return `var(--team-${teamSlug(team)}, ${teamColors[team] || "#999"})`
}

interface TeamSeries {
    key: string
    label: string
    color: string
}

type TickProps = { x?: number | string; y?: number | string; payload?: { value: string } }

// The total is an aggregate, not a sixth squad: neutral ink, like the Médiane line.
const totalColor = "var(--team-average, #e2ecf7)"

// Extract "S09" from various label formats (S09 2026 / W09 2026 / Semaine 9)
function extractWeekShortLabel(raw: string): string {
    let m = raw.match(/^(S\d+)/)
    if (m) return m[1]
    m = raw.match(/^W(\d+)/)
    if (m) return `S${m[1].padStart(2, '0')}`
    m = raw.match(/Semaine\s+(\d+)/i)
    if (m) return `S${m[1].padStart(2, '0')}`
    return raw
}

// Custom XAxis tick — "S09" at 12px + "24/02-02/03" at 10px (hidden if tight)
function WeekTick({ x, y, payload, chartData, showDates }: {
    x?: number | string; y?: number | string; payload?: { value: string }; chartData: BudgetChartPoint[]; showDates: boolean
}) {
    const raw = payload?.value ?? ""
    const point = chartData.find(p => p.period === raw)
    const shortLabel = extractWeekShortLabel(raw)

    let dateStr = ""
    if (showDates && point?.period_start && point?.period_end) {
        try {
            const start = parseISO(point.period_start as string)
            const end = parseISO(point.period_end as string)
            dateStr = `${format(start, 'dd/MM')}-${format(end, 'dd/MM')}`
        } catch { /* unparsable date: label without the range */ }
    }

    return (
        <g transform={`translate(${x ?? 0},${y ?? 0})`}>
            <text
                x={0} y={0} dy={14}
                textAnchor="middle"
                fill="var(--muted-foreground)"
                fontSize={12}
                fontWeight={700}
            >
                {shortLabel}
            </text>
            {dateStr && (
                <text
                    x={0} y={0} dy={27}
                    textAnchor="middle"
                    fill="var(--muted-foreground)"
                    fontSize={10}
                    opacity={0.9}
                >
                    {dateStr}
                </text>
            )}
        </g>
    )
}

// Month buckets carry an English label ("Jul 2026") because it is also the join key
// with the billed entries: translate it for display only, from the bucket's own date.
function monthLabel(raw: string, chartData: BudgetChartPoint[], locale: string): string {
    const start = chartData.find(p => p.period === raw)?.period_start
    if (!start) return raw
    try {
        return format(parseISO(start as string), "MMM yyyy", { locale: locale === "fr" ? fr : undefined })
    } catch { return raw }
}

function MonthTick({ x, y, payload, chartData, locale }: {
    x?: number | string; y?: number | string; payload?: { value: string }; chartData: BudgetChartPoint[]; locale: string
}) {
    return (
        <g transform={`translate(${x ?? 0},${y ?? 0})`}>
            <text
                x={0} y={0} dy={15}
                textAnchor="middle"
                fill="var(--muted-foreground)"
                fontSize={12}
                fontWeight={600}
            >
                {monthLabel(payload?.value ?? "", chartData, locale)}
            </text>
        </g>
    )
}

function CustomTooltip({ active, payload, label, billedLabel, plannedLabel, totalLabel, unit, teamSeries, formatLabel }: {
    active?: boolean
    payload?: { dataKey: string; value: number }[]
    label?: string
    billedLabel: string
    plannedLabel: string
    totalLabel: string
    unit: string
    teamSeries: TeamSeries[]
    formatLabel: (raw: string) => string
}) {
    if (!active || !payload || payload.length === 0) return null

    const grouped: Record<string, { billed?: number; planned?: number }> = {}
    for (const entry of payload) {
        // Keys are `<team>_billed` / `<team>_planned`: split on the LAST underscore,
        // a team name may contain one.
        const cut = entry.dataKey.lastIndexOf("_")
        const team = entry.dataKey.slice(0, cut)
        const type = entry.dataKey.slice(cut + 1)
        if (!grouped[team]) grouped[team] = {}
        if (type === "billed") grouped[team].billed = entry.value
        if (type === "planned") grouped[team].planned = entry.value
    }

    const teamOrder = [...teamSeries.map(b => b.key), "Total"]
    const colorMap: Record<string, string> = Object.fromEntries(
        teamSeries.map(b => [b.key, b.color])
    )
    colorMap.Total = totalColor

    return (
        <div className="bg-card/95 backdrop-blur-md border border-border p-3 rounded-lg shadow-2xl min-w-[200px] text-xs">
            <p className="text-xs font-bold text-foreground mb-2 border-b border-border/50 pb-1.5">{formatLabel(label ?? "")}</p>
            <div className="space-y-1.5">
                {teamOrder.filter(b => grouped[b]).map((team) => {
                    const g = grouped[team]
                    const dotColor = colorMap[team] || "#999"
                    return (
                        <div key={team}>
                            <div className="flex items-center gap-1.5 mb-0.5">
                                <div className="w-2.5 h-2.5 rounded-full border border-white/20" style={{ backgroundColor: dotColor }} />
                                <span className="text-xs font-bold tracking-wider uppercase text-foreground">{team === "Total" ? totalLabel : team}</span>
                            </div>
                            <div className="grid grid-cols-2 gap-x-3 gap-y-0 pl-4">
                                {g.billed !== undefined && (
                                    <>
                                        <span className="text-xs text-muted-foreground font-semibold">{billedLabel}</span>
                                        <div className="flex items-baseline gap-1 justify-end">
                                            <span className="text-sm font-bold font-mono text-foreground">{g.billed}</span>
                                            <span className="text-[10px] uppercase font-bold text-muted-foreground/60">{unit}</span>
                                        </div>
                                    </>
                                )}
                                {g.planned !== undefined && (
                                    <>
                                        <span className="text-xs text-muted-foreground font-semibold">{plannedLabel}</span>
                                        <div className="flex items-baseline gap-1 justify-end">
                                            <span className="text-sm font-bold font-mono text-foreground">{g.planned}</span>
                                            <span className="text-[10px] uppercase font-bold text-muted-foreground/60">{unit}</span>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

function CustomLegend({ hiddenSeries, toggleSeries, billedLabel, plannedLabel, totalLabel, teamSeries }: {
    hiddenSeries: Record<string, boolean>
    toggleSeries: (team: string) => void
    billedLabel: string
    plannedLabel: string
    totalLabel: string
    teamSeries: TeamSeries[]
}) {
    const items = [
        ...teamSeries.map(b => ({ name: b.label, color: b.color, key: b.key })),
        { name: totalLabel, color: totalColor, key: "Total" },
    ]

    return (
        <div className="flex flex-wrap justify-center gap-8 pt-8 mt-6 border-t border-border/30">
            {items.map((item) => {
                const isHidden = hiddenSeries[item.key]
                return (
                    <div
                        key={item.name}
                        className={`flex items-center gap-5 cursor-pointer transition-all duration-300 hover:scale-105 ${isHidden ? "opacity-30 grayscale" : "opacity-100"}`}
                        onClick={() => toggleSeries(item.key)}
                    >
                        <div className="flex items-center gap-2">
                            <div
                                className="w-3.5 h-3.5 rounded-full shadow-inner border border-white/20 flex items-center justify-center"
                                style={{ backgroundColor: isHidden ? "transparent" : item.color }}
                            >
                                {!isHidden && <div className="w-1.5 h-1.5 rounded-full bg-white/30" />}
                            </div>
                            <span
                                className="text-[10px] font-bold tracking-wider uppercase opacity-70"
                                style={{ color: isHidden ? "var(--muted-foreground)" : "var(--foreground)" }}
                            >
                                {item.name} - {billedLabel}
                            </span>
                        </div>
                        {(
                            <div className="flex items-center gap-2">
                                <div
                                    className="w-3.5 h-3.5 rounded border border-white/20"
                                    style={{
                                        backgroundImage: `repeating-linear-gradient(45deg, transparent, transparent 2px, ${isHidden ? "transparent" : item.color} 2px, ${isHidden ? "transparent" : item.color} 4px)`,
                                        backgroundSize: "6px 6px",
                                    }}
                                />
                                <span
                                    className="text-[10px] font-bold tracking-wider uppercase opacity-70"
                                    style={{ color: isHidden ? "var(--muted-foreground)" : "var(--foreground)" }}
                                >
                                    {item.name} - {plannedLabel}
                                </span>
                            </div>
                        )}
                    </div>
                )
            })}
        </div>
    )
}

export function BudgetChart({ data, view, teams, teamColors }: {
    data: BudgetChartPoint[]
    view?: "week" | "month"
    teams: string[]
    teamColors: Record<string, string>
}) {
    const { t, locale } = useLanguage()
    const billedLabel = t("budget.billed")
    const plannedLabel = t("budget.planned")
    const yAxisLabel = t("budget.yAxisLabel")

    const teamSeries: TeamSeries[] = teams.map(b => ({
        key: b,
        label: b,
        color: teamCssColor(b, teamColors),
    }))

    const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({})

    const toggleSeries = (key: string) => {
        setHiddenSeries(prev => ({ ...prev, [key]: !prev[key] }))
    }

    // Detect available width to decide whether to show date range in ticks
    const containerRef = useRef<HTMLDivElement>(null)
    const [chartWidth, setChartWidth] = useState(900)

    useEffect(() => {
        if (!containerRef.current) return
        const ro = new ResizeObserver(entries => {
            for (const entry of entries) setChartWidth(entry.contentRect.width)
        })
        ro.observe(containerRef.current)
        return () => ro.disconnect()
    }, [])

    const narrow = chartWidth < 500
    const isWeekView = view === "week"
    // ~55px per tick needed to show dates comfortably
    const showDates = isWeekView && data.length > 0 && (chartWidth / data.length) >= 55

    return (
        <div className="flex flex-col w-full md:h-full" ref={containerRef}>
            {/* Phone: the 12-entry legend wraps to ~600px and used to squeeze the chart to 0px. */}
            <div className="h-[320px] shrink-0 md:h-auto md:flex-1 md:min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                        data={data}
                        margin={{ top: 20, right: 30, left: 0, bottom: isWeekView ? 15 : 5 }}
                    >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.2} />
                        <XAxis
                            dataKey="period"
                            tickLine={false}
                            axisLine={false}
                            height={isWeekView ? (showDates ? 55 : 38) : 38}
                            // A long window (a year of weeks) would stack the labels: let Recharts thin them out.
                            interval={data.length > 20 || chartWidth / data.length < 40 ? "preserveStartEnd" : 0}
                            tick={isWeekView
                                ? (props: TickProps) => <WeekTick {...props} chartData={data} showDates={showDates} />
                                : (props: TickProps) => <MonthTick {...props} chartData={data} locale={locale} />
                            }
                        />
                        <YAxis
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }}
                            dx={-10}
                            width={narrow ? 44 : 72}
                            label={narrow ? undefined : {
                                value: yAxisLabel,
                                angle: -90,
                                position: "insideLeft",
                                style: { fill: "var(--muted-foreground)", fontSize: 11, fontWeight: 500 },
                                offset: 15
                            }}
                        />
                        <Tooltip content={<CustomTooltip billedLabel={billedLabel} plannedLabel={plannedLabel} totalLabel={t("budget.total")} unit={t("budget.unit")} teamSeries={teamSeries} formatLabel={(raw) => view === "month" ? monthLabel(raw, data, locale) : raw} />} wrapperStyle={{ zIndex: 10 }} />

                        {teamSeries.map((team) => (
                            <Line
                                key={`${team.key}_billed`}
                                type="monotone"
                                hide={hiddenSeries[team.key]}
                                dataKey={`${team.key}_billed`}
                                stroke={team.color}
                                strokeWidth={3}
                                dot={{ fill: team.color, r: 5, strokeWidth: 0 }}
                                activeDot={{ r: 7, strokeWidth: 2, stroke: "var(--background)" }}
                                animationDuration={1000}
                                name={`${team.label} - ${billedLabel}`}
                            />
                        ))}

                        <Line
                            type="monotone"
                            hide={hiddenSeries.Total}
                            dataKey="Total_billed"
                            stroke={totalColor}
                            strokeWidth={4}
                            dot={{ fill: totalColor, r: 6, strokeWidth: 0 }}
                            activeDot={{ r: 8, strokeWidth: 2, stroke: "var(--background)" }}
                            animationDuration={1000}
                            name={`${t("budget.total")} - ${billedLabel}`}
                        />

                        {teamSeries.map((team) => (
                            <Line
                                key={`${team.key}_planned`}
                                type="monotone"
                                hide={hiddenSeries[team.key]}
                                dataKey={`${team.key}_planned`}
                                stroke={team.color}
                                strokeWidth={2}
                                strokeDasharray="8 4"
                                dot={{ fill: team.color, r: 4, strokeWidth: 0, opacity: 0.6 }}
                                opacity={0.6}
                                animationDuration={1000}
                                name={`${team.label} - ${plannedLabel}`}
                            />
                        ))}

                        <Line
                            type="monotone"
                            hide={hiddenSeries.Total}
                            dataKey="Total_planned"
                            stroke={totalColor}
                            strokeWidth={3}
                            strokeDasharray="8 4"
                            dot={{ fill: totalColor, r: 5, strokeWidth: 0, opacity: 0.7 }}
                            opacity={0.7}
                            animationDuration={1000}
                            name={`${t("budget.total")} - ${plannedLabel}`}
                        />
                    </LineChart>
                </ResponsiveContainer>
            </div>
            <CustomLegend hiddenSeries={hiddenSeries} toggleSeries={toggleSeries} billedLabel={billedLabel} plannedLabel={plannedLabel} totalLabel={t("budget.total")} teamSeries={teamSeries} />
        </div>
    )
}
