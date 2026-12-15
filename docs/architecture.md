# Comment l'app marche — architecture expliquée

> Doc de lecture, pas de spec. Objectif : que tu puisses ouvrir n'importe quel fichier du repo et
> savoir **pourquoi il existe** et **qui l'appelle**.
> Les invariants métier (règles de calcul, décisions du owner) sont dans [CLAUDE.md](../CLAUDE.md),
> la connexion à Jira est dans [connexion-jira.md](connexion-jira.md). Ici c'est la **plomberie**.
>
> Toutes les références sont sous la forme `fichier.ts:ligne` — cliquables dans ton éditeur.

---

## 1. La phrase à retenir

L'app ne stocke rien. Elle **rapatrie tout le projet depuis Jira une fois par jour**, garde cette copie
en cache, et **recalcule tous les KPI en mémoire à chaque affichage de page**.

```
Jira REST  ──►  snapshot (gzip, en cache)  ──►  scope  ──►  fonctions KPI pures  ──►  server actions  ──►  pages  ──►  charts
   ~20s            1×/jour (cron)            filtre        aucun I/O               "use server"      RSC      Recharts
```

Il n'y a **pas de base de données** et pas de fallback silencieux. Si Jira tombe, l'app plante avec
un message — c'est volontaire (`src/app/error.tsx`).

**Deux modes, une seule bascule** (`src/lib/data-source/index.ts`, `getMode()`) :

- **live** : les quatre variables `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`, `JIRA_PROJECT_KEY`
  sont présentes → tout ce qui suit (snapshot Jira, cache, cron) ;
- **démo** : il en manque au moins une → le snapshot est **généré en mémoire** par
  `src/lib/mock/generator.ts` (5 squads, sprints, epics, bugs, blocages, rejets), une fois par jour et
  par processus serveur. Même forme de données que le live : les KPI, les pages et les graphiques ne
  savent pas d'où elle vient. Le cron ne fait rien, et le badge du bas de la sidebar affiche
  « Données de démo » au lieu de l'heure du snapshot.

Le générateur est **déterministe** (graine fixe) : la même date donne toujours les mêmes données, et
la fenêtre est calée sur le calendrier (début du trimestre, quatre trimestres en arrière) pour que les
pastilles « trimestre » de la sidebar restent comparables.

---

## 2. Le vocabulaire, avant tout le reste

Ces mots reviennent partout dans le code et dans CLAUDE.md. Si un seul n'est pas clair, la suite ne
le sera pas non plus.

| Terme | Ce que ça veut dire **ici** |
|---|---|
| **Snapshot** | Un gros objet JS : `{ tickets, transitions, sprints, fetchedAt }`. C'est la copie brute de ce que Jira a répondu. Défini en `src/lib/jira/snapshot-codec.ts:11`. |
| **Data Cache** | Le cache serveur de Next.js (`unstable_cache`). Il survit aux requêtes et, sur Vercel, aux redémarrages de lambda. C'est **notre seule persistance**. Une entrée est plafonnée à **2 Mo**. |
| **TTL** (*time to live*) | Durée de vie d'une entrée de cache avant expiration automatique. **On n'en a pas** : `revalidate: false` (`src/lib/jira/index.ts:104`). Volontaire — voir §5.3. |
| **`revalidateTag`** | Fonction Next qui invalide toutes les entrées de cache portant un tag donné. Notre tag : `jira-snapshot`. Appelée uniquement par le cron. |
| **Single-flight** | « un seul vol à la fois » : si trois requêtes arrivent en même temps et que le cache est froid, on ne lance **qu'un** fetch Jira et les trois attendent la même promesse. Implémenté en `src/lib/jira/index.ts:109`. |
| **Server Action** | Fonction annotée `"use server"` : elle s'exécute **sur le serveur**, mais un composant client peut l'appeler comme une fonction normale — Next fabrique le POST HTTP derrière. Nos actions : `src/lib/actions/kpis.ts`. |
| **RSC** (React Server Component) | Composant rendu côté serveur, qui n'envoie **pas** son JS au navigateur. Nos pages (`page.tsx`) en sont. Un composant avec `"use client"` en tête est l'inverse : il embarque son JS (tous les charts Recharts). |
| **Scope** (KPI) | Le sous-ensemble du snapshot que les KPI ont le droit de compter. Une seule définition : `src/lib/data-source/scope.ts:27`. |
| **Bucket** | Une case de l'axe X d'un graphe : `{ label, from, to }`. Une quinzaine de jours, ou un mois. `src/lib/sprints.ts:126`. |
| **Backflow** | Un ticket qui **recule** dans le pipeline (Test QA → In progress). C'est la brique de base du « rejet ». |
| **Watermark / delta sync** | Technique où on ne re-télécharge que ce qui a changé depuis une date de repère. **Pas utilisée ici**, et c'est un choix — voir §11.2. |

---

## 3. Carte du territoire

