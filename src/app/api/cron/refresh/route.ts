import { revalidateTag } from "next/cache"
import { NextResponse, type NextRequest } from "next/server"
import { getMode } from "@/lib/data-source"
import { JIRA_SNAPSHOT_TAG, getJiraData } from "@/lib/jira"

// Daily Vercel cron endpoint: invalidate the cached Jira snapshot and warm it.
// Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` when the
// CRON_SECRET env var is set.
/** Constant-time comparison: a plain === leaks, by its timing, how many leading characters match. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let r = 0
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return r === 0
}

export async function GET(req: NextRequest) {
  // Demo mode has nothing to refresh: the data is generated in memory.
  if (getMode() === "demo") return NextResponse.json({ ok: true, mode: "demo" })

  // Live: this route triggers a ~20s full Jira fetch, so it is never public.
  // No CRON_SECRET in production → closed (anyone could hammer Jira otherwise).
  const secret = process.env.CRON_SECRET
  if (!secret) {
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "CRON_SECRET is required in live mode" }, { status: 503 })
    }
  } else if (!safeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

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
