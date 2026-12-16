"use client"

import type { AppMode } from "@/lib/data-source/types"
import { useLanguage } from "@/lib/i18n/context"

/**
 * The one place the app says how old its data is.
 *
 * The snapshot is refreshed only by the daily cron (the entry has revalidate:
 * false), so a silently failing cron would serve stale KPIs forever. This badge
 * is the only on-screen signal that the data stopped moving — keep it wired.
 *
 * `dataAsOf` arrives already formatted from the server (lib/freshness.ts):
 * formatting it here would render UTC on the server and local time in the
 * browser, i.e. a hydration mismatch.
 */
export function FreshnessBadge({ dataAsOf, mode, collapsed = false }: { dataAsOf: string; mode: AppMode; collapsed?: boolean }) {
    const { t } = useLanguage()
    const demo = mode === "demo"
    const title = demo ? t("common.demoDataTitle") : t("common.dataAsOf", { date: dataAsOf })

    if (collapsed) {
        return (
            <span
                title={title}
                className={demo ? "w-2 h-2 rounded-full bg-amber-500" : "w-2 h-2 rounded-full bg-emerald-500"}
                style={demo ? undefined : { boxShadow: "0 0 8px rgba(16,185,129,0.6)" }}
            />
        )
    }

    if (demo) {
        return (
            <span
                title={title}
                className="inline-flex items-center gap-1.5 text-[9px] font-semibold tracking-wider uppercase px-2 py-1 rounded text-amber-500 bg-amber-500/10 border border-amber-500/20"
            >
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                {t("common.demoData")}
            </span>
        )
    }

    return (
        <span
            title={title}
            className="inline-flex items-center gap-1.5 text-[9px] font-semibold tracking-wider uppercase px-2 py-1 rounded text-emerald-500 bg-emerald-500/10 border border-emerald-500/20"
        >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
            {t("common.liveData")}
            <span className="opacity-70 tracking-normal normal-case">· {dataAsOf}</span>
        </span>
    )
}