```mermaid
flowchart TB
    subgraph edge["Bord : chaque requête HTTP"]
        PX["proxy.ts<br/>garde mot de passe"]
    end

    subgraph pages["Pages · React Server Components"]
        L["app/(app)/layout.tsx<br/>sidebar"]
        D["dashboard/page.tsx<br/>onglet Flow"]
        Q["quality/page.tsx<br/>onglet Quality"]
    end

    subgraph actions["Server actions · use server"]
        KA["actions/kpis.ts<br/>getFlowData · getQualityData"]
        MA["actions/meta.ts<br/>getUiMeta"]
    end

    subgraph pure["Logique pure · zéro I/O · testée"]
        KPI["kpi.ts<br/>tous les calculs"]
        PER["period.ts<br/>quelle fenêtre de dates"]
        SPR["sprints.ts<br/>quels buckets"]
        SM["status-map.ts<br/>quel index de pipeline"]
        TM["teams.ts<br/>ordre · codes · couleurs"]
    end

    subgraph ds["Frontière de données"]
        DS["data-source/index.ts"]
        SC["data-source/scope.ts<br/>allow-list équipes · anti-CANCELED"]
    end

    subgraph jira["Couche Jira"]
        JI["jira/index.ts<br/>snapshot + cache + single-flight"]
        JC["jira/client.ts<br/>REST v3 · retry 429 · pagination"]
        JM["jira/mapping.ts<br/>JSON Jira → modèle interne"]
        CFG["jira/config.ts<br/>env validée par zod"]
        CO["jira/snapshot-codec.ts<br/>gzip + base64"]
    end

    CRON["api/cron/refresh<br/>1×/jour 05:00 UTC"]

    PX --> pages
    L --> MA
    D --> KA
    Q --> KA
    KA --> PER & SPR & KPI
    KA --> DS
    MA --> DS
    KPI --> SM
    DS --> SC
    DS --> JI
    JI --> JC & JM & CO & CFG
    CRON -.->|"revalidateTag + réchauffe"| JI
    JC ==>|"HTTPS"| EXT[("Jira Cloud<br/>api.atlassian.com")]
```

**La règle de dépendance** : les flèches ne remontent jamais. `kpi.ts` ne connaît ni Jira, ni React,
ni le cache — il prend des tableaux, il rend des nombres. C'est exactement pour ça qu'il est
testable sans réseau (`src/lib/kpi.test.ts`, 475 lignes).

---

## 4. Couche par couche

### 4.1 Le portier — `src/proxy.ts`

C'est le middleware Next 16 (le fichier s'appelle `proxy.ts` dans cette version, pas
`middleware.ts`). Il tourne **avant** chaque page.

```ts
// src/proxy.ts:11
const PUBLIC_PREFIXES = ["/login", "/api/auth", "/api/cron"]
```

Le mécanisme, en trois temps :

1. `/login`, `/api/auth` et `/api/cron` passent sans contrôle — sinon tu ne pourrais jamais te
   connecter, et le cron de Vercel se ferait rediriger vers une page HTML.
2. Si `APP_PASSWORD` n'est pas défini → **l'app est ouverte** (`src/proxy.ts:17`). Pratique en dev
   local, à ne pas oublier en prod.
3. Sinon on compare le cookie `km_session` au token attendu, en **temps constant**
   (`safeEqual`, `src/lib/auth.ts:21`).

Le token n'est pas le mot de passe : c'est `SHA-256("kanban-maister::" + password)`
(`src/lib/auth.ts:7`). Pourquoi Web Crypto et pas `node:crypto` ? Parce que le middleware peut
tourner sur le runtime *edge*, où les modules Node ne sont pas disponibles.

Le cookie est posé par `POST /api/auth` (`src/app/api/auth/route.ts:21`) : `httpOnly` (le JS de la
page ne peut pas le lire → pas de vol par XSS), `sameSite: lax`, 30 jours.

> ⚠️ Cette auth protège l'accès, pas les identités : **un seul mot de passe partagé**, pas de
> notion d'utilisateur. C'est assumé pour un dashboard interne, mais ça veut dire zéro traçabilité.

### 4.2 La config — `src/lib/jira/config.ts`

Toutes les variables d'env passent par un schéma **zod** (`config.ts:16`). Deux bénéfices :
un typage réel (`JiraConfig` est inféré du schéma) et un plantage immédiat au démarrage si une
variable manque, plutôt qu'un `undefined` qui se propage jusqu'à un graphe vide.

La config est mémoïsée dans `cachedConfig` (`config.ts:58`) : parsée une fois par process.

**Le piège documenté qui coûte une journée** : `JIRA_BASE_URL` doit être la *gateway* Atlassian
(`https://api.atlassian.com/ex/jira/<cloudId>`), pas `https://<org>.atlassian.net`. Le token
de service est un token *scoped* (à portée restreinte) ; sur l'URL du site, Jira ne renvoie pas 401 mais
**`200 {"issues": []}`** — une réponse valide, vide. C'est pour ça que `fetchSnapshot` **throw sur 0
issue** (`src/lib/jira/index.ts:61`) : c'est le seul signal de « mauvais identifiants » qu'on ait.

### 4.3 Le client REST — `src/lib/jira/client.ts`

Un wrapper `fetch` de 200 lignes, sans dépendance. Ce qu'il gère :

- **Auth Basic** : `base64(email:token)` (`client.ts:45`).
- **Timeout 30 s** par appel via `AbortSignal.timeout` (`client.ts:52`).
- **Retry sur 429** (rate limit) : jusqu'à 3 fois, en respectant le header `Retry-After`, sinon
  backoff exponentiel `2^attempt` secondes (`client.ts:61`). Un 500 ou un 404, lui, **n'est pas**
  retenté : on throw tout de suite.
- **Pagination par curseur** : `/rest/api/3/search/jql` renvoie un `nextPageToken` qu'on repasse
  jusqu'à épuisement, avec un garde-fou `maxIssues` à 5000 (`client.ts:85`).

