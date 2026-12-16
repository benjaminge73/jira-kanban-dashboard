"use client"

import React, { useEffect, useRef, useState } from "react"
import { useLanguage } from "@/lib/i18n/context"
import type { TranslationKey } from "@/lib/i18n/translations"

/**
 * A KPI card: value, a 💡 explaining how it is computed, and a comparison with
 * the previous period.
 *
 * The coloured frame *is* the comparison — green when the metric moved the right
 * way, red the wrong way, none at all when there is no previous period. So
 * `pastValue`/`pastPct` may be null: null means "no data back then", which is
 * not a real 0. The old code parsed the 0 that an empty window returns as a
 * genuine value and invented deltas like "+46.8 vs prev. period" on a year with
 * no 2025 data loaded.
 */
export function TrendMetricCard({
    title,
    titleKey,
    value,
    subtitle,
    currentPct,
    pastValue,
    pastPct,
    tooltip,
    higherIsBetter = true,
    deltaUnit,
}: {
    title?: string | React.ReactNode,
    titleKey?: TranslationKey,
    value: string,
    subtitle?: string,
    currentPct?: number | null,
    pastValue?: string | null,
    pastPct?: number | null,
    tooltip?: React.ReactNode,
    higherIsBetter?: boolean,
    /** Unit appended to the delta ("j", "SP", "JH"…); omitted for plain counts. */
    deltaUnit?: string,
}) {
    const { t } = useLanguage()

    // The 💡 bubble is centred on its icon: on the first/last card of a row it would
    // spill out of the window (clipped text). On hover, measure it and slide it back in.
    const tipRef = useRef<HTMLDivElement>(null)
    const bulbRef = useRef<HTMLDivElement>(null)
    const [tipShift, setTipShift] = useState(0)
    // A finger has no hover: a tap opens the bubble, a tap anywhere else closes it.
    const [tipOpen, setTipOpen] = useState(false)
    const fitTip = () => {
        const el = tipRef.current
        if (!el) return
        const r = el.getBoundingClientRect()
        const base = { left: r.left - tipShift, right: r.right - tipShift }
        const margin = 8
        if (base.right > window.innerWidth - margin) setTipShift(window.innerWidth - margin - base.right)
        else if (base.left < margin) setTipShift(margin - base.left)
        else setTipShift(0)
    }

    useEffect(() => {
        if (!tipOpen) return
        fitTip()
        const close = (e: PointerEvent) => {
            if (!bulbRef.current?.contains(e.target as Node)) setTipOpen(false)
        }
        document.addEventListener("pointerdown", close)
        return () => document.removeEventListener("pointerdown", close)
        // fitTip only reads refs and the shift it re-derives: re-running on tipOpen is enough.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tipOpen])

    let trendLabel: string | null = null
    let trendIsGood: boolean | null = null

    let delta = 0
    let hasDelta = false
    // Two whole numbers (epics, bugs) compare as a whole number: "+4", not "+4.0".
    let wholeNumbers = false

    if (currentPct !== undefined && currentPct !== null && pastPct !== undefined && pastPct !== null) {
        delta = currentPct - pastPct
        hasDelta = true
    } else if (pastValue !== undefined && pastValue !== null) {
        const cv = parseFloat(value)
        const pv = parseFloat(pastValue)
        if (!isNaN(cv) && !isNaN(pv)) {
            delta = cv - pv
            hasDelta = true
            wholeNumbers = Number.isInteger(cv) && Number.isInteger(pv)
        }
    }

    if (hasDelta) {
        if (Math.abs(delta) >= 0.5) {
            trendIsGood = higherIsBetter ? delta > 0 : delta < 0
            const sign = delta > 0 ? "+" : "-"
            const abs = Math.abs(delta).toFixed(wholeNumbers ? 0 : 1)
            // A gap between two percentages is in points, not in "%" (68.6% → 64.8% is −3.8 pts).
            const formattedDelta = currentPct !== undefined ? `${abs} ${t("unit.pts")}` : deltaUnit ? `${abs} ${deltaUnit}` : abs
            trendLabel = `${sign}${formattedDelta} ${t("trend.vsPrev")}`
        } else {
            trendLabel = t("trend.stable")
            trendIsGood = null // flat: neither good nor bad
        }
    }

    // No comparison → no frame. Flat → neutral frame.
    const borderClass = !hasDelta
        ? ""
        : trendIsGood === null
            ? "border-muted-foreground/30"
            : trendIsGood
                ? "border-emerald-500/40"
                : "border-red-500/40"

    const resolvedTitle = titleKey ? t(titleKey) : title

    return (
        <div className={`rounded-xl border shadow-sm bg-card ${borderClass}`}>
            <div className="p-4 md:p-6 flex flex-row items-center justify-between space-y-0 pb-2">
                <div className="flex items-center gap-2">
                    <h3 className="tracking-tight text-sm font-medium text-muted-foreground">{resolvedTitle}</h3>
                    {tooltip && (
                        <div ref={bulbRef} className="group relative flex items-center cursor-help" onMouseEnter={fitTip}>
                            <button type="button" aria-expanded={tipOpen} onClick={() => setTipOpen((o) => !o)}
                                className="text-muted-foreground hover:text-foreground transition-colors text-xs">💡</button>
                            <div ref={tipRef} style={{ transform: `translateX(calc(-50% + ${tipShift}px))` }} className={`absolute bottom-full left-1/2 mb-2 w-64 p-3 bg-popover text-popover-foreground text-xs rounded-md shadow-md border group-hover:block z-50 ${tipOpen ? "block" : "hidden"}`}>
                                {tooltip}
                            </div>
                        </div>
                    )}
                </div>
            </div>
            <div className="p-4 md:p-6 pt-0 space-y-1">
                <div className="text-2xl md:text-3xl font-bold font-mono tracking-tighter flex items-end gap-2 text-foreground">
                    {value}
                </div>
                {subtitle && <p className="text-xs text-muted-foreground font-medium">{subtitle}</p>}

                {trendLabel ? (
                    <div className={`text-xs font-semibold pt-1 ${trendIsGood === null ? "text-muted-foreground" :
                        trendIsGood ? "text-emerald-500" : "text-red-500"
                        }`}>
                        {trendLabel}
                    </div>
                ) : (
                    <div className="text-xs font-medium pt-1 text-muted-foreground/50">{t("trend.noComparison")}</div>
                )}
            </div>
        </div>
    )
}
