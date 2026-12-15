"use client"

import { useState } from "react"
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts"

export type TimeStatusData = {
    status: string
    [seriesKey: string]: string | number | null
}

import { teamSlug } from "@/lib/teams"
import { useLanguage } from "@/lib/i18n/context"
import { useNarrow } from "@/lib/use-narrow"

// The aggregate series is a MEDIAN (owner decision 22/07), rendered as the dashed
// neutral line. Its key must match MEDIAN_ROW in kpi.ts and AVERAGE_KEY in teams.ts.
const AVERAGE_KEY = "Médiane"
// Fallback must match AVERAGE_COLOR in teams.ts — it used to diverge (#f97316).
const averageColor = "var(--team-average, #e2ecf7)"

// CSS variable (overridable in globals.css) with a hex fallback from the data source
function teamCssColor(team: string, teamColors: Record<string, string>): string {
    return `var(--team-${teamSlug(team)}, ${teamColors[team] || "#999"})`
}

/** Compute cumulative running totals per series, keeping per-status original values alongside (_key) */
function toCumulative(data: TimeStatusData[], seriesKeys: string[]): TimeStatusData[] {
    const sums: Record<string, number> = {}
    // The last row is the cycle time (first in-progress → Done), not time spent in a
    // column: it is a total already, so it REPLACES the running sum instead of being
    // added to it. The gap it leaves above the last column is the off-flow time.
    const cycleStatus = data.length ? data[data.length - 1].status : ""
    return data.map(pt => {
        const out: TimeStatusData = { status: pt.status }
        const isDone = pt.status === cycleStatus
        for (const key of seriesKeys) {
            const value = pt[key]
            if (typeof value === "number") {
                if (!isDone) sums[key] = (sums[key] || 0) + value
                out[key] = Number((isDone ? value : sums[key]).toFixed(1))
            } else {
                out[key] = null
            }
            out[`_${key}`] = typeof value === "number" ? value : null
        }
        return out
    })
}

type SeriesKey = { key: string; color: string }

