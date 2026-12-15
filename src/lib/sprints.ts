// Sprint utilities — sprints come from the Jira sprint field (JIRA_SPRINT_FIELD)
// and real projects name them differently per board (e.g. "Mobile - 26Q3.S1",
// "Data 26.Q3 - S3").
// The reliable, cross-board signal is the quarter embedded in the name.

export type SprintState = "active" | "closed" | "future"

export interface RawSprint {
  id: number
  name: string
  state: SprintState
  boardId: number
  startDate?: string | null
  endDate?: string | null
  completeDate?: string | null
}

export interface SprintInfo extends RawSprint {
  /** 1-4, parsed from the name (fallback: quarter of startDate). null if unknown. */
  quarter: number | null
  /** 4-digit year, parsed from the name (fallback: year of startDate). null if unknown. */
  year: number | null
}

/**
 * Parse the "{yy}Q{n}" / "{yy}.Q{n}" quarter marker out of a sprint name.
 * Handles: "26Q3.S1", "26.Q3 - S3", "26Q2.S6.1W25", "26Q1.W04", "26.Q1 - S1".
 */
export function parseSprintQuarter(name: string): { year: number; quarter: number } | null {
  const m = /(\d{2})\s*\.?\s*Q\s*([1-4])/i.exec(name)
  if (!m) return null
  return { year: 2000 + Number(m[1]), quarter: Number(m[2]) }
}

function quarterOfDate(iso?: string | null): { year: number; quarter: number } | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return { year: d.getUTCFullYear(), quarter: Math.floor(d.getUTCMonth() / 3) + 1 }
}

function enrich(raw: RawSprint): SprintInfo {
  const parsed = parseSprintQuarter(raw.name) ?? quarterOfDate(raw.startDate)
  return { ...raw, quarter: parsed?.quarter ?? null, year: parsed?.year ?? null }
}

/** Dedupe raw sprints (same sprint recurs across many tickets) by id, enriching each. */
export function buildSprintRegistry(raw: RawSprint[]): Map<number, SprintInfo> {
  const reg = new Map<number, SprintInfo>()
  for (const s of raw) {
    if (!reg.has(s.id)) reg.set(s.id, enrich(s))
  }
  return reg
}

export function getActiveSprints(reg: Map<number, SprintInfo>): SprintInfo[] {
  return [...reg.values()].filter((s) => s.state === "active")
}

const startMs = (s: SprintInfo) => new Date(s.startDate || 0).getTime()

/**
 * The board's sprint running at `now`: the started sprint that Jira still marks
 * active, latest first (a board can carry more than one).
 */
function currentSprint(sprints: SprintInfo[], now: Date): SprintInfo | undefined {
  return sprints
    .filter((s) => s.state === "active" && s.startDate && startMs(s) <= now.getTime())
    .sort((a, b) => startMs(b) - startMs(a))[0]
}

/**
 * Each board's sprint *before the one it is running now* — the team's "previous sprint".
 *
 * Anchored on the current sprint, not on "the latest closed sprint": a board can be
 * dormant (last closed sprint a year ago), and anchoring on that made
 * windowOfSprints() span 13 months (min of the starts across boards).
 * A board running nothing at `now` has no previous sprint either — it is skipped.
 *
 * State is not the test for the predecessor: Jira routinely leaves a finished
 * sprint un-closed for weeks, and that sprint is still the one that preceded.
 * Ordering is by start date.
 */
export function getPreviousSprints(reg: Map<number, SprintInfo>, now: Date = new Date()): SprintInfo[] {
  const byBoard = new Map<number, SprintInfo[]>()
  for (const s of reg.values()) {
    const list = byBoard.get(s.boardId)
    if (list) list.push(s)
    else byBoard.set(s.boardId, [s])
  }

  const out: SprintInfo[] = []
  for (const sprints of byBoard.values()) {
    const current = currentSprint(sprints, now)
    if (!current) continue
    const prev = sprints
      .filter((s) => s.id !== current.id && s.startDate && startMs(s) < startMs(current))
      .sort((a, b) => startMs(b) - startMs(a))[0]
    if (prev) out.push(prev)
  }
  return out
}

// ── Canonical buckets ─────────────────────────────────────────────────────────
// Sprint NAMES cannot serve as a shared chart axis: 7 conventions across 6 boards,
// two cadences (fortnightly, and weekly on one board), real typos ("26.Q1 - S4- Store
// Service"), names with no sprint number at all ("Mobile - 26Q1.W04") — and above
// all, the S1s do not cover the same dates depending on the board.
// So the axis is a calendar, not a name: each quarter is cut into fortnights and a
// sprint belongs to the one it overlaps most.

