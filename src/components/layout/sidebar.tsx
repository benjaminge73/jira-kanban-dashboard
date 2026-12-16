"use client"

import { Menu, Moon, Sun } from "lucide-react"
import { Suspense, useEffect, useState } from "react"
import { useTheme } from "next-themes"
import { PeriodSidebar } from "@/components/layout/period-sidebar"
import { SidebarNav } from "@/components/layout/sidebar-nav"
import { FreshnessBadge } from "@/components/layout/freshness-badge"
import type { AppMode } from "@/lib/data-source/types"
import { useLanguage } from "@/lib/i18n/context"
import type { PeriodLabels } from "@/lib/period"

// Renders nothing until mounted: next-themes only knows the resolved theme
// client-side (it reads localStorage), so rendering the icon during SSR would
// mismatch the client's first paint and trip a hydration warning.
function ThemeToggle({ collapsed }: { collapsed?: boolean }) {
    const { t } = useLanguage()
    const { resolvedTheme, setTheme } = useTheme()
    const [mounted, setMounted] = useState(false)
    useEffect(() => {
        // Mount flag is intentionally a one-shot post-mount sync (same pattern
        // as LanguageProvider's localStorage hydration).
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setMounted(true)
    }, [])

    if (!mounted) return <div className={collapsed ? "h-4 w-4" : "h-6 w-full"} aria-hidden />

    const isDark = resolvedTheme === "dark"
    const toggle = () => setTheme(isDark ? "light" : "dark")

    if (collapsed) {
        return (
            <button
                onClick={toggle}
                title={t("nav.theme")}
                aria-label={t("nav.theme")}
                className="p-1 rounded text-neon-cyan/60 hover:text-neon-cyan transition-colors"
            >
                {isDark ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
            </button>
        )
    }

    return (
        <button
            onClick={toggle}
            aria-label={t("nav.theme")}
            className="flex items-center gap-1.5 text-[10px] font-bold tracking-widest uppercase px-2 py-1 rounded border border-neon-cyan/30 text-neon-cyan transition-all duration-200"
            style={{ background: "rgba(0,212,255,0.08)" }}
        >
            {isDark ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
            {t("nav.theme")}
        </button>
    )
}

interface SidebarProps {
    teams: string[]
    teamColors: Record<string, string>
    teamCodes: Record<string, string>
    periodLabels: PeriodLabels
    /** Snapshot time, already formatted server-side — see lib/freshness.ts. */
    dataAsOf: string
    mode: AppMode
}

export function Sidebar({ teams, teamColors, teamCodes, periodLabels, dataAsOf, mode }: SidebarProps) {
    const [isCollapsed, setIsCollapsed] = useState(false)
    const { locale, setLocale, t } = useLanguage()

    // A 288px sidebar leaves ~90px of content on a phone: start collapsed under
    // the md breakpoint (post-mount, like the theme flag, to keep SSR and the first
    // client paint identical). Expanded on mobile it overlays the page instead of pushing it.
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        if (window.matchMedia("(max-width: 767px)").matches) setIsCollapsed(true)
    }, [])

    return (
        <aside
            className={`flex h-screen flex-col py-4 font-sans bg-card border-r border-border transition-all duration-300 ${isCollapsed ? "w-16 px-1" : "w-72 px-4 max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-40"}`}
            style={{ boxShadow: "4px 0 24px rgba(0,0,0,0.4), 1px 0 0 rgba(0,212,255,0.06)" }}
        >
            {/* Header */}
            <div className={`flex items-start mb-8 ${isCollapsed ? "justify-center flex-col items-center gap-4" : "justify-between px-2"}`}>
                <button
                    onClick={() => setIsCollapsed(!isCollapsed)}
                    className="p-1.5 rounded-md text-muted-foreground hover:text-neon-cyan hover:bg-white/5 transition-all duration-200 shrink-0 my-auto"
                    title={isCollapsed ? t("sidebar.expand") : t("sidebar.collapse")}
                >
                    <Menu className="h-4 w-4" />
                </button>
                {!isCollapsed && (
                    <div className="overflow-hidden mr-2">
                        <h2 className="text-xl font-bold tracking-tight whitespace-nowrap text-foreground">
                            Kanban{" "}
                            <span className="text-neon-cyan" style={{ textShadow: "0 0 12px rgba(0,212,255,0.6), 0 0 24px rgba(0,212,255,0.3)" }}>
                                mAIster
                            </span>
                        </h2>
                        <p className="text-[10px] text-muted-foreground/70 whitespace-nowrap tracking-widest uppercase">
                            {t("sidebar.subtitle")}
                        </p>
                    </div>
                )}
            </div>

            <nav className="flex-1 space-y-0.5 overflow-y-auto pb-4">
                {!isCollapsed && (
                    <p className="px-3 mb-2 text-[9px] font-semibold tracking-widest uppercase text-muted-foreground/50">
                        {t("nav.navigation")}
                    </p>
                )}

                <Suspense fallback={<div className="h-[108px] animate-pulse bg-white/5 rounded-md mx-1" />}>
                    <SidebarNav isCollapsed={isCollapsed} mode={mode} />
                </Suspense>

                {!isCollapsed && (
                    <div className="pt-3 pb-1 -mx-1">
                        <Suspense fallback={<div className="h-20 animate-pulse bg-white/5 rounded-md mx-2" />}>
                            <PeriodSidebar labels={periodLabels} />
                        </Suspense>
                    </div>
                )}

                {/* Neon divider */}
                <div className="my-3 mx-2" style={{ height: "1px", background: "linear-gradient(90deg, transparent, rgba(0,212,255,0.15), transparent)" }} />

                {/* Teams legend */}
                {!isCollapsed && (
                    <div>
                        <p className="px-3 mb-2 text-[9px] font-semibold tracking-widest uppercase text-muted-foreground/50">
                            {t("teams.title")}
                        </p>
                        {teams.map((team) => (
                            <div key={team} className="flex items-center gap-2 px-3 py-1.5">
                                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: teamColors[team] }} />
                                <span className="text-xs font-bold text-foreground w-9 shrink-0">{teamCodes[team]}</span>
                                <span className="text-[10px] text-muted-foreground whitespace-nowrap overflow-hidden text-ellipsis">{team}</span>
                            </div>
                        ))}
                    </div>
                )}
            </nav>

            {/* Language toggle + footer */}
            {!isCollapsed ? (
                <div className="mt-auto px-3 py-3 border-t border-border/50 space-y-2">
                    <div className="flex items-center gap-1.5">
                        {(["en", "fr"] as const).map((l, i) => (
                            <div key={l} className="contents">
                                {i === 1 && <span className="text-muted-foreground/20 text-xs">|</span>}
                                <button
                                    onClick={() => setLocale(l)}
                                    className={`flex-1 text-[10px] font-bold tracking-widest uppercase px-2 py-1 rounded transition-all duration-200 ${locale === l
                                        ? "text-neon-cyan border border-neon-cyan/30"
                                        : "text-muted-foreground/50 border border-transparent hover:border-white/10 hover:text-muted-foreground"
                                        }`}
                                    style={locale === l ? { background: "rgba(0,212,255,0.08)" } : undefined}
                                >
                                    {l}
                                </button>
                            </div>
                        ))}
                        <ThemeToggle />
                    </div>
                    <p className="text-[9px] text-muted-foreground/40 whitespace-nowrap tracking-wider uppercase">V3 · Flow & Quality</p>
                    <FreshnessBadge dataAsOf={dataAsOf} mode={mode} />
                </div>
            ) : (
                <div className="mt-auto border-t border-border/50 py-3 flex flex-col items-center gap-2">
                    <button
                        onClick={() => setLocale(locale === "en" ? "fr" : "en")}
                        className="text-[9px] font-bold tracking-wider text-neon-cyan/60 hover:text-neon-cyan transition-colors"
                        style={{ textShadow: "0 0 8px rgba(0,212,255,0.3)" }}
                    >
                        {locale.toUpperCase()}
                    </button>
                    <ThemeToggle collapsed />
                    <span className="text-xs font-bold text-neon-cyan/60 tracking-widest" style={{ textShadow: "0 0 8px rgba(0,212,255,0.4)" }}>
                        KM
                    </span>
                    <FreshnessBadge dataAsOf={dataAsOf} mode={mode} collapsed />
                </div>
            )}
        </aside>
    )
}
