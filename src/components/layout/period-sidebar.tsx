"use client"

import * as React from "react"
import { useRouter, useSearchParams, usePathname } from "next/navigation"
import {
    format, startOfMonth, subMonths, addMonths, getDaysInMonth, getDay,
    isBefore, isAfter, isSameDay,
} from "date-fns"
import { fr } from "date-fns/locale"
import { ChevronDown, Filter } from "lucide-react"
import { Disclosure, DisclosureButton, DisclosurePanel } from "@headlessui/react"
import { useLanguage } from "@/lib/i18n/context"
import type { PeriodChip, PeriodLabels } from "@/lib/period"

/**
 * Uniform period chip: small label, mono value, mono date range — the same
 * typography for the 4 quarters, the year and both sprints (owner feedback).
 * A disabled chip (quarter before dataSince) is hatched and not clickable:
 * blocked selection, no crash, no fake 0.
 */
function PeriodChipButton({ chip, label, active, onSelect, disabledTitle }: {
    chip: PeriodChip
    label: string
    active: boolean
    onSelect: (preset: string) => void
    disabledTitle: string
}) {
    const disabled = !!chip.disabled
    return (
        <button
            onClick={() => onSelect(chip.preset)}
            disabled={disabled}
            title={disabled ? disabledTitle : undefined}
            className={`w-full text-left py-1.5 px-2.5 rounded-md transition-all duration-150 ${disabled
                ? "cursor-not-allowed text-muted-foreground/45"
                : active ? "text-neon-cyan" : "text-muted-foreground hover:bg-white/5 hover:text-foreground"}`}
            style={disabled
                ? { background: "repeating-linear-gradient(45deg, transparent, transparent 5px, color-mix(in srgb, var(--muted-foreground) 8%, transparent) 5px, color-mix(in srgb, var(--muted-foreground) 8%, transparent) 6px)" }
                : active ? { background: "rgba(0,212,255,0.1)", boxShadow: "inset 0 1px 0 rgba(0,212,255,0.1)" } : undefined}
        >
            <span className="block text-xs font-semibold leading-tight">{label}</span>
            <span className={`block text-[10px] font-mono tabular-nums ${active ? "text-neon-cyan/70" : "opacity-60"}`}>
                {chip.value}{disabled ? " · —" : ""}
            </span>
            {chip.dates && (
                <span className={`block text-[9px] font-mono tabular-nums mt-px ${active ? "text-neon-cyan/50" : "opacity-40"}`}>
                    {chip.dates}
                </span>
            )}
        </button>
    )
}

