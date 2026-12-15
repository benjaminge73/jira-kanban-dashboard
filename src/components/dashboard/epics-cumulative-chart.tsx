"use client"

import { useState } from "react"
import { AreaChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts"
import { teamSlug, teamCode } from "@/lib/teams"
import { useLanguage } from "@/lib/i18n/context"
import { useNarrow } from "@/lib/use-narrow"

type Bucket = { sprint: string; [team: string]: number | string }

function teamCssColor(team: string, teamColors: Record<string, string>): string {
    return `var(--team-${teamSlug(team)}, ${teamColors[team] || "#999"})`
}

type Series = { key: string; color: string }

function EpicsTooltip({ active, label, data, series, hidden }: {
    active?: boolean; label?: string; data: Bucket[]; series: Series[]; hidden: Record<string, boolean>
}) {
    const { t } = useLanguage()
    if (!active) return null
    const pt = data.find((d) => d.sprint === label)
    if (!pt) return null
    return (
        <div className="bg-card/95 backdrop-blur-md border p-3 md:p-4 rounded-xl shadow-2xl min-w-[150px] md:min-w-[190px]" style={{ borderColor: "rgba(0,212,255,0.18)" }}>
            <p className="text-sm font-bold mb-2 pb-2 border-b border-border/50">{label}</p>
            <div className="space-y-1.5">
                {series.filter((s) => !hidden[s.key]).map((s) => (
                    <div key={s.key} className="flex items-center justify-between gap-3 md:gap-6">
                        <div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: s.color }} /><span className="text-xs font-semibold text-muted-foreground">{teamCode(s.key)}</span></div>
                        <span className="text-sm font-bold font-mono">{pt[s.key] as number}</span>
                    </div>
                ))}
                <div className="flex items-center justify-between gap-3 md:gap-6 border-t border-white/10 pt-1.5 mt-1">
                    <span className="text-xs font-bold">{t("common.total")}</span>
                    <span className="text-sm font-bold font-mono text-neon-cyan">{series.filter((s) => !hidden[s.key]).reduce((sum, s) => sum + (Number(pt[s.key]) || 0), 0)}</span>
                </div>
            </div>
        </div>
    )
}

export function EpicsCumulativeChart({ data, teams, teamColors }: {
    data: Bucket[]
    teams: string[]
    teamColors: Record<string, string>
}) {
    const [hidden, setHidden] = useState<Record<string, boolean>>({})
    const narrow = useNarrow()
    if (!data || data.length === 0) {
        return <div className="h-full w-full flex items-center justify-center border-2 border-dashed rounded-lg opacity-50">—</div>
    }
    const series: Series[] = teams.map((t) => ({ key: t, color: teamCssColor(t, teamColors) }))
    // Show up to ~16 axis labels before thinning (there is horizontal room):
    // a full year is ~18 fortnights, so nearly every fortnight gets a label.
    const tickInterval = Math.max(0, Math.ceil(data.length / 16) - 1)
    // Each team's stacked boundary line is drawn separately from its Area fill. Where a team's
    // value is 0, its boundary sits exactly on the team's below it — painting strokes in the
    // same order as the stack would let that flat, zero-height line hide the real one under it
    // (last drawn wins). Reversing the stroke order fixes that: at any tie the lower team in the
    // stack always paints last, so its color is the one that shows.
    // The cumulative values feeding those lines are added as extra keys on the SAME data array
    // the chart already uses (not a second array passed via Line's own `data` prop) — recharts
    // treats a second data source as extra x-axis categories, which doubled and garbled the axis.
    const cumKey = (t: string) => `__cum_${t}`
    const chartData = data.map((d) => {
        const row: Bucket = { ...d }
        let running = 0
        for (const t of teams) {
            running += Number(d[t]) || 0
            row[cumKey(t)] = running
        }
        return row
    })
    const reversedSeries = [...series].reverse()

    return (
        <div className="flex flex-col w-full md:h-full">
            <div className="h-[280px] shrink-0 md:h-auto md:flex-1 md:min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                        <defs>
                            {series.map((s) => (
                                <linearGradient key={s.key} id={`epgrad-${teamSlug(s.key)}`} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="0%" stopColor={s.color} stopOpacity={0.5} />
                                    <stop offset="100%" stopColor={s.color} stopOpacity={0.05} />
                                </linearGradient>
                            ))}
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.2} />
                        <XAxis dataKey="sprint" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} dy={12} interval={tickInterval} />
                        <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} dx={-6} allowDecimals={false} />
                        <Tooltip position={narrow ? { x: 0 } : undefined} cursor={{ stroke: "var(--neon-cyan)", strokeWidth: 1.5, strokeDasharray: "5 4", strokeOpacity: 0.6 }} content={<EpicsTooltip data={data} series={series} hidden={hidden} />} />
                        {series.map((s) => (
                            <Area key={s.key} type="monotone" dataKey={s.key} stackId="epics" stroke="none"
                                fill={`url(#epgrad-${teamSlug(s.key)})`} hide={hidden[s.key]} animationDuration={900} />
                        ))}
                        {reversedSeries.map((s) => (
                            <Line key={s.key} type="monotone" dataKey={cumKey(s.key)} stroke={s.color} strokeWidth={2}
                                dot={false} activeDot={false} isAnimationActive={false} hide={hidden[s.key]} />
                        ))}
                    </AreaChart>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-6 pt-4 mt-2 border-t border-border/30">
                {series.map((s) => (
                    <div key={s.key} onClick={() => setHidden((p) => ({ ...p, [s.key]: !p[s.key] }))}
                        className={`flex items-center gap-2 cursor-pointer select-none transition-all ${hidden[s.key] ? "opacity-25 grayscale" : ""}`}>
                        <span className="w-3.5 h-3.5 rounded" style={{ background: hidden[s.key] ? "transparent" : s.color, border: `1px solid ${s.color}` }} />
                        <span className="text-[10px] font-bold tracking-wider uppercase opacity-80">{teamCode(s.key)}</span>
                    </div>
                ))}
            </div>
        </div>
    )
}
