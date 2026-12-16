# Connecter le dashboard à l'API Jira

> L'app n'a pas de base de données : elle lit Jira directement et garde une copie en cache.
> Les pièges notés ici ont tous coûté du temps au moins une fois.

Sans configuration, l'app tourne en **mode démo** (données générées). Elle passe en **mode live** dès
que les quatre variables obligatoires sont présentes côté serveur. Rien d'autre à activer : la bascule
est faite par `getMode()` dans `src/lib/data-source/index.ts`.

## 1. Ce qu'il faut côté Jira

- Un **site Jira Cloud** (`https://<site>.atlassian.net`) et la **clé du projet** à analyser
  (`PROJ` dans `PROJ-123`).
- Un **compte** qui voit ce projet. Idéalement un compte de service, pas le tien : les KPI ne doivent
  pas dépendre de tes droits personnels.
- Un **jeton d'API** pour ce compte : <https://id.atlassian.com/manage-profile/security/api-tokens>.
  Deux sortes existent :
  - **classique** (« Create API token ») : marche sur l'URL du site ;
  - **à portée restreinte** (« Create API token with scopes ») : plus sûr, mais il impose de passer
    par la **passerelle Atlassian** (voir §3). Scopes en lecture suffisants : `read:jira-work`,
    `read:jira-user`.

L'authentification est du **Basic auth** : `email:jeton` encodé en base64 dans l'en-tête
`Authorization`. Le jeton reste **côté serveur** : il n'est jamais envoyé au navigateur (seul le mode
`live`/`demo` l'est).

## 2. Les variables

| Variable | Obligatoire | Rôle |
|---|---|---|
| `JIRA_BASE_URL` | oui | Où l'app appelle l'API (URL du site **ou** passerelle, voir §3) |
| `JIRA_EMAIL` | oui | Email du compte qui porte le jeton |
| `JIRA_API_TOKEN` | oui | Le jeton |
| `JIRA_PROJECT_KEY` | oui | La clé du projet |
| `JIRA_SITE_URL` | non | URL navigable du site, pour les liens « Jira » dans l'UI. Absente → pas de lien |
| `JIRA_TEAMS` | non | Liste des squads à garder, dans l'ordre d'affichage (`Squad A,Squad B`). Absente → toutes |
| `JIRA_DATA_SINCE` | non | Date à partir de laquelle les données sont complètes (défaut : glissant, premier jour du trimestre situé 4 trimestres en arrière) |
| `CRON_SECRET` | non | Protège la route du cron quotidien |

Si tu viens d'une configuration plus ancienne : `JIRA_USER` → **`JIRA_EMAIL`**, `JIRA_URL` →
**`JIRA_BASE_URL`**, et `JIRA_CLOUD_ID` n'existe plus seul : il s'écrit dans l'URL de la passerelle
(`JIRA_BASE_URL=https://api.atlassian.com/ex/jira/<cloudId>`).

> ⚠️ **L'app n'a pas de connexion par mot de passe** : c'est une vitrine publique. Si tu la déploies
> branchée sur ton Jira, protège le déploiement côté hébergeur (par exemple la *Deployment
> Protection* de Vercel), sinon tes tickets sont visibles par toute personne qui a l'URL.

Tous les champs optionnels (champs personnalisés, JQL, statuts…) sont commentés dans
[`.env.example`](../.env.example).

## 3. Le piège qui coûte une journée : `JIRA_BASE_URL` avec un jeton à portée restreinte

Avec un **jeton à portée restreinte**, `JIRA_BASE_URL` doit être la passerelle :

```bash
# FAUX avec un jeton scoped : Jira répond 200 {"issues":[]} et l'app a l'air simplement « vide »
JIRA_BASE_URL=https://<site>.atlassian.net

# JUSTE
JIRA_BASE_URL=https://api.atlassian.com/ex/jira/<cloudId>
```

Le mécanisme : sur l'URL du site, Jira **n'accepte pas** un jeton scoped, mais au lieu de répondre
`401` il traite la requête comme **anonyme**. Un visiteur anonyme ne voit aucun ticket, donc
`/search/jql` répond `200` avec une liste vide. Rien ne casse, tout est vide.

Pour trouver le `cloudId` :

```bash
curl -s https://<site>.atlassian.net/_edgeAuth/tenantInfo
# {"cloudId":"1234abcd-...", ...}
```

Deux conséquences dans le code :

1. `fetchSnapshot` (`src/lib/jira/index.ts`) **lève une erreur sur 0 ticket**. C'est le détecteur de
   mauvais identifiants : ne jamais filtrer avant lui, sinon « filtré à zéro » ressemblerait à « mauvais
   jeton ».
