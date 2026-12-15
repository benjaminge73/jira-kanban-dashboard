/**
 * Default start of the data window: the first day of the quarter four quarters
 * before `now`'s. Rolling, never a hardcoded date, so the app stays meaningful
 * month after month:
 *  - the four quarter chips of the sidebar (current + 3 previous) are always
 *    fully covered, and so is the quarter each one compares against;
 *  - the live Jira snapshot stays about five quarters long instead of growing
 *    forever towards the 2MB Data Cache cap.
 * Used by the demo generator, and as the JIRA_DATA_SINCE default in live mode.
 */
export function rollingDataSince(now: Date = new Date()): string {
  const q = Math.floor(now.getUTCMonth() / 3)
  return new Date(Date.UTC(now.getUTCFullYear(), q * 3 - 12, 1)).toISOString().slice(0, 10)
}
