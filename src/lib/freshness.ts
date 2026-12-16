/**
 * How old the displayed data is. The snapshot is only refreshed by the daily
 * cron, so a silently failing cron would otherwise serve stale KPIs with nothing
 * on screen to say so.
 *
 * Formatting happens server-side with an explicit timezone: the badge lives in a
 * client component, and letting it format the timestamp itself would render UTC
 * on the server and local time in the browser — a hydration mismatch.
 */

const DISPLAY_TIMEZONE = "Europe/Paris"

export function formatFetchedAt(ts: number, timeZone: string = DISPLAY_TIMEZONE): string {
  // "sv-SE" yields an ISO-like "2026-07-15 14:32", unambiguous for both EN and FR
  // readers (unlike 07/15 vs 15/07).
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(ts))
}
