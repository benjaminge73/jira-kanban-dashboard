import { Sidebar } from "@/components/layout/sidebar"
import { getUiMeta } from "@/lib/actions/meta"
import { getDataSource, getMode } from "@/lib/data-source"
import { periodSubLabels } from "@/lib/period"
import { formatFetchedAt } from "@/lib/freshness"

export default async function AppLayout({ children }: { children: React.ReactNode }) {
    const meta = await getUiMeta()
    const sprints = await getDataSource().getSprints()
    const registry = new Map(sprints.map((s) => [s.id, s]))
    // dataSince greys out the quarter chips whose window predates the snapshot.
    const labels = periodSubLabels(registry, await getDataSource().getDataSince())
    // Formatted here, server-side: the badge is a client component (see freshness.ts).
    const dataAsOf = formatFetchedAt(await getDataSource().getFetchedAt())

    return (
        <div className="flex h-screen overflow-hidden">
            <Sidebar
                teams={meta.teams}
                teamColors={meta.teamColors}
                teamCodes={meta.teamCodes}
                periodLabels={labels}
                dataAsOf={dataAsOf}
                mode={getMode()}
            />
            <main className="flex-1 overflow-y-auto">{children}</main>
        </div>
    )
}