Le point le plus subtil : **les changelogs**.

```ts
// client.ts:142 — bulkFetchStatusChangelogs
```

On veut l'historique **complet** des changements de statut. `expand=changelog` sur la recherche
plafonne à ~40 entrées par ticket → historique tronqué → transitions manquantes → KPI faux.
Donc on tape `/rest/api/3/changelog/bulkfetch`, qui accepte **1000 tickets par appel** et filtre sur
`fieldIds: ["status"]`. Et si l'instance ne connaît pas cet endpoint (404), on retombe sur un appel
changelog **par ticket** (`client.ts:174`) — lent, mais correct.

### 4.4 La traduction — `src/lib/jira/mapping.ts`

Le JSON Jira est hostile : les champs custom sont des `customfield_100xx`, la même donnée arrive
tantôt en objet, tantôt en tableau, tantôt en chaîne. `mapping.ts` normalise :

- `extractTeam` (`mapping.ts:23`) essaie `name` → `title` → `value`, gère le cas tableau, et
  retombe sur `"Unknown"`. Ce `"Unknown"` est important : c'est lui que le scope éliminera.
- `extractSprints` (`mapping.ts:36`) transforme le champ sprint en `RawSprint[]`.
- `adfToPlainText` (`mapping.ts:57`) aplatit l'**ADF** (Atlassian Document Format — l'arbre JSON
  des commentaires riches) en texte brut, récursivement.
- `mapChangelogToTransitions` (`mapping.ts:110`) **trie par date** puis ne garde que
  `item.field === "status"`. Chaque transition retenue devient
  `{ from_status, to_status, transition_date, author }`.

Résultat : deux types, et deux seulement, alimentent toute la suite — `KanbanTicket` et
`StatusTransition` (`src/types/kanban.ts:3` et `:23`).

