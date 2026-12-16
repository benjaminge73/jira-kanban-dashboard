// Squads (replaces the old "brand" dimension). Names come from the Jira Team
// field (JIRA_TEAM_FIELD). TEAM_ORDER is the demo-mode roster and the display
// order; in live mode the roster comes from JIRA_TEAMS (see data-source/scope.ts)
// and unknown teams get a fallback colour. Colors follow the neon palette.

export const TEAM_ORDER = [
  "Squad Checkout",
  "Squad Catalog",
  "Squad Mobile",
  "Squad Data",
  "Squad Platform",
] as const

export const TEAM_CODES: Record<string, string> = {
  "Squad Checkout": "CHK",
  "Squad Catalog": "CAT",
  "Squad Mobile": "MOB",
  "Squad Data": "DATA",
  "Squad Platform": "PLAT",
}

export const TEAM_COLORS: Record<string, string> = {
  "Squad Checkout": "#00d4ff", // cyan
  "Squad Catalog": "#00ff88", // green
  "Squad Mobile": "#ff006e", // pink
  "Squad Data": "#ffbe0b", // yellow
  "Squad Platform": "#a78bfa", // violet
}

// Neutral ink: the average is an aggregate, not a sixth squad. The old #ffb347
// sat at CVD ΔE 5.2 from the yellow squad, which is why it read as "almost" that squad.
export const AVERAGE_COLOR = "#e2ecf7"
// Label of the aggregate series/row on the flow charts. It is a MEDIAN (owner
// decision 22/07) — kept named AVERAGE_KEY for continuity with the neutral colour.
export const AVERAGE_KEY = "Médiane"

const FALLBACK_PALETTE = [
  "#8b5cf6", "#14b8a6", "#ef4444", "#84cc16", "#06b6d4", "#f97316",
]

/** Short code (CHK/CAT/…) for a full team name; derived for unknown teams. */
export function teamCode(name: string): string {
  if (TEAM_CODES[name]) return TEAM_CODES[name]
  const tail = name.replace(/^(squad|team|équipe)\s*-?\s*/i, "").trim()
  return tail.slice(0, 3).toUpperCase() || name.slice(0, 3).toUpperCase()
}

/** CSS-variable slug for a team, e.g. "Squad Mobile" → "mob". */
export function teamSlug(name: string): string {
  return teamCode(name).toLowerCase().replace(/[^a-z0-9]/g, "")
}

/** Order teams by `order` (default: the demo roster), then any extras alphabetically. */
export function orderTeams(names: string[], order: readonly string[] = TEAM_ORDER): string[] {
  const known = order.filter((t) => names.includes(t))
  const extras = names.filter((t) => !order.includes(t)).sort()
  return [...known, ...extras]
}

export function colorForTeams(names: string[]): Record<string, string> {
  const out: Record<string, string> = {}
  let fb = 0
  for (const name of names) {
    out[name] = TEAM_COLORS[name] ?? FALLBACK_PALETTE[fb++ % FALLBACK_PALETTE.length]
  }
  return out
}
