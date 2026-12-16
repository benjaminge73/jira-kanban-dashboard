"use client"

import { PieChart, Pie, ResponsiveContainer, Tooltip, Legend } from "recharts"
import { useLanguage } from "@/lib/i18n/context"

// Ordinal ramp along the pipeline, not team colours: a rejection origin is a
// phase, not a squad. Five origins from earliest (lighter) to latest (darker):
// In review → Test IT → Test QA → Validation BU → Release.
const COLORS: Record<string, string> = {
    "In review": "var(--rejection-review, #fed7aa)",
    "Test IT": "var(--rejection-testit, #fdba74)",
    "Test QA": "var(--rejection-testqa, #fb923c)",
    "Validation BU": "var(--rejection-testbu, #ea7317)",
    "Release": "var(--rejection-release, #c2410c)",
}

function CustomTooltip({ active, payload }: { active?: boolean; payload?: { payload: { name: string; value: number; fill?: string } }[] }) {
    const { t } = useLanguage()
    if (active && payload && payload.length) {
        const data = payload[0].payload;
        return (
            <div className="bg-card/95 backdrop-blur-md border border-border p-3 rounded-xl shadow-2xl min-w-[150px]">
                <div className="flex items-center gap-2 mb-1">
                    <div className="w-3 h-3 rounded-full" style={{ backgroundColor: data.fill || COLORS[data.name as keyof typeof COLORS] }} />
                    <span className="text-sm font-bold text-foreground">{data.name}</span>
                </div>
                <div className="flex items-baseline gap-1 pl-5">
                    <span className="text-lg font-bold font-mono text-foreground">{data.value}</span>
                    <span className="text-[10px] uppercase font-bold text-muted-foreground/60">{t("rej.countPlural")}</span>
                </div>
            </div>
        );
    }
    return null;
}

export function QualityReasonsChart({ data }: { data: { name: string, value: number }[] }) {
    const { t } = useLanguage()
    const total = data.reduce((acc, curr) => acc + curr.value, 0)

    if (total === 0) {
        return (
            <div className="h-[300px] w-full flex items-center justify-center border-2 border-dashed rounded-lg opacity-50">
                {t("common.noRejectionsPeriod")}
            </div>
        )
    }

    return (
        <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                    <Pie
                        data={data.map((entry) => ({ ...entry, fill: COLORS[entry.name] || "var(--chart-1)" }))}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={100}
                        paddingAngle={5}
                        dataKey="value"
                        animationDuration={1000}
                        stroke="var(--background)"
                        strokeWidth={2}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <Legend height={36} itemSorter={null} iconType="circle" wrapperStyle={{ fontSize: '12px', fontWeight: 600 }} />
                </PieChart>
            </ResponsiveContainer>
        </div>
    )
}
