/**
 * Demo snapshot: a fake but realistic Jira project, generated in memory.
 *
 * Same shape as the live snapshot (tickets + status transitions + sprints), so
 * every KPI, chart and page runs on it unchanged. Pure and deterministic: the
 * random generator is seeded, so the same `now` always yields the same data.
 *
 * The window is anchored on the calendar (first day of the quarter four quarters
 * before `now`'s), so the data does not drift from one request to the next and
 * the four "previous quarter" chips of the sidebar are always comparable.
 * Anything whose timeline would end after `now` is cut at `now`: that is the
 * work in progress the board shows.
 */

import type { KanbanTicket, StatusTransition } from "@/types/kanban"
import { statusCategory } from "../status-map"
import { buildSprintRegistry, type RawSprint, type SprintInfo } from "../sprints"
import { TEAM_ORDER, teamCode } from "../teams"
import { rollingDataSince } from "../data-since"

export interface DemoSnapshot {
  tickets: KanbanTicket[]
  transitions: StatusTransition[]
  sprints: SprintInfo[]
  dataSince: string
}

export const DEMO_PROJECT_KEY = "DEMO"

const DAY = 86_400_000
const SPRINT_DAYS = 14

/** mulberry32 — tiny seeded PRNG, good enough for fake data. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
type Rand = ReturnType<typeof rng>

const pick = <T,>(r: Rand, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]
const between = (r: Rand, lo: number, hi: number) => lo + r() * (hi - lo)
const iso = (ms: number) => new Date(ms).toISOString()

/** Advance `ms` by `days` working days (weekends skipped), landing in office hours. */
function addWorkingDays(ms: number, days: number, r: Rand): number {
  let d = new Date(ms)
  let left = days
  while (left > 0) {
    const step = Math.min(1, left)
    d = new Date(d.getTime() + step * DAY)
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d = new Date(d.getTime() + DAY)
    left -= step
  }
  d.setUTCHours(8 + Math.floor(r() * 9), Math.floor(r() * 60), 0, 0)
  return d.getTime()
}

/** Start of the demo window — see rollingDataSince. */
export const demoDataSince = (now: Date): string => rollingDataSince(now)

/** First Monday on or after `ms`. */
function mondayOnOrAfter(ms: number): number {
  const d = new Date(ms)
  while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1)
  return d.getTime()
}

// ── Team personalities: what makes the charts differ from one squad to the next.
interface Profile {
  throughput: number // stories per week
  speed: number // multiplier on stage durations (1 = average)
  quality: number // multiplier on rejection probabilities
}
const PROFILES: Profile[] = [
  { throughput: 3.2, speed: 1.0, quality: 1.0 },
  { throughput: 2.4, speed: 1.3, quality: 0.7 },
  { throughput: 3.8, speed: 0.8, quality: 1.5 },
  { throughput: 1.8, speed: 1.1, quality: 0.5 },
  { throughput: 2.8, speed: 0.9, quality: 1.2 },
]

const VERBS = ["Ajouter", "Corriger", "Refondre", "Optimiser", "Afficher", "Exporter", "Sécuriser", "Migrer", "Simplifier", "Tracer"]
const OBJECTS = [
  "le panier", "la page produit", "le tunnel de paiement", "la recherche", "les filtres de catalogue",
  "le compte client", "les notifications push", "le suivi de commande", "les retours produit",
  "le tableau de bord", "l'export CSV", "les favoris", "la fiche magasin", "le programme de fidélité",
  "les codes promo", "la gestion des stocks", "l'authentification", "les avis clients",
]
const BUG_SUBJECTS = [
  "Erreur 500 sur", "Mauvais affichage de", "Lenteur sur", "Doublon dans", "Traduction manquante dans", "Crash au chargement de",
]
const EPIC_THEMES = [
  "Refonte du parcours d'achat", "Application mobile v3", "Nouveau moteur de recherche", "Programme de fidélité",
  "Migration vers le cloud", "Accessibilité RGAA", "Paiement fractionné", "Personnalisation de la home",
  "Observabilité", "Click & collect", "Internationalisation", "Back-office marchand",
]
export const DEMO_AUTHORS = [
  "Camille Martin", "Lucas Bernard", "Léa Dubois", "Hugo Thomas", "Chloé Robert", "Nathan Petit",
  "Manon Richard", "Théo Durand", "Inès Moreau", "Jules Laurent",
]