export function PeriodSidebar({ labels }: { labels: PeriodLabels }) {
    const router = useRouter()
    const pathname = usePathname()
    const searchParams = useSearchParams()
    const { t, locale } = useLanguage()

    const activePeriod = searchParams.get("period") || labels.quarters[0].preset
    const isCustom = activePeriod === "custom"

    const [displayMonth, setDisplayMonth] = React.useState<Date>(() => startOfMonth(new Date()))
    const fromParam = searchParams.get("from")
    const toParam = searchParams.get("to")
    const from = fromParam ? new Date(fromParam) : undefined
    const to = toParam ? new Date(toParam) : undefined

    // One uniform chip model for every preset (owner feedback): label / mono
    // value / date range share the same typography for quarters, year & sprints.
    const quarterChips = labels.quarters.map((chip, i) => ({
        chip,
        label: i === 0 ? t("period.quarter") : `${t("period.quarterMinus")}${i}`,
    }))
    const wideChips = [
        { chip: labels.year, label: t("period.year") },
        { chip: labels.sprintCurrent, label: t("period.sprintCurrent") },
        { chip: labels.sprintPast, label: t("period.sprintPast") },
    ]

    const setPreset = (preset: string) => {
        const params = new URLSearchParams()
        params.set("period", preset)
        router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    }

    const setCustom = (f?: Date, tt?: Date) => {
        const params = new URLSearchParams()
        params.set("period", "custom")
        if (f) params.set("from", format(f, "yyyy-MM-dd"))
        if (tt) params.set("to", format(tt, "yyyy-MM-dd"))
        router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    }

    const onPickDay = (day: Date) => {
        if (!from || (from && to)) setCustom(day, undefined)
        else if (isBefore(day, from)) setCustom(day, from)
        else setCustom(from, day)
    }

    return (
        <div className="flex flex-col my-2 text-card-foreground font-sans">
            <div className="flex items-center gap-2 mb-2 px-2 pt-2 border-t border-border/50">
                <Filter className="w-3 h-3" style={{ color: "rgba(0,212,255,0.5)" }} />
                <span className="text-[9px] font-semibold tracking-widest uppercase text-muted-foreground/40">
                    {t("period.title")}
                </span>
            </div>

            <div className="grid grid-cols-2 gap-1 mb-1">
                {quarterChips.map(({ chip, label }) => (
                    <PeriodChipButton key={chip.preset} chip={chip} label={label}
                        active={activePeriod === chip.preset} onSelect={setPreset}
                        disabledTitle={t("period.noData")} />
                ))}
            </div>
            <div className="space-y-1">
                {wideChips.map(({ chip, label }) => (
                    <PeriodChipButton key={chip.preset} chip={chip} label={label}
                        active={activePeriod === chip.preset} onSelect={setPreset}
                        disabledTitle={t("period.noData")} />
                ))}
            </div>

            <Disclosure defaultOpen={isCustom}>
                {({ open }) => (
                    <div className="mt-2 border-t border-border/30 pt-2">
                        <DisclosureButton
                            className={`w-full flex items-center justify-between px-3 py-1.5 rounded-md text-xs transition-all duration-150 ${open || isCustom ? "text-neon-cyan" : "text-muted-foreground hover:bg-white/5 hover:text-foreground"}`}
                            style={(open || isCustom) ? { background: "rgba(0,212,255,0.1)", boxShadow: "inset 0 1px 0 rgba(0,212,255,0.1)" } : undefined}
                        >
                            <span className="font-medium">{t("period.custom")}</span>
                            <ChevronDown className={`h-3 w-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
                        </DisclosureButton>

                        <DisclosurePanel className="mt-2">
                            <div className="flex items-center justify-between mb-2 px-1">
                                <button onClick={() => setDisplayMonth(subMonths(displayMonth, 1))} className="p-1 rounded hover:bg-white/5" style={{ color: "var(--neon-cyan)" }}>
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                                </button>
                                <span className="text-xs font-semibold text-foreground flex-1 text-center capitalize">
                                    {format(displayMonth, "MMMM yyyy", { locale: locale === "fr" ? fr : undefined })}
                                </span>
                                <button onClick={() => setDisplayMonth(addMonths(displayMonth, 1))} className="p-1 rounded hover:bg-white/5" style={{ color: "var(--neon-cyan)" }}>
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                                </button>
                            </div>

                            <div className="rounded-md border p-2" style={{ borderColor: "rgba(0,212,255,0.15)", background: "rgba(0,212,255,0.02)" }}>
                                <div className="grid grid-cols-7 gap-1 mb-1">
                                    {["Lu", "Ma", "Me", "Je", "Ve", "Sa", "Di"].map((d) => (
                                        <div key={d} className="text-[9px] font-semibold text-muted-foreground/40 text-center py-1">{d}</div>
                                    ))}
                                </div>
                                <div className="grid grid-cols-7 gap-1">
                                    {(() => {
                                        const daysInMonth = getDaysInMonth(displayMonth)
                                        const firstDay = (getDay(startOfMonth(displayMonth)) + 6) % 7
                                        const cells: React.ReactNode[] = []
                                        for (let i = 0; i < firstDay; i++) cells.push(<div key={`e${i}`} />)
                                        for (let i = 1; i <= daysInMonth; i++) {
                                            const d = new Date(displayMonth.getFullYear(), displayMonth.getMonth(), i)
                                            const selected = (from && isSameDay(d, from)) || (to && isSameDay(d, to))
                                            const inRange = from && to && isAfter(d, from) && isBefore(d, to)
                                            cells.push(
                                                <button key={i} onClick={() => onPickDay(d)}
                                                    className={`h-6 rounded text-[10px] transition-all ${selected ? "bg-neon-cyan/30 text-neon-cyan font-semibold" : inRange ? "bg-neon-cyan/10 text-neon-cyan/70" : "text-foreground hover:bg-white/5"}`}>
                                                    {i}
                                                </button>
                                            )
                                        }
                                        return cells
                                    })()}
                                </div>
                            </div>

                            <div className="flex items-center gap-1.5 mt-2 px-1">
                                <div className="flex-1 px-2 py-1.5 rounded text-[10px] text-center font-mono"
                                    style={{ border: `1px solid ${from ? "rgba(0,212,255,0.25)" : "var(--border)"}`, color: from ? "var(--neon-cyan)" : "var(--muted-foreground)", background: from ? "rgba(0,212,255,0.06)" : "transparent" }}>
                                    {from ? format(from, "dd/MM/yy") : t("period.begin")}
                                </div>
                                <span className="text-muted-foreground/40 text-xs shrink-0">–</span>
                                <div className="flex-1 px-2 py-1.5 rounded text-[10px] text-center font-mono"
                                    style={{ border: `1px solid ${to ? "rgba(0,212,255,0.25)" : "var(--border)"}`, color: to ? "var(--neon-cyan)" : "var(--muted-foreground)", background: to ? "rgba(0,212,255,0.06)" : "transparent" }}>
                                    {to ? format(to, "dd/MM/yy") : t("period.end")}
                                </div>
                            </div>
                        </DisclosurePanel>
                    </div>
                )}
            </Disclosure>
        </div>
    )
}
