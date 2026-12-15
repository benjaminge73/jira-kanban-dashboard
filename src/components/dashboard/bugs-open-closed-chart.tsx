"use client"

import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts"
import { useLanguage } from "@/lib/i18n/context"
import { useNarrow } from "@/lib/use-narrow"

type Point = { bucket: string; opened: number; closed: number }

function BugsTooltip({ active, label, data, openLabel, closedLabel }: {
    active?: boolean; label?: string; data: Point[]; openLabel: string; closedLabel: string
}) {
    if (!active) return null
    const pt = data.find((d) => d.bucket === label)
    if (!pt) return null
    return (
        <div className="bg-card/95 backdrop-blur-md border p-3 md:p-4 rounded-xl shadow-2xl min-w-[150px] md:min-w-[190px]" style={{ borderColor: "rgba(0,212,255,0.18)" }}>
            <p className="text-sm font-bold mb-2 pb-2 border-b border-border/50">{label}</p>
            <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3 md:gap-6"><div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--bug-open, #d03b3b)" }} /><span className="text-xs font-semibold text-muted-foreground">{openLabel}</span></div><span className="text-sm font-bold font-mono">{pt.opened}</span></div>
                <div className="flex items-center justify-between gap-3 md:gap-6"><div className="flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full" style={{ background: "var(--bug-closed, #0ca30c)" }} /><span className="text-xs font-semibold text-muted-foreground">{closedLabel}</span></div><span className="text-sm font-bold font-mono">{pt.closed}</span></div>
            </div>
        </div>
    )
}

export function BugsOpenClosedChart({ data }: { data: Point[] }) {
    const { t } = useLanguage()
    const narrow = useNarrow()
    if (!data || data.length === 0) {
        return <div className="h-full w-full flex items-center justify-center border-2 border-dashed rounded-lg opacity-50">—</div>
    }
    const totOpen = data.reduce((a, d) => a + d.opened, 0)
    const totClosed = data.reduce((a, d) => a + d.closed, 0)
    const positive = totClosed >= totOpen
    const netColor = positive ? "var(--bug-closed, #0ca30c)" : "var(--bug-open, #d03b3b)"
    const openLabel = t("bug.opened")
    const closedLabel = t("bug.closed")
    // Show up to ~16 axis labels before thinning (there is horizontal room):
    // a full year is ~18 fortnights, so nearly every fortnight gets a label.
    const tickInterval = Math.max(0, Math.ceil(data.length / 16) - 1)

    return (
        <div className="flex flex-col w-full md:h-full rounded-lg" style={{ background: `radial-gradient(120% 100% at 50% 100%, ${positive ? "rgba(12,163,12,0.07)" : "rgba(208,59,59,0.07)"}, transparent 70%)` }}>
            <div className="h-[280px] shrink-0 md:h-auto md:flex-1 md:min-h-0">
                <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={data} margin={{ top: 20, right: 30, left: 0, bottom: 5 }}>
                        <defs>
                            <linearGradient id="bug-open" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--bug-open, #d03b3b)" stopOpacity={0.35} /><stop offset="100%" stopColor="var(--bug-open, #d03b3b)" stopOpacity={0.02} /></linearGradient>
                            <linearGradient id="bug-closed" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--bug-closed, #0ca30c)" stopOpacity={0.35} /><stop offset="100%" stopColor="var(--bug-closed, #0ca30c)" stopOpacity={0.02} /></linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" opacity={0.2} />
                        <XAxis dataKey="bucket" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} dy={12} interval={tickInterval} />
                        <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} dx={-6} allowDecimals={false} />
                        <Tooltip position={narrow ? { x: 0 } : undefined} cursor={{ stroke: "var(--neon-cyan)", strokeWidth: 1.5, strokeDasharray: "5 4", strokeOpacity: 0.6 }} content={<BugsTooltip data={data} openLabel={openLabel} closedLabel={closedLabel} />} />
                        <Area type="monotone" dataKey="opened" stroke="var(--bug-open, #d03b3b)" strokeWidth={2.5} fill="url(#bug-open)" animationDuration={900} dot={{ r: 3, strokeWidth: 2, fill: "var(--card)", stroke: "var(--bug-open, #d03b3b)" }} />
                        <Area type="monotone" dataKey="closed" stroke="var(--bug-closed, #0ca30c)" strokeWidth={2.5} fill="url(#bug-closed)" animationDuration={900} dot={{ r: 3, strokeWidth: 2, fill: "var(--card)", stroke: "var(--bug-closed, #0ca30c)" }} />
                    </AreaChart>
                </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-6 pt-4 mt-2 border-t border-border/30">
                <span className="flex items-center gap-2"><span className="w-4 h-0.5 rounded" style={{ background: "var(--bug-open, #d03b3b)" }} /><span className="text-[10px] font-bold uppercase tracking-wider opacity-80">{openLabel}</span></span>
                <span className="flex items-center gap-2"><span className="w-4 h-0.5 rounded" style={{ background: "var(--bug-closed, #0ca30c)" }} /><span className="text-[10px] font-bold uppercase tracking-wider opacity-80">{closedLabel}</span></span>
                <span className="flex items-center gap-1 text-[10px] font-mono font-bold" style={{ color: netColor }}>{positive ? "▲" : "▼"} {totClosed} {closedLabel.toLowerCase()} / {totOpen} {openLabel.toLowerCase()}</span>
            </div>
        </div>
    )
}
