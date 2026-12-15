import { revalidateTag } from "next/cache"
import { NextResponse, type NextRequest } from "next/server"
import { getMode } from "@/lib/data-source"
import { JIRA_SNAPSHOT_TAG, getJiraData } from "@/lib/jira"

// Daily Vercel cron endpoint: invalidate the cached Jira snapshot and warm it.
// Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` when the
// CRON_SECRET env var is set.
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.get("authorization")
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 })
    }
  }

  // Demo mode has nothing to refresh: the data is generated in memory.
  if (getMode() === "demo") return NextResponse.json({ ok: true, mode: "demo" })

  revalidateTag(JIRA_SNAPSHOT_TAG, "max")
  try {
    const snap = await getJiraData()
    return NextResponse.json({
      ok: true,
      tickets: snap.tickets.length,
      transitions: snap.transitions.length,
      sprints: snap.sprints.length,
    })
  } catch (err) {
    console.error("[cron] refresh failed:", err)
    return NextResponse.json({ ok: false, error: "refresh failed" }, { status: 500 })
  }
}

export const dynamic = "force-dynamic"