2. La passerelle est une adresse d'API qu'**aucun navigateur ne peut ouvrir** : les liens vers les
   tickets ont donc besoin de leur propre `JIRA_SITE_URL`.

> Avec un jeton scoped, l'**API Agile** (`/rest/agile/1.0/board`) répond aussi `401`. C'est pour ça que
> les sprints sont lus dans le champ Sprint des tickets (`customfield_10020`), jamais via les boards.

## 4. Tester la connexion avant de lancer l'app

```bash
# 1. Le jeton est-il accepté ? (doit renvoyer ton compte, pas une erreur)
curl -s -u "$JIRA_EMAIL:$JIRA_API_TOKEN" "$JIRA_BASE_URL/rest/api/3/myself" | jq '{displayName, active}'

# 2. Le projet renvoie-t-il des tickets ? (total > 0 attendu)
curl -s -u "$JIRA_EMAIL:$JIRA_API_TOKEN" -H 'Content-Type: application/json' \
  -X POST "$JIRA_BASE_URL/rest/api/3/search/jql" \
  -d "{\"jql\":\"project = $JIRA_PROJECT_KEY\",\"maxResults\":1,\"fields\":[\"summary\"]}" | jq '.issues | length'

# 3. Trouver les ID des champs personnalisés (Team, Sprint, Story Points, Epic Link)
curl -s -u "$JIRA_EMAIL:$JIRA_API_TOKEN" "$JIRA_BASE_URL/rest/api/3/field" \
  | jq -r '.[] | select(.name | test("team|sprint|story point|epic"; "i")) | "\(.id)  \(.name)"'
```

Si l'étape 2 renvoie `0` alors que l'étape 1 marche, c'est presque toujours le piège du §3. Si un champ
de l'étape 3 n'a pas l'ID par défaut, renseigne la variable correspondante (`JIRA_TEAM_FIELD`,
`JIRA_SPRINT_FIELD`, `JIRA_STORY_POINTS_FIELD`, `JIRA_EPIC_LINK_FIELD`).

## 5. Ce que l'app appelle

Toutes les requêtes partent de `src/lib/jira/client.ts`, côté serveur :

| Appel | Pourquoi |
|---|---|
| `POST /rest/api/3/search/jql` | Les tickets, page par page (`nextPageToken`). L'ancien `/rest/api/3/search` a été retiré par Atlassian en 2025 |
| `POST /rest/api/3/changelog/bulkfetch` | L'historique **complet** des statuts, 1 000 tickets par appel. La recherche tronque les changelogs, ce qui fausserait lead time et rejets |
| `GET /rest/api/3/issue/{key}/changelog` | Repli ticket par ticket si `bulkfetch` répond 404 |
| `GET /rest/api/3/issue/{key}/comment` | Les commentaires autour d'un rejet (détail des rejets) |

Un `429` (trop de requêtes) est rejoué en respectant l'en-tête `Retry-After`.

La JQL par défaut :

```
project = "PROJ" AND (issuetype in (Story, Task, Bug, Defect, Epic)
  AND (created >= "<JIRA_DATA_SINCE>" OR resolved >= "<JIRA_DATA_SINCE>")) ORDER BY created ASC
```

`JIRA_JQL` remplace le filtre entre parenthèses (pas la clause `project`).

## 6. Rafraîchissement : pourquoi pas de synchro « delta »

Une approche classique recopie Jira dans une base (*upsert* : insérer ou mettre à jour), avec une
synchro « delta » (`updated >= <date de la dernière synchro>`).

Ici, **pas de base** : le snapshot complet est gardé dans le **Data Cache** de Next.js (le cache
persistant du serveur, compressé en gzip parce qu'une entrée est limitée à 2 Mo), et seul le **cron
quotidien** (`/api/cron/refresh`, `vercel.json`) le réécrit. Pas de delta : il faudrait une base
durable pour fusionner et retenir la date de dernière synchro, et le Data Cache peut être vidé à tout
moment (à chaque déploiement, par exemple). Un refetch complet prend ~20 s pour ~2 000 tickets.

Conséquence : un cron qui échoue en silence servirait des données figées. Il renvoie donc une erreur
500 bruyante, et le badge en bas de la sidebar affiche l'heure du snapshot.

## 7. Adapter les statuts à ton workflow

Chaque statut Jira est rangé sur un pipeline canonique en 8 étapes (`src/lib/status-map.ts`). Les noms
courants sont déjà reconnus. Pour un nom inconnu, deux options :

- l'ajouter à la table de `status-map.ts` (source unique, avec un test) ;
- ou, sans toucher au code : `JIRA_STATUS_MAPPING={"Mon statut":"QA Testing"}`.

Un statut non rangé est **ignoré** par le calcul des rejets (avec un `console.warn` dans les logs
serveur) : surveille ces avertissements au premier branchement.
