# Deployment — johanna-benchmarks

Playbook for deploying the **public, read-only** benchmarks site to Vercel,
mirroring the `johannahendrix-showcase` setup: a separate "deploy-only" GitHub
repo populated by a local publish script, so Vercel never sees internal docs —
**and never sees the admin / back-office surface at all.**

The app you run locally (`pnpm dev`) is the **admin / streaming** instance:
you create challenges, run models against OpenRouter, score results, upload
media. The deployed site is **read-only browsing** of those results.

---

## The admin surface is suppressed three independent ways

This is the core safety property. Admin = anything that writes data or spends
OpenRouter credits.

1. **Runtime authorization (`src/lib/adminGuard.ts`).** Every mutating API
   route calls `adminGate()`, which returns **404** unless the deployment is in
   admin mode (`src/lib/adminMode.ts` → `isAdminMode()`). Production builds are
   never in admin mode, so these endpoints behave as if they don't exist.
2. **UI gating (`<AdminOnly>`).** All admin controls (Run / Score / Continue
   chat / Resubmit / create / edit / upload) render `null` when not in admin
   mode.
3. **Build-time stripping (`scripts/publish-deploy.mjs`).** The standalone admin
   route files and authoring pages are physically removed from the deploy repo
   via `EXCLUDE_PATTERNS` — they aren't in the bundle Vercel builds.

`isAdminMode()` resolves to: `NEXT_PUBLIC_ADMIN_MODE=true|false` if set,
otherwise on in dev / off in production. **Do not set `NEXT_PUBLIC_ADMIN_MODE`
in the Vercel project** — leaving it unset keeps the public site read-only.

---

## Architecture: source repo → publish script → deploy repo → Vercel

```
   johanna-benchmarks (main GitHub account, private)
   └── frontend/                ← the Next.js app
       ├── src/  prisma/  public/ ...
       ├── *.md  (HANDOFF, analysis, etc.)   ← never leaves
       └── scripts/publish-deploy.mjs
                     │
                     │  pnpm publish-deploy   (run from frontend/)
                     │  - allowlist of paths
                     │  - strips admin routes/pages
                     ▼
   johanna-benchmarks-deploy (Vercel-only GitHub account)
   ├── src/ (minus admin routes/pages)  prisma/  public/
   ├── package.json  pnpm-lock.yaml  next.config.ts ...
   └── (allowlisted, git-tracked files only)
                     │  push to main triggers build
                     ▼
   Vercel project "johanna-benchmarks"  →  <your domain>
```

The deploy repo's **root** mirrors `frontend/` (so Vercel needs no "root
directory" override).

---

## Database — the one thing that differs from the showcase

The showcase is fully static/in-repo. This app is database-backed (Prisma +
libSQL). **A file-based SQLite DB cannot back the Vercel deploy** — serverless
filesystems are ephemeral/read-only.

### The model: separate dev and prod, publish snapshots on demand

There are **two distinct databases**, and they are kept separate on purpose:

- **Local `file:./dev.db`** — your private authoring DB. `pnpm dev` always runs
  against this. You create challenges, run models, score, upload — all locally.
  Nothing here is visible to anyone.
- **Remote Turso DB** (`libsql://…turso.io`) — what the public Vercel site reads.
  It only ever changes when **you** explicitly publish a snapshot.

So the public site is exactly as fresh as your last publish, and you never risk
half-finished authoring leaking live.

Two **independent** sets of env vars, for two independent purposes — don't
conflate them:

| Env vars | Read by | Purpose |
| --- | --- | --- |
| `DATABASE_URL`, `DATABASE_AUTH_TOKEN` | the **app at runtime** (`src/lib/db.ts`) | Vercel sets these to the Turso DB so the site reads it. **Leave them unset locally** so dev falls back to `file:./dev.db`. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | the **admin scripts** (`db:deploy-turso`, `db:publish-snapshot`) | The publish target. Kept separate so a publish can never accidentally hit your local DB. |

> `src/lib/db.ts` needs no code change: when `DATABASE_AUTH_TOKEN` is set the
> libSQL adapter connects to the remote DB; absent, it uses `file:./dev.db`.

### Publish curation: what is allowed to go live

Not everything in `dev.db` is publishable. Two visibility flags control what a
snapshot copies:

- **`Run.visibility`** (`"private"` default for new runs, incl. every arena
  fan-out): only `"public"` runs — with their turns, artifacts and tag links —
  are copied. Pre-existing rows were grandfathered `"public"` by the migration.
