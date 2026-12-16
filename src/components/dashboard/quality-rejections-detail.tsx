"use client"

import { useState } from "react"
import { ChevronDown, ChevronRight, ExternalLink, Loader2, MessageSquare } from "lucide-react"
import { format, parseISO } from "date-fns"
import { fr } from "date-fns/locale"
import type { BackflowKPIs, GroupedRejectedTicket } from "@/types/kanban"
import { getRejectionComments, type RejectionComment } from "@/lib/actions/kpis"
import { useLanguage } from "@/lib/i18n/context"
import { teamCode } from "@/lib/teams"
import { REJECTION_CATEGORIES } from "@/lib/status-map"

// Same ordinal ramp as the origins pie. CSS vars, not hardcoded hex: the old
// values were the dark-theme team colours and never followed the light theme.
const CAT_COLORS: Record<string, string> = {
    "In review": "var(--rejection-review, #fed7aa)",
    "Test IT": "var(--rejection-testit, #fdba74)",
    "Test QA": "var(--rejection-testqa, #fb923c)",
    "Validation BU": "var(--rejection-testbu, #ea7317)",
    "Release": "var(--rejection-release, #c2410c)",
}
const CATEGORIES = REJECTION_CATEGORIES

export function QualityRejectionsDetail({ data, jiraSiteUrl }: {
    data: BackflowKPIs["rejections_detail_by_team"]
    jiraSiteUrl?: string
}) {
    const { t, locale } = useLanguage()
    // Teams with no rejection still get an entry from calcBackflow — skip those.
    // No "Unknown" filter: the KPI scope drops those tickets at the source.
    const teams = Object.keys(data).filter((tm) => data[tm]?.length)
    const [activeTeam, setActiveTeam] = useState(teams[0] || "")
    const [openCat, setOpenCat] = useState<string | null>("In review")

    if (teams.length === 0) {
        return (
            <div className="flex items-center justify-center p-8 text-muted-foreground border rounded-xl bg-card">
                {t("common.noRejections")}
            </div>
        )
    }
    const activeData = data[activeTeam] || []

    return (
        <div className="rounded-xl border bg-card text-card-foreground shadow-sm overflow-hidden" style={{ borderColor: "var(--border)" }}>
            <div className="p-6 border-b border-border/50 bg-muted/20">
                <h3 className="text-xl font-bold">{t("quality.rejectionDetails")}</h3>
                <p className="text-sm text-muted-foreground mt-1">{t("quality.rejectionDetailsSub")}</p>
                <p className="text-xs text-muted-foreground/70 mt-2">💡 {t("quality.rejectionScopeNote")}</p>
            </div>

            {/* Team tabs */}
            <div className="flex border-b px-4 overflow-x-auto" style={{ borderColor: "var(--border)" }}>
                {teams.map((tm) => {
                    const active = activeTeam === tm
                    return (
                        <button key={tm} onClick={() => { setActiveTeam(tm); setOpenCat("In review") }}
                            className={`px-6 py-3 text-sm font-semibold border-b-2 -mb-[1px] whitespace-nowrap ${active ? "text-neon-cyan" : "border-transparent text-muted-foreground hover:text-foreground"}`}
                            style={active ? { borderColor: "var(--neon-cyan)", textShadow: "0 0 8px rgba(0,212,255,0.4)" } : undefined}>
                            {teamCode(tm)}
                        </button>
                    )
                })}
            </div>

            <div className="p-4 space-y-2">
                {CATEGORIES.map((cat) => {
                    const rows = activeData.filter((tk) => tk.rejections.some((r) => r.category === cat))
                    // Count rejection EVENTS in this category, not tickets: one ticket
                    // rejected twice = 2. This is the same unit as the "rejects by team"
                    // bar and the origins donut, so the numbers reconcile across the tab.
                    const eventCount = activeData.reduce(
                        (n, tk) => n + tk.rejections.filter((r) => r.category === cat).length, 0)
                    const open = openCat === cat
                    const color = CAT_COLORS[cat]
                    return (
                        <div key={cat} className="border rounded-lg overflow-hidden bg-muted/30" style={{ borderColor: "var(--border)" }}>
                            <button onClick={() => setOpenCat(open ? null : cat)} className="w-full flex items-center justify-between p-3 text-foreground">
                                <span className="flex items-center gap-2.5">
                                    {open ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                                    <span className="font-semibold text-sm">{cat}</span>
                                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full" style={{ background: `${color}1f`, color, border: `1px solid ${color}4d` }}>
                                        {eventCount} {eventCount === 1 ? t("rej.count") : t("rej.countPlural")}
                                    </span>
                                    <span className="text-[11px] text-muted-foreground/70">
                                        · {rows.length} {rows.length === 1 ? t("rej.ticket") : t("rej.ticketPlural")}
                                    </span>
                                </span>
                            </button>
                            {open && rows.length > 0 && (
                                <div className="border-t" style={{ borderColor: "var(--border)" }}>
                                    {rows.map((tk) => <RejectionRow key={tk.issue_key} ticket={tk} category={cat} accent={color} locale={locale} jiraSiteUrl={jiraSiteUrl} />)}
                                </div>
                            )}
                            {open && rows.length === 0 && (
                                <div className="p-3 border-t text-sm text-muted-foreground" style={{ borderColor: "var(--border)" }}>{t("common.noRejections")}</div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}

function RejectionRow({ ticket, category, accent, locale, jiraSiteUrl }: {
    ticket: GroupedRejectedTicket
    category: string
    accent: string
    locale: string
    jiraSiteUrl?: string
}) {
    const { t } = useLanguage()
    const [expanded, setExpanded] = useState(false)
    const [loading, setLoading] = useState(false)
    const [comments, setComments] = useState<Record<string, RejectionComment[]>>({})
    const dateLocale = locale === "fr" ? fr : undefined
    // Scope the row to THIS category's rejection events, so the per-row count sums
    // back to the category badge (and the badges sum to the "rejects by team" bar).
    // A ticket rejected from both In review and Testing shows once under each,
    // each panel listing only its own category's events.
    const catRej = ticket.rejections.filter((r) => r.category === category)
    const rej = catRej[0] ?? ticket.rejections[0]
    const multiple = catRej.length > 1
    const shownDate = catRej.reduce(
        (latest, r) => (r.transition_date > latest ? r.transition_date : latest), rej.transition_date)
    const countLabel = `${catRej.length} ${catRej.length === 1 ? t("rej.count") : t("rej.countPlural")}`

    const toggle = async () => {
        const next = !expanded
        setExpanded(next)
        if (next && Object.keys(comments).length === 0) {
            setLoading(true)
            try {
                // One round-trip per rejection, in parallel: sequential awaits made a
                // 5-rejection ticket wait for 5 Jira calls in a row.
                const fetched = await Promise.all(
                    catRej.map((r) => getRejectionComments(ticket.issue_key, r.transition_date))
                )
                setComments(Object.fromEntries(catRej.map((r, i) => [r.transition_date, fetched[i]])))
            } finally { setLoading(false) }
        }
    }

    return (
        <div className="border-b last:border-0" style={{ borderColor: "var(--border)" }}>
            <div className="flex items-center hover:bg-white/[0.03]">
            <button onClick={() => void toggle()} className="flex-1 min-w-0 grid grid-cols-[20px_110px_130px_1fr] gap-3 px-4 py-3 items-center text-left">
                {/* Chevron: same affordance as the category rows, signals the row expands. */}
                <span className="shrink-0" aria-hidden>
                    {expanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                </span>
                <span className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold" style={{ color: "var(--neon-cyan)" }}>{ticket.issue_key}</span>
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                    {multiple && `${t("rej.last")} `}{format(parseISO(shownDate), "dd/MM/yyyy", { locale: dateLocale })}
                </span>
                <span className="text-sm">{ticket.summary}
                    <span className="block text-[11px] text-muted-foreground mt-0.5">
                        <span className="font-semibold" style={{ color: accent }}>{countLabel}</span>
                        {multiple ? ` · ${t("rej.multiple")}` : ` · ${rej.from_status} → ${rej.status}`}
                    </span>
                </span>
            </button>
            {/* Outside the button: an <a> inside a <button> is invalid HTML. */}
            {jiraSiteUrl && (
                <a href={`${jiraSiteUrl}/browse/${ticket.issue_key}`}
                    target="_blank" rel="noopener noreferrer"
                    className="mr-4 shrink-0 inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-md border text-muted-foreground hover:text-foreground hover:bg-white/[0.06]"
                    style={{ borderColor: "var(--border)" }}>
                    Jira <ExternalLink className="h-3 w-3" />
                </a>
            )}
            </div>
            {expanded && (
                <div className="px-4 pb-4 pl-8" style={{ background: "rgba(0,212,255,0.02)" }}>
                    {loading ? (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground py-2"><Loader2 className="h-4 w-4 animate-spin" /> …</div>
                    ) : (
                        catRej.map((r, i) => {
                            const cs = comments[r.transition_date]
                            return (
                                <div key={i} className="mt-3">
                                    <div className="flex items-center gap-2 text-sm font-semibold">
                                        <MessageSquare className="h-4 w-4 text-muted-foreground" />
                                        <span style={{ color: accent }}>{format(parseISO(r.transition_date), "dd MMM yyyy HH:mm", { locale: dateLocale })}</span>
                                        <span className="text-xs text-muted-foreground font-normal">({r.from_status} → {r.status})</span>
                                    </div>
                                    {cs && cs.length > 0 && (
                                        <div className="space-y-2 pl-6 border-l-2 mt-2" style={{ borderColor: `${accent}55` }}>
                                            {cs.map((c, idx) => (
                                                <div key={idx} className="bg-background/60 border rounded-lg p-3 text-sm" style={{ borderColor: "var(--border)" }}>
                                                    <div className="flex items-center justify-between">
                                                        <span className="font-semibold" style={{ color: accent }}>{c.author}</span>
                                                        <span className="text-xs text-muted-foreground/60">{format(parseISO(c.created), "dd MMM yyyy HH:mm", { locale: dateLocale })}</span>
                                                    </div>
                                                    <p className="whitespace-pre-wrap text-foreground/80 mt-1">{c.body}</p>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )
                        })
                    )}
                </div>
            )}
        </div>
    )
}
