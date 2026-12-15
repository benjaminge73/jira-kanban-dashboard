"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { TrendingUp, CheckCircle, Wallet } from "lucide-react"
import type { AppMode } from "@/lib/data-source/types"
import { useLanguage } from "@/lib/i18n/context"

/**
 * Tab links. The selected period lives in the URL (?period=…&from=…&to=…), so a
 * bare href="/quality" silently dropped it and the target page fell back to the
 * sprint-current default. Each link carries the current query instead.
 *
 * Split out of Sidebar because useSearchParams needs its own Suspense boundary —
 * same reason PeriodSidebar is separate.
 *
 * Budget is demo-only: Jira has no financial data and the app no store, so the
 * link is hidden in live mode (and /budget redirects to /dashboard there).
 */
export function SidebarNav({ isCollapsed, mode }: { isCollapsed: boolean; mode: AppMode }) {
    const pathname = usePathname()
    const searchParams = useSearchParams()
    const { t } = useLanguage()

    const query = searchParams.toString()
    const navItems = [
        { icon: TrendingUp, label: t("nav.flow"), href: "/dashboard" },
        { icon: CheckCircle, label: t("nav.quality"), href: "/quality" },
        ...(mode === "demo" ? [{ icon: Wallet, label: t("nav.budget"), href: "/budget" }] : []),
    ]

    return (
        <>
            {navItems.map((item) => {
                const isActive = pathname.startsWith(item.href)
                return (
                    <Link
                        key={item.href}
                        href={query ? `${item.href}?${query}` : item.href}
                        title={isCollapsed ? item.label : undefined}
                        className={`flex items-center gap-3 rounded-md py-2 text-sm transition-all duration-200 border ${isCollapsed ? "justify-center px-0 mx-1" : "px-3"} ${isActive
                            ? "bg-primary/20 text-neon-cyan font-medium border-neon-cyan/20"
                            : "text-muted-foreground hover:bg-white/5 hover:text-foreground border-transparent"
                            }`}
                        style={isActive ? { boxShadow: "0 0 12px rgba(0,212,255,0.08), inset 0 1px 0 rgba(0,212,255,0.1)" } : undefined}
                    >
                        <item.icon className={`h-4 w-4 shrink-0 ${isActive ? "text-neon-cyan" : ""}`} />
                        {!isCollapsed && <span className="whitespace-nowrap">{item.label}</span>}
                    </Link>
                )
            })}
        </>
    )
}