- **`Challenge.visibility`** (`"public"` default): a `"private"` challenge is
  withheld *entirely* — its prompt/version snapshots, runs, artifacts and tags —
  for material being prepped for a future video/livestream.
- **`Challenge.keepPrivate`** (added 2026-11-13): never published, whatever
  either visibility says, and `--all` does not override it. `POST /api/publish`
  and `PATCH /api/runs/:id` refuse with 409 to make the challenge or any of its
  runs public. Set on the five `summarize-*` challenges (other creators' full
  transcripts and lyrics) and on `where-was-this`,
  `the-stand-in-the-parking-lot` and `the-sign-on-the-door` (the user's own
  photos). Toggle it with the lock button on `/publish`, or `keepPrivate` in a
  challenge def. Added 2026-11-14: the three old image-gen challenges
  `hair-conditioner-bottle-design-dollar-stores-chicago`,
  `thomas-jefferson-middle-school`, `martin-luther-king-jr-middle-school`.
- **Withheld benchmarks** (added 2026-11-14): `WITHHELD_BENCHMARK_SLUGS` in
  `scripts/publish-snapshot.mjs` drops a whole benchmark (card, nav link,
  every challenge, run and review under it) from every snapshot, `--all`
  included, and covers challenges added to it later without a lock. Holds
  `controversial`. Its two current challenges are also keepPrivate, and
  `challenge-defs/controversial.json` sets `keepPrivate` in its defaults.
- **Empty challenges** (no completed run) are withheld from every snapshot,
  and a benchmark left with none is withheld too. The public pages apply the
  same rule; locally the nav's **Show empty** checkbox lists them.

Curate in the admin UI at **`/publish`** (Nav → Publish): per-run toggles, bulk
publish/unpublish via checkboxes, per-challenge toggles, the keep-private lock,
snippets + links to the full run view. Backed by `POST /api/publish`
(admin-gated, stripped from the deploy).

**Columns cut on every publish** (`scrubSnapshot` / `slimSnapshot`, `--all`
included): `Challenge.judgeNotes` is blanked; `Turn.rawResponse` keeps only
usage, finish reasons, a refusal and ids (336 MB → 3 MB on 2026-11-13; the
images in it are already on S3, and the public site reads only `usage`);
`Turn.messages` publishes as null. `pnpm test:publish` covers these rules.

Because filtering happens inside `publish-snapshot.mjs` **before rows leave
your machine**, private data physically never reaches Turso — no public page or
API can leak what isn't in the database. If you add a new child table under
`Run` or `Challenge`, extend `filterSnapshot()` accordingly.

### Publishing a snapshot (the "go live" step)

```powershell
# from frontend/  (PowerShell)
$env:TURSO_DATABASE_URL="libsql://<your-db>.turso.io"
$env:TURSO_AUTH_TOKEN="<token>"
pnpm db:publish-snapshot          # publishable subset of ./dev.db → Turso
```

`db:publish-snapshot` (1) ensures the remote **schema** is migrated, then (2)
**replaces all data** in the remote DB with the publishable subset of `dev.db`
(see above), table by table in foreign-key order. It's idempotent (a re-publish
replaces, never duplicates) and leaves `_prisma_migrations` untouched. Use
`-- --dry-run` to preview row counts (with per-table "private rows withheld"
counts) without changing anything; `-- --all` skips the visibility checks
(keepPrivate and the empty-challenge rule still apply).

**Rehearse before a real publish.** `-- --target-file <path>` writes the
snapshot into a local SQLite file instead of Turso (it refuses `dev.db`). Then
`pnpm build` and serve that file the way Vercel would:

```sh
pnpm db:publish-snapshot -- --target-file ../../public-rehearsal.db
pnpm build
DATABASE_URL="file:<absolute path to public-rehearsal.db>" pnpm exec next start -p 3059
```

Measured 2026-11-13: 92 challenges, 1,462 runs, a 47.8 MB file, 6 s to write;
public pages answered in 0.02–0.32 s.

**Order on a real publish:** `db:publish-snapshot` first (it migrates Turso),
then `publish-deploy`. The live code tolerates extra columns. New code against
an old schema 500s every page that reads the changed table while Vercel shows a
green build: from 2026-08-13 to 08-24 the homepage was down that way.