> Note honnête : trois champs du modèle sont **portés mais jamais lus** par un KPI —
> `dev_mandays`, `priority`, `epic_link`. Vérifié par grep : ils n'apparaissent que dans
> `types/kanban.ts` et `mapping.ts`. Ils coûtent de la place dans le snapshot gzippé (le plafond de
> 2 Mo n'est pas loin) ; si un jour ça serre, c'est le premier endroit où couper.

### 4.5 Le cœur : snapshot, cache, single-flight — `src/lib/jira/index.ts`

Trois fonctions empilées. C'est **le** point à comprendre.

```mermaid
flowchart TB
    A["getJiraData()<br/>index.ts:109"] --> B{"un fetch<br/>déjà en vol ?"}
    B -->|oui| C["on rend la MÊME promesse<br/>= single-flight"]
    B -->|non| D["cachedSnapshot()<br/>index.ts:100"]
    D --> E{"entrée Data Cache<br/>tag jira-snapshot ?"}
    E -->|hit| F["decodeSnapshot<br/>gunzip + JSON.parse<br/>≈ quelques ms"]
    E -->|miss| G["fetchSnapshot()<br/>index.ts:43"]
    G --> H["searchAllIssues<br/>~2000 issues, paginé"]
    H --> I{"0 issue ?"}
    I -->|oui| J["THROW<br/>identifiants invalides"]
    I -->|non| K["bulkFetchStatusChangelogs"]
    K --> L["mapIssueToTicket ×N<br/>mapChangelogToTransitions ×N"]
    L --> M["buildSprintRegistry<br/>dédoublonne par id"]
    M --> N["encodeSnapshot<br/>gzip + base64 → écrit en cache"]
    N --> F
    F --> O["snapshot en mémoire"]
```

**Le JQL** (`index.ts:35`) :

```
project = "PROJ"
AND (issuetype in (Story, Task, Bug, Defect, Epic)
     AND (created >= "2026-01-01" OR resolved >= "2026-01-01"))
ORDER BY created ASC
```

Le `OR resolved >=` a une conséquence qu'on retrouve partout : un ticket **créé en 2025** mais
**résolu en 2026** est légitimement dans le snapshot. Donc « il y a des lignes avant `dataSince` »
ne veut pas dire « la période est couverte ». C'est exactement ce que `pastIsComparable` protège
(§4.9).

**Le gzip** (`snapshot-codec.ts:18`) : le snapshot brut fait ~3 Mo de JSON, l'entrée Data Cache est
plafonnée à 2 Mo. Au-delà, l'écriture **échoue en silence** — rien n'est mis en cache, et chaque
requête repaie les 20 s de fetch. `gzipSync` + base64 le ramène à quelques centaines de Ko.

**Le single-flight** (`index.ts:109`) : `c.inflight` est stocké sur `globalThis`, donc partagé par
toutes les requêtes du même process Node. Le `.finally()` remet à `null` — succès **comme** échec,
sinon une erreur transitoire serait servie en boucle à tout le monde.

### 4.6 Le cron — `src/app/api/cron/refresh/route.ts` + `vercel.json`

```json
{ "crons": [{ "path": "/api/cron/refresh", "schedule": "0 5 * * *" }] }
```

Tous les jours à 05:00 UTC, Vercel appelle la route avec `Authorization: Bearer <CRON_SECRET>`. La
route (`route.ts:17`) fait deux choses dans cet ordre :

1. `revalidateTag("jira-snapshot", "max")` — jette l'entrée en cache.
2. `getJiraData()` — la **réchauffe** immédiatement.

**Pourquoi c'est le seul écrivain du cache.** L'entrée a `revalidate: false` : pas de TTL. Si on
mettait un TTL de, disons, 1 h, alors toutes les heures la **première requête de page** tomberait
sur un cache vide et paierait les ~20 s de fetch Jira. Toute la journée, pour un utilisateur au
hasard. Le cron existe précisément pour que ce coût soit payé par une machine, la nuit.

**Le prix de ce choix** : un cron qui échoue en silence sert des données périmées indéfiniment.
D'où deux garde-fous : la route renvoie **500** en cas d'échec (`route.ts:28`) — un échec bruyant —
et le badge « Live Jira Data » en bas de la sidebar affiche l'heure du snapshot
(`components/layout/freshness-badge.tsx`, alimenté par `getFetchedAt()` dans le layout). Ce badge
est **le seul signal à l'écran** que les données ont cessé de bouger. Ne le débranche pas.

Détail d'implémentation qui n'est pas une coquetterie : `formatFetchedAt` (`src/lib/freshness.ts:13`)
formate la date **côté serveur**, en timezone `Europe/Paris` explicite. Si le badge (composant
client) formatait lui-même, le serveur rendrait de l'UTC et le navigateur de l'heure locale → texte
différent entre SSR et hydratation → **erreur d'hydratation** React.

### 4.7 La frontière — `src/lib/data-source/`

Une seule source (live), exposée derrière une interface (`data-source/types.ts`). Son vrai boulot
est en `scope.ts` :

```ts
// scope.ts:27
export function isInKpiScope(t: KanbanTicket): boolean {
  return isAllowedTeam(t.team) && !isCanceled(t.status)
}
```

Deux filtres, une seule fois, pour **tous** les KPI :

- **Allow-list d'équipes.** Le champ Team d'Atlassian est *org-wide* : un ticket du projet peut porter
  l'équipe d'un autre département (`Other Dept - CDC`) ou rien du tout (`Unknown`). On ne garde que
  les 5 squads de `TEAM_ORDER` (`teams.ts:4`), comparées *trimmées et insensibles à la casse* — pour
  qu'une majuscule qui bouge côté Jira ne fasse pas disparaître une vraie équipe.
- **Anti-annulé.** Un ticket `CANCELED` garde son index Done (il *est* terminal, et la logique de
  date de Done en dépend), mais il n'a jamais été livré → il ne doit peser ni sur le lead time, ni
  sur les epics, ni sur le taux First Time Right.

`scopeSnapshot` (`scope.ts:32`) supprime aussi **les transitions devenues orphelines** : garder les
transitions d'un ticket qu'on a jeté ferait remonter ses rejets dans les compteurs.

> Pourquoi filtrer **ici** et pas dans `fetchSnapshot` ? Parce que le snapshot est la copie brute de
> la réponse Jira, et que son « throw si 0 issue » est le détecteur d'identifiants cassés. Filtrer en
> amont mélangerait « Jira ne répond pas » et « aucun ticket ne concerne mes équipes ».

Effet de bord utile : `getTeams()` et `getTeamColors()` dérivent du snapshot **scopé**
(`data-source/index.ts:20`), donc une équipe hors liste disparaît de la légende et de tous les
graphes d'un coup.

### 4.8 Les deux référentiels partagés

**`status-map.ts` — l'échelle du pipeline.** Un statut Jira ne vaut rien en soi ; ce qui compte,
c'est sa **position**.

```
0 Backlog → 1 In Progress → 2 Review → 3 IT Testing → 4 QA Testing
          → 5 Business Testing → 6 Ready for Release → 7 Done
```

`STATUS_INDEX` (`status-map.ts:31`) est la table d'alias : ~50 noms réels (deux workflows —
un projet migré vers un nouveau schéma de statuts le **2026-06-10**, en un seul batch) pointent vers
ces 8 index. Tout le reste en découle : `statusCategory`, `isTerminalDone`, la détection de rejet.

**Le danger structurel** : un statut absent de la table score `-1`, et `calcBackflow` **jette
silencieusement** sa transition (`kpi.ts:548`). Pas d'erreur, juste des rejets qui s'évaporent.
C'est comme ça que `TESTING_IT` (orthographe avec underscore) est passé inaperçu jusqu'à l'audit du
22/07. Le garde-fou est un `console.warn` une fois par nom (`kpi.ts:496`) — mémoïsé **par instance
serveur**, donc une lambda chaude garde le mémo entre les requêtes : *l'absence de warning dans une
fenêtre de logs ne prouve rien.*

**`sprints.ts` — l'axe des graphes.** Contre-intuitif mais central : **les noms de sprints ne
peuvent pas servir d'axe**. 7 conventions de nommage sur 6 boards, deux cadences (quinzaine, et
hebdo sur un board), des coquilles réelles (`26.Q1 - S4- Store Service`), des noms sans numéro de
sprint (`Mobile - 26Q1.W04`) — et surtout les « S1 » de deux boards ne couvrent pas les mêmes
dates.

Donc l'axe est un **calendrier** :

