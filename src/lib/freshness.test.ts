import { describe, expect, it } from "vitest"
import { formatFetchedAt } from "./freshness"

describe("formatFetchedAt", () => {
  it("renders the snapshot time in the given timezone, ISO-like", () => {
    // 2026-07-15T12:32:00Z is 14:32 in Paris (CEST, UTC+2)
    expect(formatFetchedAt(Date.UTC(2026, 6, 15, 12, 32), "Europe/Paris")).toBe("2026-07-15 14:32")
  })

  it("is timezone-explicit, never the host's local time", () => {
    const ts = Date.UTC(2026, 0, 15, 23, 30) // winter: Paris is UTC+1
    expect(formatFetchedAt(ts, "UTC")).toBe("2026-01-15 23:30")
    expect(formatFetchedAt(ts, "Europe/Paris")).toBe("2026-01-16 00:30")
  })
})