// Demo workflow: real-looking Jira status names, all known to status-map.ts.
const S = {
  backlog: "Backlog",
  analyse: "Analysing",
  todo: "To Do",
  dev: "In Progress",
  blocked: "Blocked",
  review: "In Review",
  testIT: "Testing IT",
  testQA: "Testing QA",
  owner: "Owner validation",
  rfr: "Ready for release",
  done: "Done",
  canceled: "Canceled",
} as const

interface Draft {
  ticket: KanbanTicket
  steps: { to: string; at: number }[]
}

/** Walk one ticket through the workflow, with blocks and rejections. */
function walk(r: Rand, start: number, p: Profile, kind: "story" | "bug"): { to: string; at: number }[] {
  const steps: { to: string; at: number }[] = []
  let t = start
  const go = (to: string, days: number) => {
    t = addWorkingDays(t, Math.max(0.2, days * p.speed), r)
    steps.push({ to, at: t })
  }
  const reject = (prob: number) => r() < prob * p.quality

  // Backlog wait (the part of lead time that is not cycle time).
  if (r() < 0.03) {
    go(S.canceled, between(r, 2, 30))
    return steps
  }
  // Upstream wait, split like on a real board: Backlog, an optional analysis
  // (stories only), then To Do until a developer picks it up. It is what the
  // Backlog / Analyse / To Do columns of "Temps passé par statut" show.
  if (kind === "bug") {
    go(S.todo, between(r, 0.3, 3))
  } else if (r() < 0.45) {
    go(S.analyse, between(r, 1, 10))
    go(S.todo, between(r, 0.5, 3))
  } else {
    go(S.todo, between(r, 1, 12))
  }
  go(S.dev, kind === "bug" ? between(r, 0.2, 3) : between(r, 1, 10))

  for (let loop = 0; loop < 4; loop++) {
    if (r() < 0.12) {
      go(S.blocked, between(r, 0.5, 3))
      go(S.dev, between(r, 1, 6))
    }
    go(S.review, kind === "bug" ? between(r, 0.5, 1.5) : between(r, 1, 4))
    if (reject(0.1)) { go(S.dev, between(r, 0.3, 1.5)); continue }
    go(S.testIT, between(r, 0.2, 1))
    if (reject(0.09)) { go(S.dev, between(r, 0.5, 2)); continue }
    go(S.testQA, between(r, 0.3, 1.5))
    if (reject(0.07)) { go(S.dev, between(r, 0.5, 2.5)); continue }
    if (kind === "story") {
      go(S.owner, between(r, 0.3, 1.5))
      if (reject(0.05)) { go(S.dev, between(r, 0.5, 4)); continue }
    }
    go(S.rfr, between(r, 0.3, 1.2))
    if (reject(0.02)) { go(S.dev, between(r, 1, 5)); continue }
    go(S.done, between(r, 0.3, 2))
    return steps
  }
  go(S.done, between(r, 0.5, 4))
  return steps
}