```mermaid
flowchart LR
    Q["Trimestre<br/>ex. 2026 Q2"] --> A["quarterAnchor<br/>1er LUNDI du trimestre<br/>sprints.ts:120"]
    A --> B["quarterBuckets<br/>découpe en quinzaines<br/>labels 26.Q2-S1, S2, …"]
    B --> C["sprintBucket<br/>chaque sprint tombe dans la case<br/>qu'il CHEVAUCHE LE PLUS"]
    C --> D["bucketsOfSprints<br/>cases distinctes, triées"]
    E["?axis=date · défaut"] --> F["calendarBuckets<br/>quinzaines calendaires<br/>labels dd/MM"]
```

Deux détails qui ont chacun corrigé un bug :

- L'ancrage sur le **premier lundi** : tous les boards démarrent le lundi. Ancrer sur le 1er
  janvier (un jeudi en 2026) décalait tout le calendrier d'une demi-case.
- Les buckets **pavent le calendrier exactement une fois** : le dernier d'un trimestre est coupé à
  l'ancre du suivant (`sprints.ts:147`). Un chevauchement laisserait `calcEpicsCumulative` compter
  la même epic une fois par board parallèle — ce que faisaient les anciennes fenêtres par sprint.

Conséquence à assumer : le label est une **position dans le trimestre**, pas le numéro du board. Le
« S7 » de Sales commence 10 jours trop tôt et atterrit dans `26.Q2-S6`.

### 4.9 La période — `src/lib/period.ts`

`resolvePeriod(params, registry)` (`period.ts:139`) est le **résolveur unique**. Il prend l'URL et
rend :

```ts
{ preset, usesSprintLogic, sprintIds[], from, to, prev? }
```

- **presets sprint/trimestre/année** → un *scope de sprints* (pour vélocité/spillover) **plus** une
  fenêtre de dates (pour tout le reste).
- **date picker custom** → fenêtre pure, aucune logique sprint (`period.ts:146`).

Trois subtilités qui expliquent des lignes bizarres :

1. **Clamp au jour même** (`period.ts:234`). Une période en cours ne doit pas déborder dans le
   futur — ni la fenêtre (« année en cours » annonçait 12 mois sur 6 mois de données) ni le scope
   de sprints (un sprint pas encore démarré vaut 0 SP et tire la vélocité vers le bas). Le picker
   custom, lui, n'est **jamais** clampé : un choix explicite gagne.
2. **`prev` calendaire** (`period.ts:42`). Pour les presets trimestre/année, la comparaison est le
   **trimestre calendaire précédent**, pas une tranche de même durée. La tranche démarrait un jour
   avant Q1 (2025-12-31), échouait le test `>= dataSince`, et Q2 n'avait aucun cadre de comparaison.
   Pour sprint/custom, `kpis.ts` retombe sur `pastWindow()` (durée équivalente).
3. **`getPreviousSprints`** (`sprints.ts:83`) est ancré sur le sprint qui tourne **maintenant**, pas
   sur « le dernier sprint clos ». Un board peut dormir depuis un an ; s'ancrer dessus
   faisait couvrir 13 mois à `windowOfSprints`.

Et `periodSubLabels` (`period.ts:96`) fabrique les puces de la sidebar : 4 trimestres + année +
2 sprints, chacune avec label / valeur mono / plage `dd/MM`. Une puce dont la fenêtre démarre avant
`dataSince` revient `disabled` — sélection bloquée, plutôt qu'un faux 0 affiché.

### 4.10 Les calculs — `src/lib/kpi.ts`

608 lignes de fonctions **pures** : elles prennent `(tickets, transitions, …)` et rendent des
nombres. Aucun `fetch`, aucun `import` React. C'est pour ça qu'on peut les tester sans mock réseau.

Deux primitives dont dépend presque tout :

```ts
groupTransitions(transitions)  // kpi.ts:25 — Map<issue_key, transitions[] triées par date>
firstDoneDate(group)           // kpi.ts:44 — la 1re VRAIE entrée en Done
```

`firstDoneDate` ignore les transitions qui **partent déjà d'un statut terminal** (`Done→Done`,
`Closed→Done`). Pourquoi : la migration du 2026-06-10 a re-tamponné 38 epics en un batch. En
lisant la `resolution_date` brute, toutes ces epics se seraient empilées sur cette seule journée —
et une équipe n'ayant fermé aucune epic du trimestre voyait quand même sa courbe monter.

| KPI | Fonction | Définition exacte |
|---|---|---|
| Lead time | `calcLeadTime` `:63` | création → 1er vrai Done, **médiane**, en jours ouvrés |
| Cycle time | `calcCycleTime` `:78` | 1re entrée en catégorie *in_progress* → 1er Done, **médiane** |
| Vélocité / Spillover | `calcSprintMetrics` `:107` | par sprint, en **story points**, en **moyenne** |
| Epics cumulées | `calcEpicsCumulative` `:150` | cumul par bucket, clé = `firstDoneDate`, garde `isTerminalDone` |
| Bugs créés | `calcBugsCreated` `:182` | par `created_date` dans la fenêtre — jamais par sprint |
| Bugs ouverts/fermés | `calcBugsOpenClosed` `:205` | par bucket, avec un prédicat `match` injecté |
| Temps par statut | `calcLeadTimeInStatus` `:373` | médiane du temps **total** par colonne, cohorte = tickets Done |
| Tendance lead/cycle | `calcDurationSeries` `:447` | un point par bucket, une ligne par équipe + `Médiane` |
| First Time Right + rejets | `calcBackflow` `:511` | voir ci-dessous |