> **Schema-only migrate.** `pnpm db:publish-snapshot` already migrates before
> copying, so you rarely need this separately — but `pnpm db:deploy-turso`
> applies migrations to Turso **without** touching data (e.g. to migrate prod
> ahead of a code deploy). Why a custom script at all: Prisma 7's `migrate
> deploy` only speaks `file:` URLs — it rejects `libsql://` and demands
> `datasource.url`, so it can't target Turso. Both scripts apply
> `prisma/migrations/*` over the libSQL protocol and record them in
> `_prisma_migrations` with Prisma's exact checksum scheme.

---

## One-time setup

1. **Vercel-only GitHub account** + an empty repo `johanna-benchmarks-deploy`
   (initialize with a README so `main` exists).
2. **Clone it** as a sibling of the source repo:
   ```
   git clone <vercel-account>/johanna-benchmarks-deploy.git [local path]
   ```
   (Override with `--deploy-repo PATH` or `DEPLOY_REPO_PATH`.)
3. **Vercel project**: import `johanna-benchmarks-deploy`. Framework Next.js
   (auto). Install command `pnpm install` (auto from lockfile). Build command
   defaults to `pnpm build` → `prisma generate && next build`. Set env vars
   (below).
4. **Turso DB** created, then populated with a first snapshot
   (`pnpm db:publish-snapshot`, see the Database section). In Vercel set
   `DATABASE_URL` + `DATABASE_AUTH_TOKEN` to that DB (these are the app's runtime
   vars — distinct from the `TURSO_*` vars the publish script uses locally).

---

## Environment variables (Vercel project settings)

| Var | Needed | Notes |
| --- | --- | --- |
| `DATABASE_URL` | ✅ | `libsql://...turso.io` (NOT a `file:` URL in prod). |
| `DATABASE_AUTH_TOKEN` | ✅ | Turso auth token. |
| `NEXT_PUBLIC_SITE_URL` | optional | Used as OpenRouter referer header (only matters in admin mode). |
| `NEXT_PUBLIC_SITE_NAME` | optional | Same. |
| `NEXT_PUBLIC_ASSETS_BASE_URL` | ✅ if media | Public base URL for S3-hosted artifact media so `<img>`/`<video>` resolve. |
| `PUBLIC_SITE_URL` | once the domain works | `https://benchmarks.johannahendrix.com`. Canonical URL for the sitemap, robots.txt and metadata (`src/lib/siteUrl.ts`), and turns on the 301 from `johanna-benchmarks.vercel.app` (`next.config.ts`). Takes effect on the next deploy. |

### Custom domain: benchmarks.johannahendrix.com

Chosen 2026-11-13: free (johannahendrix.com is already owned; the showcase
runs on its apex), and every link to the site carries the channel name.

1. Vercel → project `johanna-benchmarks` → Settings → Domains → add
   `benchmarks.johannahendrix.com`. Vercel shows the DNS record to create,
   normally a `CNAME` named `benchmarks`.
2. Add that record in the DNS zone for johannahendrix.com (wherever the apex
   record for the showcase lives). Vercel issues the certificate once it resolves.
3. When the domain shows **Valid Configuration**, set `PUBLIC_SITE_URL` (table
   above) for Production, then deploy (`pnpm publish-deploy`). Setting it
   before the domain works would redirect visitors to a dead address.
4. Search Console and Bing Webmaster Tools: see "Search engines" below.

**Do NOT set in production:** `NEXT_PUBLIC_ADMIN_MODE`, `OPENROUTER_API_KEY`,
`INGEST_API_KEY`, `AWS_*` / `S3_ASSETS_BUCKET`. The read-only site doesn't call
OpenRouter, ingest, or upload — and the admin routes that would use them are
stripped from the deploy anyway. Keeping these secrets out of Vercel is the
point.

---

## Day-to-day publishing

```sh
# from frontend/
git commit -am "..."          # publish refuses on a dirty source tree
pnpm publish-deploy           # filter → deploy repo → push → Vercel builds
```

Flags:
```sh
pnpm publish-deploy -- --dry-run            # list what would publish / get stripped
pnpm publish-deploy -- -m "rollout notes"   # custom commit message
pnpm publish-deploy -- --skip-clean-check   # publish despite a dirty source tree
pnpm publish-deploy -- --deploy-repo PATH   # override deploy repo location
```

The script hard-resets the deploy repo to `origin/main`, wipes everything but
`.git/`, copies in only allowlisted + non-excluded git-tracked files, commits
with the source SHA, and pushes.