export function generateDemoSnapshot(now: Date = new Date()): DemoSnapshot {
  const nowMs = now.getTime()
  const dataSince = demoDataSince(now)
  const startMs = Date.parse(`${dataSince}T00:00:00Z`)
  const teams = [...TEAM_ORDER]

  // ── Sprints: one board per squad, fortnights from the first Monday.
  const rawSprints: RawSprint[] = []
  const sprintsByTeam = new Map<string, RawSprint[]>()
  let sprintId = 100
  teams.forEach((team, ti) => {
    const list: RawSprint[] = []
    // Stagger the boards by a few days so their sprints do not line up exactly.
    let s = mondayOnOrAfter(startMs) + (ti % 2) * 7 * DAY
    let n = 1
    let quarter = -1
    while (s < nowMs + 6 * 7 * DAY) {
      const d = new Date(s)
      const q = Math.floor(d.getUTCMonth() / 3) + 1
      if (q !== quarter) { quarter = q; n = 1 }
      const end = s + SPRINT_DAYS * DAY - DAY
      const state = end < nowMs ? "closed" : s <= nowMs ? "active" : "future"
      const sprint: RawSprint = {
        id: sprintId++,
        name: `${teamCode(team)} ${String(d.getUTCFullYear()).slice(2)}Q${q}.S${n++}`,
        state,
        boardId: ti + 1,
        startDate: iso(s + 9 * 3_600_000),
        endDate: iso(end + 17 * 3_600_000),
        completeDate: state === "closed" ? iso(end + 18 * 3_600_000) : null,
      }
      list.push(sprint)
      rawSprints.push(sprint)
      s += SPRINT_DAYS * DAY
    }
    sprintsByTeam.set(team, list)
  })

  const drafts: Draft[] = []
  let seq = 1
  const nextKey = () => `${DEMO_PROJECT_KEY}-${seq++}`

  teams.forEach((team, ti) => {
    const r = rng(0xc0ffee + ti * 7919)
    const p = PROFILES[ti % PROFILES.length]
    const tag = teamCode(team)

    // ── Epics: roughly one a month per squad.
    const epics: { key: string; created: number }[] = []
    for (let c = startMs + between(r, 0, 20) * DAY; c < nowMs; c += between(r, 22, 40) * DAY) {
      const key = nextKey()
      const created = addWorkingDays(c, 0, r)
      const started = addWorkingDays(created, between(r, 3, 15), r)
      const finished = addWorkingDays(started, between(r, 30, 80) * p.speed, r)
      const steps = [{ to: S.dev, at: started }, { to: S.done, at: finished }]
      epics.push({ key, created })
      drafts.push({
        ticket: base(key, team, "Epic", `[${tag}] ${pick(r, EPIC_THEMES)}`, created, 0, 0, null, r),
        steps,
      })
    }

    // ── Stories, tasks, bugs and defects, created week after week.
    for (let w = startMs; w < nowMs; w += 7 * DAY) {
      const seasonal = 1 + 0.25 * Math.sin((w - startMs) / (DAY * 365) * 2 * Math.PI)
      const counts: [string, number][] = [
        ["Story", p.throughput * seasonal],
        ["Task", 0.6],
        ["Bug", 0.8 * p.quality],
        ["Defect", 0.4 * p.quality],
      ]
      for (const [type, mean] of counts) {
        const n = Math.floor(mean + r())
        for (let i = 0; i < n; i++) {
          const created = addWorkingDays(w, between(r, 0, 4), r)
          if (created > nowMs) continue
          const isBugLike = type === "Bug" || type === "Defect"
          const sp = isBugLike ? pick(r, [1, 1, 2, 3]) : pick(r, [1, 2, 3, 3, 5, 5, 8, 13])
          const epic = !isBugLike && r() < 0.8
            ? [...epics].reverse().find((e) => e.created <= created)?.key ?? null
            : null
          const summary = isBugLike
            ? `[${tag}] ${pick(r, BUG_SUBJECTS)} ${pick(r, OBJECTS)}`
            : `[${tag}] ${pick(r, VERBS)} ${pick(r, OBJECTS)}`
          drafts.push({
            ticket: base(nextKey(), team, type, summary, created, sp, sp * between(r, 0.5, 1.2), epic, r),
            steps: walk(r, created, p, isBugLike ? "bug" : "story"),
          })
        }
      }
    }
  })

  // ── Cut every timeline at `now`, derive the current state and the transitions.
  const tickets: KanbanTicket[] = []
  const transitions: StatusTransition[] = []
  let trId = 1
  for (const [di, { ticket, steps }] of drafts.entries()) {
    const r = rng(0xbeef + di * 31)
    let status: string = S.backlog
    let doneAt: number | null = null
    for (const step of steps) {
      if (step.at > nowMs) break
      transitions.push({
        id: trId++,
        issue_key: ticket.issue_key,
        from_status: status,
        to_status: step.to,
        transition_date: iso(step.at),
        author: pick(r, DEMO_AUTHORS),
      })
      status = step.to
      if ((step.to === S.done || step.to === S.canceled) && doneAt === null) doneAt = step.at
    }
    const firstMove = steps[0]?.at ?? Infinity
    const lastSeen = doneAt ?? nowMs
    // Like Jira: a ticket sits in the sprint it is finished in (or the running
    // one). Some were planned a sprint earlier and spilled over: those also keep
    // the sprint they started in, which is what the spillover KPI counts.
    const board = sprintsByTeam.get(ticket.team) ?? []
    const sprintAt = (ms: number) =>
      board.find((s) => Date.parse(s.startDate!) <= ms && ms <= Date.parse(s.endDate!))
    const sprintIds: number[] = []
    if (!ticket.is_epic && firstMove <= nowMs) {
      const end = sprintAt(lastSeen)
      const start = sprintAt(firstMove)
      if (start && start !== end && r() < 0.35) sprintIds.push(start.id)
      if (end) sprintIds.push(end.id)
    }
    tickets.push({
      ...ticket,
      status,
      status_category: statusCategory(status),
      resolution_date: doneAt === null ? null : iso(doneAt),
      sprint_ids: sprintIds,
    })
  }

  return { tickets, transitions, sprints: [...buildSprintRegistry(rawSprints).values()], dataSince }
}