**Médiane vs moyenne** (`median`, `kpi.ts:603`) : lead, cycle et résolution de bug sont des
**médianes** — moins sensibles à la longue traîne de tickets aberrants. Vélocité et spillover
restent des moyennes. Point important : la médiane est toujours prise sur la **distribution brute
par ticket**, jamais sur des sous-totaux déjà agrégés. Et une médiane **n'est pas additive** :
`median(a) + median(b) ≠ median(a+b)`. C'est pour ça que sur le graphe « temps par statut » les
colonnes ne somment plus exactement au dernier point — l'écart porte cette non-additivité **plus**
le temps hors-flux.

**Comment un rejet est détecté** (`calcBackflow`, `kpi.ts:540`) :

```mermaid
flowchart TB
    T["transition<br/>from → to"] --> A{"from == to ?"} -->|oui| X["ignorée"]
    A -->|non| B{"index inconnu<br/>-1 ?"}
    B -->|oui| W["console.warn 1× · ignorée<br/>← le trou silencieux"]
    B -->|non| C{"index_to >= index_from ?"}
    C -->|oui| X2["progression, pas un rejet"]
    C -->|non| D{"index_from < 2 ?"}
    D -->|oui| X3["retour depuis In Progress/Backlog<br/>= replanification, pas un rejet"]
    D -->|non| E{"from == 'Resolved' ?"}
    E -->|oui| X4["ignoré : chemin legacy normal<br/>Resolved→Testing_BU"]
    E -->|non| F["REJET<br/>catégorie = rejectionCategory index_from"]
    F --> G["+1 global · +1 équipe · +1 détail ticket"]
```

Le seuil « Review ou après » (index ≥ 2) est un **choix** : un retour depuis In Progress est de la
replanification, pas un rejet de relecteur. Le baisser déplacerait mécaniquement le FTR — à
signaler avant de le faire.

**L'invariant qui garantit que les chiffres se recoupent** : *un rejet = un événement de backflow,
partout*. Le donut des origines, les barres empilées par équipe et les badges du détail comptent
tous des **événements**, pas des tickets. Un ticket rejeté deux fois compte deux fois. Somme des
badges d'une équipe = ses segments de barre ; somme sur les équipes = le donut.

### 4.11 L'assemblage — `src/lib/actions/kpis.ts`

Les server actions sont **fines** par construction : elles récupèrent, choisissent la fenêtre et
les buckets, appellent `kpi.ts`, arrondissent. Pas de logique métier ici — sinon elle deviendrait
intestable.

Le morceau qui mérite d'être lu deux fois :

```ts
// kpis.ts:38
function pastIsComparable(past, dataSince) { return past.from >= dataSince }
```

Le test **n'est pas** « la cohorte précédente est non vide ». Rappel du §4.5 : le JQL charge
`created >= dataSince OR resolved >= dataSince`, donc une fenêtre antérieure attrape quand même des
traînards — une **poignée de tickets contre un millier**. Assez pour passer un `length > 0`, très loin
d'être une tendance. Et une cohorte vide fait répondre **0** à `calcLeadTime`, que la carte affichait
comme un vrai delta. D'où le type `number | null` sur tous les `*Past` : `null` = « pas de période
précédente », jamais un vrai 0. **Le cadre coloré de la carte *est* la comparaison** : pas de
comparaison → pas de cadre.

Le choix des buckets, résumé :