**After a new video goes up:** download a fresh YouTube Studio "Content" export
into `[local path]`, then from `frontend/` run
`python -I scripts/build-video-index.py --print`. It rewrites
`src/data/videos.json` (which video covered which rounds, no view counts),
which feeds `/videos`, the homepage strip, the round pages and the video cards
on run, challenge and model pages. Check the new video's line, fix it in the
script's `OVERRIDES` if needed, commit, then `publish-deploy` (and
`db:publish-snapshot` first if new runs went public). The script's header
explains how rounds are assigned. A new video gets a URL slug from its title
(`/videos/<slug>`); a slug once written is kept, even if the YouTube title
changes. `--reslug` regenerates every slug and breaks shared links: it was used
once, on 2026-11-13, before any link went out.

`publish-deploy` refuses to run (dry run included) when a shipped file imports
a stripped or untracked one, because Vercel's `next build` would fail after the
push. The fix is to move the shared code into `src/lib`; that is how
`shortModel` (`lib/modelNames.ts`) and `ImageRunHistory`
(`lib/imageRunHistory.ts`) got there on 2026-11-13.

To change what ships, edit `PUBLISH_PATHS` / `EXCLUDE_PATTERNS` at the top of
`scripts/publish-deploy.mjs`.

---

## Caching (2026-11-16)

The public site is static content that changes only on a publish, so its pages
are cached with ISR instead of rendering per request:

- Public pages export `revalidate = 86400`; dynamic segments also export
  `generateStaticParams()` returning `[]`. `/`, `/models`, `/videos` and
  `/sitemap.xml` render during `next build` (Vercel's build reads Turso, so run
  `db:publish-snapshot` first, as before). Every other page renders on its first
  visit and is then served from the cache (`x-nextjs-cache: HIT`,
  `Cache-Control: s-maxage=86400`). Measured locally: ~5 ms per cached page.
- **A deploy is the refresh.** Each Vercel deployment starts with an empty
  cache, so `publish-deploy` after `db:publish-snapshot` shows the new data.
  The one-day revalidate is only a safety net for a snapshot published without
  a deploy.
- Still dynamic: `/benchmarks/*/compare` and `/benchmarks/*/scoreboard`
  (they read the query string), the OG image routes (own CDN headers), and
  `/api/runs/:id/answer` (`s-maxage=3600`).
- The public **arena** (`…/arena?session=<id>`, read-only since 2026-11-21)
  reads the query string, so it cannot be ISR. Its queries go through
  `unstable_cache` instead (`arena/page.tsx`): the challenge, the round's model
  index, and the columns keyed by the exact models shown, revalidated daily and
  keyed by `VERCEL_DEPLOYMENT_ID` so a deploy is still the refresh. One public
  request loads at most 12 columns (`?show=all` pages instead), which keeps a
  coding round near 210 KB of HTML and every cache entry under Vercel's 2 MB
  limit. Measured on the 2026-11-21 rehearsal: 60–80 ms warm per request,
  against ~6 ms for a cached round page. The page is `noindex` with the round
  page as its canonical.
- The public **arena history** (`…/arena/history?page=N`, "Every round") uses
  the same cache scheme: a payload-free round index, then thumbnails and
  SQL-cut snippets for the 10 rounds on the page only. Rehearsal: 20–40 ms warm.
- The **Recent Arena Lineups** sections (home, benchmark, model pages) are
  public since 2026-11-21. They render inside those ISR pages, so they cost
  nothing per visit; publicly they show the newest 12 rounds dated by UTC day
  (locally: every round from the last 12 hours, with times).
- The round page's `?v=<youtubeId>` (video first, its models ringed) is read
  in the browser (`rounds/[round]/FromVideo.tsx`), so one cached page serves
  every visitor.
- `next dev` ignores all of this and renders every request, so the admin
  instance always reads dev.db fresh.
- No `loading.tsx` on public segments: a loading boundary streams a 200 before
  `notFound()` runs, which turned every missing page into a soft 404. Missing
  pages now return 404 with `src/app/not-found.tsx`.
- `/models` lists only models with answers, and a model page without answers is
  a 404 on the public site (locally both still show the whole catalog).

## Public URLs, link previews, structured data (2026-11-13)

URL shapes live in `src/lib/urls.ts`; links, the sitemap and canonical tags all
come from there.

| Page | URL | Older form (still resolves, redirects) |
| --- | --- | --- |
| Model | `/models/openai/gpt-6-astra` | `/models/openai%2Fgpt-6-astra` |
| Round | `/benchmarks/coding/challenges/<challenge>/rounds/2026-11-12-51fe81` | `/rounds/<full arenaSessionId>` |
| Video | `/videos/<slug>` | `/videos/<youtubeId>` |