function base(
  key: string, team: string, type: string, summary: string, created: number,
  sp: number, mandays: number, epic: string | null, r: Rand
): KanbanTicket {
  return {
    issue_key: key,
    project_key: DEMO_PROJECT_KEY,
    team,
    issue_type: type,
    is_bug: type === "Bug" || type === "Defect",
    is_defect: type === "Defect",
    is_epic: type === "Epic",
    summary,
    status: S.backlog,
    status_category: "todo",
    created_date: iso(created),
    resolution_date: null,
    story_points: sp,
    dev_mandays: Math.round(mandays * 10) / 10,
    sprint_ids: [],
    epic_link: epic,
    priority: pick(r, ["Low", "Medium", "Medium", "Medium", "High", "Highest"]),
  }
}

const REJECTION_COMMENTS = [
  "Le cas limite avec un panier vide n'est pas géré, retour en dev.",
  "Les critères d'acceptation 2 et 3 ne sont pas couverts.",
  "Régression constatée sur l'écran voisin après déploiement en recette.",
  "Le libellé ne correspond pas à la maquette validée.",
  "Les tests automatisés échouent sur la branche, à corriger avant de repasser.",
  "Comportement différent entre iOS et Android.",
  "Temps de réponse supérieur à 2 s sur le jeu de données de recette.",
  "Il manque la traduction anglaise.",
]

/** Fake comments around a rejection, deterministic per (ticket, date). */
export function demoRejectionComments(issueKey: string, transitionDate: string) {
  let h = 0
  for (const c of issueKey + transitionDate) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0
  const r = rng(h)
  const at = Date.parse(transitionDate)
  if (Number.isNaN(at)) return []
  const n = 1 + Math.floor(r() * 2)
  const first = Math.floor(r() * REJECTION_COMMENTS.length)
  return Array.from({ length: n }, (_, i) => ({
    author: pick(r, DEMO_AUTHORS),
    created: iso(at - Math.floor(r() * 3_600_000) + i * 600_000),
    body: REJECTION_COMMENTS[(first + i * 3) % REJECTION_COMMENTS.length],
  }))
}
