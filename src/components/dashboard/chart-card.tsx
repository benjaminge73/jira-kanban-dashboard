"use client"

import { useLanguage } from "@/lib/i18n/context"
import type { TranslationKey } from "@/lib/i18n/translations"

/**
 * Card frame with title, subtitle and optional "how to read" details.
 * Freshness is NOT shown here: the snapshot time is the same for every card, so
 * it lives once in the sidebar (see FreshnessBadge).
 */
export function ChartCard({
    titleKey, subtitleKey, howtoKeys, height = 450, children,
}: {
    titleKey: TranslationKey
    subtitleKey: TranslationKey
    howtoKeys?: TranslationKey[]
    height?: number
    children: React.ReactNode
}) {
    const { t } = useLanguage()
    return (
        <div className="rounded-xl border bg-card text-card-foreground shadow-sm flex flex-col">
            <div className="p-6 border-b border-border/50 bg-muted/20">
                <div>
                    <h3 className="text-lg font-bold tracking-tight">{t(titleKey)}</h3>
                    <p className="text-sm text-muted-foreground mt-1">{t(subtitleKey)}</p>
                </div>
                {howtoKeys && howtoKeys.length > 0 && (
                    <details className="mt-4 bg-background/50 rounded-lg border border-border/50 group">
                        <summary className="cursor-pointer p-3 text-sm font-medium text-foreground flex items-center justify-between">
                            <span>💡 {t("common.howToRead")}</span>
                            <span className="transition group-open:rotate-180">↓</span>
                        </summary>
                        <div className="px-3 pb-3 space-y-1.5 text-sm text-muted-foreground">
                            {howtoKeys.map((k) => (
                                <p key={k} className="pl-2 border-l-2 border-primary/50">{t(k)}</p>
                            ))}
                        </div>
                    </details>
                )}
            </div>
            {/* Fixed height from md up; on a phone it grows with the legend (see the chart components). */}
            <div className="w-full p-6 box-border md:h-[var(--chart-h)]" style={{ "--chart-h": `${height}px` } as React.CSSProperties}>{children}</div>
        </div>
    )
}
