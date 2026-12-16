"use client"

import { useRouter, usePathname, useSearchParams } from "next/navigation"
import { useLanguage } from "@/lib/i18n/context"

/**
 * « Date ⇄ Sprint » axis toggle for the time-bucketed charts (epics cumulative,
 * bugs/defects, trend series). Owner decision 22/07: **Date is first and the
 * default** — the exception (?axis=sprint) lives in the URL so SidebarNav carries
 * it between tabs, like the period. The rest of the query (period, from, to) is
 * preserved. Readers must treat the absent param as "date" (see kpis.ts).
 */
export function AxisToggle() {
    const router = useRouter()
    const pathname = usePathname()
    const searchParams = useSearchParams()
    const { t } = useLanguage()

    // Default (no param) = date. Sprint is the opt-in.
    const sprintMode = searchParams.get("axis") === "sprint"

    const setSprint = (sprint: boolean) => {
        const params = new URLSearchParams(searchParams.toString())
        if (sprint) params.set("axis", "sprint")
        else params.delete("axis")
        router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    }

    const btn = (active: boolean) =>
        `px-2.5 py-1 rounded text-[11px] font-semibold transition-all duration-150 ${active
            ? "text-neon-cyan"
            : "text-muted-foreground hover:text-foreground"}`

    return (
        <div className="flex items-center gap-1 rounded-md border border-border/50 p-0.5 shrink-0"
            role="group" aria-label={t("axis.label")}>
            <button className={btn(!sprintMode)} onClick={() => setSprint(false)}
                style={!sprintMode ? { background: "rgba(0,212,255,0.1)" } : undefined}>
                {t("axis.date")}
            </button>
            <button className={btn(sprintMode)} onClick={() => setSprint(true)}
                style={sprintMode ? { background: "rgba(0,212,255,0.1)" } : undefined}>
                {t("axis.sprint")}
            </button>
        </div>
    )
}