function TimeStatusTooltip({ active, label, cumulativeData, seriesKeys, hiddenSeries }: {
    active?: boolean; label?: string; cumulativeData: TimeStatusData[]; seriesKeys: SeriesKey[]; hiddenSeries: Record<string, boolean>
}) {
    const { t } = useLanguage()
    if (!active) return null
    const originalPoint = cumulativeData.find(d => d.status === label)
    if (!originalPoint) return null
    const visible = seriesKeys
        .map(({ key, color }) => ({ key, color, perStatus: originalPoint[`_${key}`] as number | null, cumulated: originalPoint[key] as number | null }))
        .filter(e => !hiddenSeries[e.key] && e.perStatus !== null)
        .sort((a, b) => {
            if (a.key === AVERAGE_KEY) return 1
            if (b.key === AVERAGE_KEY) return -1
            return (b.perStatus ?? 0) - (a.perStatus ?? 0)
        })
    if (visible.length === 0) return null
    const isLast = cumulativeData[cumulativeData.length - 1]?.status === label
    return (
        <div className="bg-card/95 backdrop-blur-md border border-border p-3 md:p-4 rounded-xl shadow-2xl min-w-[150px] md:min-w-[200px]" style={{ borderColor: "rgba(0,212,255,0.15)" }}>
            <p className="text-sm font-bold text-foreground mb-2 border-b border-border/50 pb-2">{label}</p>
            <div className="space-y-1.5">
                {visible.map(e => (
                    <div key={e.key} className="flex items-center justify-between gap-3 md:gap-6">
                        <div className="flex items-center gap-2.5">
                            <div className="w-3 h-3 rounded-full border border-white/20 shadow-sm" style={{ backgroundColor: e.color }} />
                            <span className="text-xs font-semibold text-muted-foreground">{e.key === AVERAGE_KEY ? t("common.median") : e.key}</span>
                        </div>
                        <div className="flex flex-wrap items-baseline justify-end gap-x-0.5">
                            <span className="text-sm font-bold font-mono text-foreground">{Number(e.perStatus).toFixed(1)}</span>
                            <span className="text-[10px] uppercase font-bold text-muted-foreground/60">{t("unit.days")}</span>
                            {/* The plotted line is the running total: show where it stands, except on the last point (already a total). */}
                            {!isLast && e.cumulated !== null && (
                                <span className="w-full text-right md:w-auto md:ml-2 text-[10px] font-mono text-muted-foreground/70">{t("flow.cumulated")} {Number(e.cumulated).toFixed(1)}</span>
                            )}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}

export function TimeStatusChart({ data, teams, teamColors }: {
    data: TimeStatusData[]
    teams: string[]
    teamColors: Record<string, string>
}) {
    const { t } = useLanguage()
    const [hiddenSeries, setHiddenSeries] = useState<Record<string, boolean>>({})
    const narrow = useNarrow()

    const seriesKeys = [
        ...teams.map(team => ({ key: team, color: teamCssColor(team, teamColors) })),
        { key: AVERAGE_KEY, color: averageColor },
    ]

    const cumulativeData = toCumulative(data, seriesKeys.map(s => s.key))

    const toggleSeries = (dataKey: string) => {
        setHiddenSeries(prev => ({ ...prev, [dataKey]: !prev[dataKey] }))
    }

    const renderCustomLegend = () => (
        <div className="flex flex-wrap justify-center gap-8 pt-4 mt-2 border-t border-border/30">
            {seriesKeys.map(({ key, color }) => {
                const isHidden = hiddenSeries[key]
                return (
                    <div
                        key={key}
                        className={`flex items-center gap-2.5 cursor-pointer transition-all duration-300 hover:scale-105 select-none ${isHidden ? "opacity-20 grayscale" : "opacity-100"}`}
                        onClick={() => toggleSeries(key)}
                    >
                        <div
                            className="w-3.5 h-3.5 rounded-full shadow-inner border border-white/20 flex items-center justify-center"
                            style={{ backgroundColor: isHidden ? "transparent" : color, borderColor: color }}
                        >
                            {!isHidden && <div className="w-1.5 h-1.5 rounded-full bg-white/30" />}
                        </div>
                        <span
                            className="text-xs font-bold tracking-wider uppercase opacity-80"
                            style={{ color: isHidden ? "var(--muted-foreground)" : "var(--foreground)" }}
                        >
                            {key === AVERAGE_KEY ? t("common.median") : key}
                        </span>
                    </div>
                )
            })}
        </div>
    )

    return (
        <div className="flex flex-col w-full md:h-full">
            <div className="h-[280px] shrink-0 md:h-auto md:flex-1 md:min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                        data={cumulativeData}
                        margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
                    >
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.2} />
                        <XAxis
                            dataKey="status"
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }}
                            dy={15}
                        />
                        <YAxis
                            tickLine={false}
                            axisLine={false}
                            tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }}
                            dx={-10}
                            unit={` ${t("unit.days")}`}
                        />
                        <Tooltip
                            position={narrow ? { x: 0 } : undefined}
                            cursor={{
                                stroke: "var(--neon-cyan)",
                                strokeWidth: 1.5,
                                strokeDasharray: "5 4",
                                strokeOpacity: 0.6,
                            }}
                            content={<TimeStatusTooltip cumulativeData={cumulativeData} seriesKeys={seriesKeys} hiddenSeries={hiddenSeries} />}
                            wrapperStyle={{ zIndex: 10 }}
                        />
                        {seriesKeys.map(({ key, color }) => (
                            <Line key={key} type="monotone" dataKey={key} name={key}
                                stroke={color}
                                strokeWidth={key === AVERAGE_KEY ? 3 : 2.5}
                                strokeDasharray={key === AVERAGE_KEY ? "10 5" : undefined}
                                dot={{ r: 4, strokeWidth: 2, fill: "var(--card)", stroke: color }}
                                activeDot={{ r: 6, strokeWidth: 0, fill: color }}
                                hide={hiddenSeries[key]} animationDuration={800} connectNulls={false} />
                        ))}
                    </LineChart>
                </ResponsiveContainer>
            </div>
            {renderCustomLegend()}
        </div>
    )
}