| Contexte | Fonction | Résultat |
|---|---|---|
| Epics / bugs, `?axis=date` (**défaut**) | `calendarBuckets` | quinzaines calendaires, labels `dd/MM` |
| Epics / bugs, `?axis=sprint` | `bucketsOfSprints` | quinzaines de trimestre, labels `26.Q2-S5` |
| Tendances, fenêtre ≤ ~1 trimestre | `trendBuckets` `:95` | quinzaines (selon l'axe) |
| Tendances, fenêtre > 92 jours | `trendBuckets` `:96` | **mois** (`MMM yy`) |

Note de lecture du code : le défaut étant *date*, les tests portent sur `params.axis === "sprint"`,
jamais sur `=== "date"` (`kpis.ts:173`). Un paramètre absent veut dire « date ».

### 4.12 L'affichage — pages, RSC et composants clients

```mermaid
sequenceDiagram
    participant N as Navigateur
    participant P as proxy.ts
    participant L as layout (app)
    participant PG as dashboard/page.tsx
    participant A as getFlowData · server action
    participant DS as data-source
    participant C as Data Cache
    participant J as Jira

    N->>P: GET /dashboard?period=quarter:2026-2
    P->>P: cookie km_session valide ?
    P->>L: OK
    par en parallèle
        L->>DS: getSprints · getFetchedAt · getDataSince
    and
        PG->>A: getFlowData({period, from, to, axis})
    end
    A->>DS: getTickets · getTransitions · getSprints · getTeams
    DS->>C: unstable_cache "jira-snapshot"
    alt cache chaud (cas normal)
        C-->>DS: base64 gzip → gunzip → snapshot
    else cache froid
        C->>J: search + changelogs · ~20 s
        J-->>C: issues + histories
        C-->>DS: snapshot (et on l'écrit en cache)
    end
    DS-->>A: snapshot SCOPÉ
    A->>A: resolvePeriod · buckets · calculs kpi.ts
    A-->>PG: FlowData
    PG-->>N: HTML + payload RSC
    Note over N: les charts s'hydratent<br/>Recharts est un composant client
```

Répartition serveur/client, et pourquoi :

- **Serveur (RSC)** : `layout.tsx`, `dashboard/page.tsx`, `quality/page.tsx`. Elles sont en
  `export const dynamic = "force-dynamic"` — normal, elles dépendent de `searchParams`.
- **Client (`"use client"`)** : tous les charts Recharts, la sidebar (elle lit `useSearchParams`),
  les toggles thème/langue, le détail des rejets.

Les composants clients sont **agnostiques des équipes** : la liste, les couleurs et les codes
arrivent en **props** depuis `getUiMeta()` (`actions/meta.ts:17`). Les couleurs sont écrites
`var(--team-<slug>, <fallback>)`, donc un override dans `globals.css` s'applique sans toucher au JS.

Deux pièges de frontière déjà payés :

1. **La période vit dans l'URL.** Un `href="/quality"` nu la perdait et la page cible retombait sur
   le défaut. `SidebarNav` recopie donc la query courante sur chaque lien
   (`components/layout/sidebar-nav.tsx:33`).
2. **Le seul appel client → serveur en cours de session** est `getRejectionComments`, déclenché
   quand tu déplies une ligne de rejet (`quality-rejections-detail.tsx:138`). Les commentaires ne
   sont **pas** dans le snapshot : ils sont récupérés à la demande, avec un cache mémoire de 60 s
   (`jira/index.ts:128`) — pas le Data Cache, une simple `Map` sur `globalThis`. Les appels partent
   en `Promise.all` : en séquentiel, un ticket à 5 rejets attendait 5 allers-retours Jira à la file.

---

## 5. Le cycle de vie complet, en une image

```mermaid
flowchart LR
    subgraph nuit["05:00 UTC · une fois par jour"]
        C1["cron Vercel"] --> C2["revalidateTag"] --> C3["fetch Jira ~20 s"] --> C4["gzip → Data Cache"]
    end
    subgraph jour["à chaque affichage de page"]
        R1["requête"] --> R2["gunzip snapshot<br/>quelques ms"] --> R3["scope"] --> R4["resolvePeriod"] --> R5["buckets"] --> R6["kpi.ts en mémoire"] --> R7["HTML + charts"]
    end
    C4 -.->|"alimente"| R2
```

Ce que ça implique concrètement :

- Les KPI sont **recalculés intégralement à chaque requête**. Ce n'est pas un oubli d'optimisation :
  sur ~2000 tickets, c'est de l'ordre de la dizaine de millisecondes, et ça évite un deuxième niveau
  de cache à invalider (donc à faire mentir).
- Changer de période ou d'axe **ne retouche jamais Jira** : même snapshot, autres fenêtres.
- La fraîcheur maximale des données est de **24 h**. Si quelqu'un demande du temps réel, la réponse
  n'est pas « on baisse le TTL » — c'est le §4.6.

---

## 6. Recettes : « je veux ajouter… »

| Ce que tu veux | Ce que tu touches |
|---|---|
| **Un statut Jira nouveau** | `STATUS_INDEX` dans `status-map.ts:31`, **uniquement**. Sans ça il score `-1` et ses rejets disparaissent sans erreur. |
| **Une équipe** | `TEAM_ORDER` + `TEAM_CODES` + `TEAM_COLORS` (`teams.ts`) **et** une var `--team-<slug>` dans les blocs clair **et** sombre de `globals.css`. Sans entrée `TEAM_CODES`, le code est tronqué à 3 lettres — et le slug change avec. |
| **Une catégorie de rejet** | `REJECTION_CATEGORIES` + `emptyRejectionRecord` + `rejectionCategory` (`status-map.ts:113`), puis les 3 consommateurs qui itèrent la constante : `QualityReasonsChart`, `QualityTeamBreakdown`, `QualityRejectionsDetail`. Plus la rampe `--rejection-*`. |
| **Un KPI** | Fonction **pure** dans `kpi.ts` + son test **écrit d'abord** (`kpi.test.ts`), puis un appel fin dans `actions/kpis.ts`, puis un composant. Jamais de calcul dans l'action ni dans le composant. |
| **Une chaîne d'UI** | `t()` avec une `TranslationKey`, EN **et** FR ajoutés ensemble (`i18n/translations.ts`). |
| **Un champ Jira** | La liste `fields` de `fetchSnapshot` (`jira/index.ts:45`), un ID par défaut dans `config.ts`, l'extraction dans `mapping.ts`, le champ dans `types/kanban.ts`. Et pense au plafond de 2 Mo. |

---

## 7. Ce qui n'existe pas, et pourquoi

- **Pas de base de données.** Seule persistance : le Data Cache. Un miss = un refetch. Ne réintroduis
  ni fichier ni DB.
- **Pas de sync incrémentale** (`updated >= watermark`). Une sync delta a besoin d'un stockage
  durable où fusionner *et* où garder le repère. Le Data Cache est évinçable et vidé à chaque
  déploiement : la sync delta y dégénérerait silencieusement en sync complète, sans rien apporter
  que l'utilisateur puisse ressentir.
- **Pas de TTL.** Voir §4.6.
- **Pas de fallback silencieux.** Jira échoue → on throw → `src/app/error.tsx` affiche ; le détail
  reste dans les logs serveur.
- **Pas de mode démo.** Le seul chemin de données est le vrai Jira.

---

## 8. Points à surveiller — dette et écarts constatés

Constatés en lisant le code pour cette doc, à prendre comme des signalements, pas comme des tâches
validées :

1. **`calcTimeInStatus` (`kpi.ts:270`) n'est plus rendu nulle part.** Le graphe Flow utilise son
   jumeau `calcLeadTimeInStatus` (`kpis.ts:206`). La fonction reste définie et testée. À garder si
   on prévoit de réafficher la variante « départ au premier in-progress », à supprimer sinon.
2. **CLAUDE.md se contredit sur l'axe du graphe « Temps de traversée ».** Un paragraphe annonce
   **7 points**, un autre **11**. Le code fait foi : `LEAD_STATUS_COLUMNS` a 10 colonnes
   (`kpi.ts:337`) + le point final `Lead time` = **11**.
3. **`dev_mandays`, `priority`, `epic_link` sont chargés et mappés mais lus par aucun KPI**
   (vérifié par grep). Ils gonflent le snapshot pour rien tant que personne ne les consomme.
4. **`src/app/page.tsx` porte le commentaire « Demo mode — no login required »** alors que le mode
   démo n'existe plus et que le proxy garde bien cette route. Le code est correct (un simple
   `redirect("/dashboard")`), c'est le commentaire qui ment.
