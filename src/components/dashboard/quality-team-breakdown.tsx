"use client"

import { Bar, BarChart, CartesianGrid, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer } from "recharts"
import { useLanguage } from "@/lib/i18n/context"
import { REJECTION_CATEGORIES, type RejectionCategory } from "@/lib/status-map"

// Same ordinal ramp as the rejection-origins donut and the detail list: an
// origin is a phase, not a team, so it stays outside the neon squad hues.
const COLORS: Record<RejectionCategory, string> = {
    "In review": "var(--rejection-review, #fed7aa)",
    "Test IT": "var(--rejection-testit, #fdba74)",
    "Test QA": "var(--rejection-testqa, #fb923c)",
    "Validation BU": "var(--rejection-testbu, #ea7317)",
    "Release": "var(--rejection-release, #c2410c)",
}

type Row = { team: string; code: string } & Record<RejectionCategory, number>

function CustomTooltip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
    const { t } = useLanguage()
    if (active && payload && payload.length) {
        const row: Row = payload[0].payload
        const total = REJECTION_CATEGORIES.reduce((a, c) => a + row[c], 0)
        return (
            <div className="bg-card/95 backdrop-blur-md border border-border p-3 rounded-xl shadow-2xl min-w-[180px]">
                <div className="text-sm font-bold text-foreground mb-2">{row.team}</div>
                {REJECTION_CATEGORIES.map((cat) => (
                    <div key={cat} className="flex items-center justify-between gap-4 text-xs">
                        <span className="flex items-center gap-1.5 text-muted-foreground">
                            <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLORS[cat] }} />
                            {cat}
                        </span>
                        <span className="font-mono font-bold text-foreground">{row[cat]}</span>
                    </div>
                ))}
                <div className="flex items-center justify-between gap-4 text-xs mt-1.5 pt-1.5 border-t border-border/50">
                    <span className="text-muted-foreground/60 uppercase font-bold text-[10px]">{t("common.total")}</span>
                    <span className="font-mono font-bold text-foreground">{total}</span>
                </div>
            </div>
        )
    }
    return null
}

export function QualityTeamBreakdown({ data }: { data: Row[] }) {
    if (!data || data.length === 0) {
        return <div className="h-[260px] w-full flex items-center justify-center border-2 border-dashed rounded-lg opacity-50">—</div>
    }
    const last = REJECTION_CATEGORIES.length - 1
    return (
        <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data} margin={{ top: 10, right: 30, left: 10, bottom: 5 }} layout="vertical">
                    <CartesianGrid strokeDasharray="3 3" horizontal vertical={false} stroke="var(--border)" opacity={0.2} />
                    <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} />
                    <YAxis dataKey="code" type="category" tickLine={false} axisLine={false} tick={{ fill: "var(--muted-foreground)", fontSize: 10, fontWeight: 600 }} dx={-10} width={48} />
                    <Tooltip cursor={{ fill: "var(--muted)", opacity: 0.2 }} content={<CustomTooltip />} />
                    <Legend height={28} itemSorter={null} iconType="circle" wrapperStyle={{ fontSize: "11px", fontWeight: 600 }} />
                    {REJECTION_CATEGORIES.map((cat, i) => (
                        <Bar key={cat} dataKey={cat} name={cat} stackId="rejections" fill={COLORS[cat]}
                            radius={i === 0 ? [4, 0, 0, 4] : i === last ? [0, 4, 4, 0] : undefined}
                            animationDuration={900} barSize={26} />
                    ))}
                </BarChart>
            </ResponsiveContainer>
        </div>
    )
}