A round slug is the UTC day of the round's first completed answer plus the
first 6 hex digits of its session id. Only the hex part is used to find the
round, so a slug whose date moved (the first answer was unpublished) still
resolves. Model and round redirects go out as an instant meta refresh with a
200, not a 308, because a `loading.tsx` above them starts streaming first;
video redirects are real 308s.

- **Metadata:** `pageMetadata()` in `src/lib/seo.ts` sets title, description,
  canonical, Open Graph and Twitter tags per page. The root layout sets the
  `%s | Johanna Benchmarks` template and no canonical (a layout's canonical
  would be inherited by every page under it). `noindex, follow`:
  `/benchmarks/*/runs`, `/compare`. Model pages with no answers are 404s on the
  public site (2026-11-16). Titles longer than 44 characters drop the
  " | Johanna Benchmarks" suffix so the page's own name fits a search result.
- **Link previews:** `src/lib/og.tsx` draws 1200x630 PNG cards; the route
  handlers under `src/app/og/` serve them at `"/og" + the page's path`
  (`/og/models/openai/gpt-6-astra`). Fonts: `src/assets/og-fonts` (Geist,
  OFL), bundled through `outputFileTracingIncludes` in `next.config.ts`. CDN
  cache 24 h; a deploy starts a fresh cache. Video pages use YouTube's own
  `maxresdefault.jpg` thumbnail instead.
- **Structured data:** WebSite + Person in the root layout (Person `@id`
  `https://www.johannahendrix.com/#person`, the same node the showcase
  carries), VideoObject on each video page. Check with
  https://search.google.com/test/rich-results or https://validator.schema.org/.

### Search engines

One DNS TXT record verifies a Search Console **Domain** property for
`johannahendrix.com`, which covers `www.` and `benchmarks.`. Submit
`https://benchmarks.johannahendrix.com/sitemap.xml` and
`https://www.johannahendrix.com/sitemap.xml` there, then import the property
into Bing Webmaster Tools (Bing feeds Copilot and DuckDuckGo).

---

## Verification checklist (after a deploy)

- [ ] Site loads; benchmarks / challenges / runs / models browse correctly.
- [ ] `POST /api/runs` returns **404** (not 200/500) — admin gate working.
      `curl -i -X POST https://<domain>/api/runs -H 'content-type: application/json' -d '{}'`
- [ ] `POST /api/challenges`, `PATCH /api/runs/<id>`, `/api/ingest`,
      `/api/uploads/start`, `POST /api/publish` all return 404.
- [ ] `/publish` and `/benchmarks/<b>/challenges/<c>/arena` (no `?session=`)
      return 404. `…/arena?session=<id>` of a published round returns 200 and
      shows no Run / Publish / Rate / rerun controls; `…/arena/history` lists
      the published rounds with no "N/M public" counts.
- [ ] A made-up `…/arena?session=…` returns a real 404, not a 200 (it means
      `arena/loading.tsx` reached the deploy).
- [ ] No private run is visible (spot-check a run you kept private).
- [ ] No "Run Challenge" / "Score" / "Continue chat" controls visible anywhere.
- [ ] No `X-Powered-By` header; `X-Content-Type-Options: nosniff` present.
- [ ] Response headers don't leak secrets; function logs show no DB connection errors.

---

## Known / deferred

- **Cross-version & cross-benchmark compare** (analysis H3) is addressed with an
  advisory warning, not hard grouping — tracked in
  `docs/design/20260528_NEW_ANALYSIS_CLAUDE.md`. The **retry penalty** (H1) has been removed
  entirely; scoring is holistic (see `docs/ABOUT_SCORING_AND_COMPARING_MODELS.md`).
- **Data freshness is by design:** dev runs on `file:./dev.db`; the public site
  shows whatever you last pushed with `pnpm db:publish-snapshot`. There is no
  live link — publishing is always an explicit choice (and only rows marked
  public in `/publish` are included).
- **Publish replaces, doesn't merge:** a snapshot rebuilds the remote from the
  publishable subset of `dev.db`, so anything only in the remote DB (e.g. rows
  added directly to Turso) is overwritten — and unpublishing a run locally
  removes it from the public site on the next snapshot. `dev.db` is the single
  source of truth for published data.
- **Stripped admin pages still linked:** the kept challenge-detail page may link
  to `/edit` etc., which 404 on the public site. Harmless; those links are
  inside `<AdminOnly>` so they don't render in production anyway.