5. **Le `console.warn` des statuts non mappés est mémoïsé par instance** : sur une lambda chaude, ne
   pas le voir dans les logs ne prouve pas qu'il n'y a rien à mapper.

---

## 9. Pour aller vérifier toi-même

```bash
npm run dev                       # http://localhost:3001
npm test                          # toutes les suites Vitest
npx vitest run src/lib/kpi.test.ts # un seul fichier
npx vitest run -t "calcLeadTime"   # un seul test par nom
npx tsc --noEmit                  # typecheck
npm run lint
```

Les 7 suites de tests portent exactement sur la couche pure : `kpi`, `period`, `sprints`,
`status-map`, `scope`, `freshness`, `snapshot-codec`. Rien d'autre n'est testable sans réseau — et
c'est le but du découpage.

---

## Annexe — arborescence annotée

Sortie telle quelle de `CLAUDE.md` : pour chaque dossier et fichier, son rôle. La carte en diagramme est la section 3 ci-dessus.

```
src/
  proxy.ts                 — Next 16 middleware: password gate (redirects to /login)
  app/
    layout.tsx             — root: providers only (no chrome), so /login is standalone
    login/page.tsx         — password form → POST /api/auth (sets httpOnly cookie);
                             cyberpunk look
    api/auth/route.ts      — verify APP_PASSWORD, set/clear km_session cookie
    api/cron/refresh/route.ts — daily Vercel cron: revalidateTag + warm the snapshot
    (app)/
      layout.tsx           — sidebar + main; fetches teams, period sub-labels, snapshot time
      dashboard/page.tsx   — Flow tab (getFlowData)
      quality/page.tsx     — Quality tab (getQualityData)
  lib/
    jira/                  — Jira Cloud client
      config.ts            — zod env (JIRA_TEAM/SPRINT/STORY_POINTS/EPIC_LINK fields, bug types,
                             dataSince = the "data is complete from" boundary)
      client.ts            — fetch wrapper (Basic auth, 429 retry, JQL/changelog pagination)
      mapping.ts           — issue → KanbanTicket (extractTeam, extractSprints, statusCategory),
                             changelog → StatusTransition
      index.ts             — buildJql, fetchSnapshot, unstable_cache wrapper (tag jira-snapshot),
                             in-memory single-flight, comments cache. Exports getJiraData().
      snapshot-codec.ts    — gzip+base64 the snapshot so it fits the 2MB Data Cache entry limit
    data-source/           — single live source: getTickets/getTransitions/getSprints/getTeams/
                             getTeamColors/getRejectionComments/getFetchedAt
      scope.ts             — ★ isInKpiScope(): drops Unknown-team + cancelled work, and the
                             transitions they orphan. One definition of scope for every KPI
    freshness.ts           — formatFetchedAt(): snapshot time, formatted server-side in a fixed
                             timezone (the badge is a client component → no hydration mismatch)
    status-map.ts          — ★ canonical pipeline + real-world status aliases + rejection-origin table
    sprints.ts             — parse sprint names → year/quarter; registry; active/previous sprints;
                             ★ canonical fortnight buckets (quarterBuckets/sprintBucket) = the chart axis
    period.ts              — resolvePeriod(params, registry) → sprint scope OR date range;
                             periodSubLabels() for the sidebar
    teams.ts               — team order, codes (CR/DMA/MS/PR/TECH), colors, slugs
    kpi.ts                 — ★ pure KPI calcs (no I/O): lead/cycle time (MEDIAN), sprint velocity/spillover,
                             epics cumulative, bugs/defects created/resolution/open-vs-closed, backflow/FTR,
                             time-per-status (11-stage, Stories), calcDurationSeries (lead/cycle trend), median()
    actions/
      kpis.ts              — "use server": getFlowData / getQualityData aggregate over a resolved
                             period; getRejectionComments passthrough
      meta.ts              — getUiMeta(): { teams, teamColors, teamCodes, averageColor }
    i18n/                  — EN/FR dictionaries (TranslationKey = keyof translations.en) + useLanguage
  types/kanban.ts          — KanbanTicket (team, sprint_ids, story_points, status_category, is_bug,
                             is_epic, epic_link), StatusTransition, BackflowKPIs (by team)
  components/dashboard/    — Recharts charts + metric cards (client)
```