const DAY_MS = 86_400_000
const FORTNIGHT_MS = 14 * DAY_MS
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/**
 * First Monday on or after the quarter's first day — every board starts its
 * sprints on a Monday, so anchoring on the raw quarter start (2026-01-01 is a
 * Thursday) would offset the whole calendar by half a bucket.
 */
function quarterAnchor(year: number, quarter: number): number {
  const first = Date.UTC(year, (quarter - 1) * 3, 1)
  const shift = (1 - new Date(first).getUTCDay() + 7) % 7
  return first + shift * DAY_MS
}

export interface SprintBucket {
  /** e.g. "26.Q2-S3" — a position in the quarter, NOT a board's sprint number. */
  label: string
  /** Inclusive window (yyyy-MM-dd). Buckets of consecutive quarters never overlap. */
  from: string
  to: string
}

/**
 * The quarter cut into fortnights. The last one is clipped at the next quarter's
 * anchor so the buckets tile the calendar exactly once — an overlap would let a
 * cumulative chart count the same epic twice.
 */
export function quarterBuckets(year: number, quarter: number): SprintBucket[] {
  const anchor = quarterAnchor(year, quarter)
  const next = quarter === 4 ? quarterAnchor(year + 1, 1) : quarterAnchor(year, quarter + 1)
  const out: SprintBucket[] = []
  for (let start = anchor; start < next; start += FORTNIGHT_MS) {
    out.push({
      label: `${String(year).slice(2)}.Q${quarter}-S${out.length + 1}`,
      from: iso(start),
      to: iso(Math.min(start + FORTNIGHT_MS, next) - DAY_MS),
    })
  }
  return out
}

/**
 * The bucket a sprint belongs to — the one its own window overlaps most.
 *
 * The label follows the DATES, not the board's numbering: Checkout calls its
 * 2026-06-19 → 2026-07-03 sprint "S7", but it starts 10 days before the quarter's
 * 7th fortnight, so it lands in 26.Q2-S6. That is the price of one shared axis.
 * null when the sprint has no start date (nothing to place it by).
 */
export function sprintBucket(s: SprintInfo): SprintBucket | null {
  if (!s.startDate || s.year === null || s.quarter === null) return null
  const buckets = quarterBuckets(s.year, s.quarter)
  const start = new Date(s.startDate).getTime()
  const end = new Date(s.completeDate || s.endDate || s.startDate).getTime() + DAY_MS

  let best = buckets[0]
  let bestOverlap = -Infinity
  for (const b of buckets) {
    const from = new Date(b.from).getTime()
    const to = new Date(b.to).getTime() + DAY_MS
    const overlap = Math.min(end, to) - Math.max(start, from)
    if (overlap > bestOverlap) {
      bestOverlap = overlap
      best = b
    }
  }
  // A sprint can sit entirely outside its own quarter's calendar (a name says Q1,
  // the dates say December): clamp to the nearest end rather than drop it.
  if (bestOverlap <= 0) return start < new Date(buckets[0].from).getTime() ? buckets[0] : buckets[buckets.length - 1]
  return best
}

/**
 * The date window cut into plain calendar fortnights, labels dd/MM (the bucket's
 * start day) — the date-axis twin of bucketsOfSprints, used when ?axis=date.
 * Same tiling guarantee: buckets cover [from..to] exactly once, the last one
 * clipped at `to`, so a cumulative chart never counts an epic twice.
 */
export function calendarBuckets(from: string, to: string): SprintBucket[] {
  const start = new Date(from).getTime()
  const end = new Date(to).getTime()
  const ddmm = (ms: number) => {
    const d = new Date(ms)
    return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`
  }
  const out: SprintBucket[] = []
  for (let s = start; s <= end; s += FORTNIGHT_MS) {
    out.push({
      label: ddmm(s),
      from: iso(s),
      to: iso(Math.min(s + FORTNIGHT_MS - DAY_MS, end)),
    })
  }
  return out
}

/** The distinct buckets covered by a set of sprints, in calendar order. */
export function bucketsOfSprints(sprints: SprintInfo[]): SprintBucket[] {
  const byLabel = new Map<string, SprintBucket>()
  for (const s of sprints) {
    const b = sprintBucket(s)
    if (b) byLabel.set(b.label, b)
  }
  return [...byLabel.values()].sort((a, b) => a.from.localeCompare(b.from))
}

export function getSprintsForQuarter(
  reg: Map<number, SprintInfo>,
  year: number,
  quarter: number
): SprintInfo[] {
  return [...reg.values()].filter((s) => s.year === year && s.quarter === quarter)
}

export function getSprintsForYear(reg: Map<number, SprintInfo>, year: number): SprintInfo[] {
  return [...reg.values()].filter((s) => s.year === year)
}
