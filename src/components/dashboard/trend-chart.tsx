"use client"

import { useState } from "react"
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts"
import { teamSlug } from "@/lib/teams"
import { useLanguage } from "@/lib/i18n/context"
import { useNarrow } from "@/lib/use-narrow"

export type TrendData = { bucket: string;[seriesKey: string]: string | number | null }

const MEDIAN_KEY = "Médiane"
const medianColor = "var(--team-average, #e2ecf7)"

function teamCssColor(team: string, teamColors: Record<string, string>): string {
    return `var(--team-${teamSlug(team)}, ${teamColors[team] || "#999"})`
}

function TrendTooltip({ active, label, data, seriesKeys, hidden }: {
    active?: boolean; label?: string; data: TrendData[]
    seriesKeys: { key: string; color: string }[]; hidden: Record<string, boolean>
}) {
    const { t } = useLanguage()
    if (!active) return null
    const pt = data.find((d) => d.bucket === label)
    if (!pt) return null
    const visible = seriesKeys
        .map(({ key, color }) => ({ key, color, v: pt[key] as number | null }))
        .filter((e) => !hidden[e.key] && e.v !== null)
        .sort((a, b) => (a.key === MEDIAN_KEY ? 1 : b.key === MEDIAN_KEY ? -1 : (b.v ?? 0) - (a.v ?? 0)))
    if (!visible.length) return null
    return (
        <div className="bg-card/95 backdrop-blur-md border border-border p-3 md:p-4 rounded-xl shadow-2xl min-w-[150px] md:min-w-[190px]" style={{ borderColor: "rgba(0,212,255,0.15)" }}>
            <p className="text-sm font-bold text-foreground mb-2 border-b border-border/50 pb-2">{label}</p>
            <div className="space-y-1.5">
                {visible.map((e) => (
                    <div key={e.key} className="flex items-center justify-between gap-3 md:gap-6">
                        <div className="flex items-center gap-2.5">
                            <div className="w-3 h-3 rounded-full border border-white/20" style={{ backgroundColor: e.color }} />
                            <span className="text-xs font-semibold text-muted-foreground">{e.key === MEDIAN_KEY ? t("common.median") : e.key}</span>
                        </div>
                        <div className="flex items-baseline gap-0.5">
                            <span className="text-sm font-bold font-mono text-foreground">{Number(e.v).toFixed(1)}</span>
                            <span className="text-[10px] uppercase font-bold text-muted-foreground/60">{t("unit.days")}</span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    )
}

/** Time-series of a median duration (lead / cycle), one line per team + a dashed
 *  "Médiane" aggregate. Non-cumulative twin of TimeStatusChart. */
export function TrendChart({ data, teams, teamColors }: {
    data: TrendData[]; teams: string[]; teamColors: Record<string, string>
}) {
    const { t } = useLanguage()
    const [hidden, setHidden] = useState<Record<string, boolean>>({})
    const narrow = useNarrow()
    if (!data || data.length === 0) {
        return <div className="h-full w-full flex items-center justify-center border-2 border-dashed rounded-lg opacity-50">—</div>
    }

    const seriesKeys = [
        ...teams.map((team) => ({ key: team, color: teamCssColor(team, teamColors) })),
        { key: MEDIAN_KEY, color: medianColor },
    ]
    const toggle = (k: string) => setHidden((p) => ({ ...p, [k]: !p[k] }))

    return (
        <div className="flex flex-col w-full md:h-full">
            <div className="h-[280px] shrink-0 md:h-auto md:flex-1 md:min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={data} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.2} />
                        <XAxis dataKey="bucket" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} dy={12} />
                        <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} dx={-10} unit={` ${t("unit.days")}`} allowDecimals={false} />
                        <Tooltip position={narrow ? { x: 0 } : undefined} cursor={{ stroke: "var(--neon-cyan)", strokeWidth: 1.5, strokeDasharray: "5 4", strokeOpacity: 0.6 }}
                            content={<TrendTooltip data={data} seriesKeys={seriesKeys} hidden={hidden} />} wrapperStyle={{ zIndex: 10 }} />
                        {seriesKeys.map(({ key, color }) => (
                            <Line key={key} type="monotone" dataKey={key} name={key} stroke={color}
                                strokeWidth={key === MEDIAN_KEY ? 3 : 2.5}
                                strokeDasharray={key === MEDIAN_KEY ? "10 5" : undefined}
                                dot={{ r: 3, strokeWidth: 2, fill: "var(--card)", stroke: color }}
                                activeDot={{ r: 6, strokeWidth: 0, fill: color }}
                                hide={hidden[key]} animationDuration={800} connectNulls={false} />
                        ))}
                    </LineChart>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-8 pt-4 mt-2 border-t border-border/30">
                {seriesKeys.map(({ key, color }) => {
                    const isHidden = hidden[key]
                    return (
                        <div key={key} className={`flex items-center gap-2.5 cursor-pointer transition-all duration-300 hover:scale-105 select-none ${isHidden ? "opacity-20 grayscale" : "opacity-100"}`} onClick={() => toggle(key)}>
                            <div className="w-3.5 h-3.5 rounded-full border border-white/20 flex items-center justify-center" style={{ backgroundColor: isHidden ? "transparent" : color, borderColor: color }}>
                                {!isHidden && <div className="w-1.5 h-1.5 rounded-full bg-white/30" />}
                            </div>
                            <span className="text-xs font-bold tracking-wider uppercase opacity-80" style={{ color: isHidden ? "var(--muted-foreground)" : "var(--foreground)" }}>{key === MEDIAN_KEY ? t("common.median") : key}</span>
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
