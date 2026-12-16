import { describe, expect, it } from "vitest"
import { getWorkingDaysInRange } from "./working-days"

describe("getWorkingDaysInRange", () => {
  it("excludes weekends and January 1st", () => {
    // Thu 2026-01-01 (excluded) + Fri 2026-01-02
    expect(getWorkingDaysInRange("2026-01-01", "2026-01-02")).toBe(1)
    // Full week Mon–Sun
    expect(getWorkingDaysInRange("2026-01-05", "2026-01-11")).toBe(5)
  })

  it("returns 0 for an inverted range", () => {
    expect(getWorkingDaysInRange("2026-01-11", "2026-01-05")).toBe(0)
  })
})
