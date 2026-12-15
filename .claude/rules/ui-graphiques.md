---
paths:
  - "src/components/**"
  - "src/app/globals.css"
  - "src/lib/teams.ts"
  - "src/lib/actions/meta.ts"
---

# Invariants de rendu : couleurs, indicateurs, thème

Sortis de `CLAUDE.md` tels quels : ils ne valent que pour les composants et la feuille de style.

- **Team-agnostic components**: team list/colors/codes arrive via props from `getUiMeta()`; colors are
  `var(--team-<slug>, <fallback>)` so `globals.css` overrides apply. Five demo squads are configured
  in `teams.ts` (CHK/CAT/MOB/DATA/PLAT); in live mode the roster is `JIRA_TEAMS`; adding one means `TEAM_ORDER` + `TEAM_CODES` + `TEAM_COLORS`
  **and** a `--team-<slug>` var in both the light and dark blocks of `globals.css`. Without a
  `TEAM_CODES` entry the code is auto-derived by truncating to 3 chars, which also changes the slug.
- **Team colours ≠ indicator colours**: the neon squad hues are for teams only. Anything that is not a
  team gets its own var — rejection origins (`--rejection-review/testit/testqa/testbu/release`, a single-hue ordinal ramp
  along the pipeline, since an origin is a *phase*), bugs (`--bug-open`/`--bug-closed`, reserved
  status colours, deliberately **not** themed), and the average (`--team-average`, neutral ink: it is
  an aggregate, not a sixth squad). Never hardcode a hex in a component — the old ones were dark-theme
  values and silently ignored the light theme. Before changing any chart colour, run the `dataviz`
  skill's validator against the real surfaces (`#ffffff` light / `#071528` dark); that is how the
  average↔Process clash was confirmed (CVD ΔE 3.6, target ≥ 12) rather than argued about.
- **Theme toggle is live** (`Sidebar` → `ThemeToggle`, footer, next to the language switch): both the
  `:root` (light) and `.dark` blocks in `globals.css` existed before the toggle did — `next-themes`
  was already wired (`ThemeProvider` in the root layout, `defaultTheme="dark"`), just with nothing
  calling `setTheme`. `ThemeToggle` reads `useTheme()` and gates its first paint on a `mounted` flag
  (next-themes only knows the resolved theme client-side via `localStorage`; rendering the icon
  before that hydrates would mismatch SSR). Default stays dark; the choice persists under
  next-themes' own `localStorage` key. `color-scheme` follows the class now (`light` on `html`,
  `dark` on `.dark`) so native inputs/scrollbars theme too, and the body's cyberpunk grid reads a
  `--grid-line` var instead of a hardcoded cyan line, so it stays faint rather than noisy on white.
