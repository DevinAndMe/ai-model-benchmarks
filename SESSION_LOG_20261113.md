# Session log — 2026-11-13

## Task: audit what has to be done before making all results public

User is considering dropping model-review videos and instead making the
benchmarks site public (still on the Vercel domain, no custom domain yet),
with links from model/arena/run pages back to the YouTube videos.

### Inputs found
- `DEPLOY_DETAILS.md` (repo root) — full deploy playbook.
- `frontend/scripts/publish-snapshot.mjs` — filterSnapshot() / scrubSnapshot().
- Deploy repo: `[local path]`, last publish
  commit `728c37c` 2026-08-13 (source @ 234cdaf). Source HEAD is 0bb0658 (2026-11-12).
- 25 migrations locally; newest `20260910121603_review_batch_api`.

- Live site: https://johanna-benchmarks.vercel.app (200). `POST /api/runs` → 404 (gate OK).
- Turso: `libsql://jbenchmarks-johanna0709.aws-us-east-1.turso.io` (creds in frontend/.env).
  Remote has 24 migrations (missing `20260910121603_review_batch_api`), 5 benchmarks,
  16 challenges, 23 runs, newest Run.updatedAt 2026-08-08.
- Video info: `[local path]<ProjectFolder>\*meta-data*`
  (87 meta files with youtu.be URLs, folder names = model names) and YouTube Studio
  exports `[local path] *.zip` → `Table data.csv`
  (161 videos: id, final title, publish date, views). Unzipped copies in the session scratchpad.

### Local DB numbers (read-only queries)
- 16 benchmarks; challenges 114 private / 16 public; runs 1,706 private / 44 public
  (completed 1,529, failed 221). 4,932 turns, 1,276 artifacts, 58 session reviews.
- dev.db 435 MB; `Turn.rawResponse` = 336 MB (577 rows > 100 KB, max 7.8 MB; base64
  images from image models + long reasoning from coding runs). Media itself is on S3.
- Indexes: none on Turn.runId, Run.challengeId, Artifact.runId/turnId/challengeId →
  `EXPLAIN QUERY PLAN` = full SCAN for every run page / challenge page.
- Secret scan: no `sk-or-`, no email, no local paths in turns; 2 errorMessages quote S3 URLs.

### Findings (back work before a full publish)
1. Run page (`runs/[id]/page.tsx:59`, `{...t}`) and compare page pass whole Turn rows,
   incl. rawResponse + messages, into "use client" components → serialized to the browser.
2. Missing FK indexes (above). Turso free plan = 500M rows read/mo with a hard block,
   no overage; full scans make crawler traffic the risk.
3. P2029 root cause: Prisma 7.7 client caps SQLite at 999 bind values
   (`runtime/client.js`: `case"sqlite":return 999`) and throws P2029 for non-chunkable
   queries over it. `/publish` nests runs→turns(take 1) for 1,750 runs.
4. Content holds: the five `summarize-*` challenges embed other creators' full
   transcripts/lyrics (Asmongold, KrimsonRogue 527k chars, Prof Gio, JJJacksfilms,
   Grayambition). Failed runs stay private. ~35 challenges have 0 runs.
5. Snapshot inserts 200 rows per batch; Turn batches could be 100 MB+ requests. Untested.
   Slimming rawResponse (keep usage + reasoning, drop base64 already on S3) fixes size.
6. Deploy repo code is from 2026-08-13; three months of code never built for production.
7. Arena / Round Review / head-to-head are stripped from deploy (no public arena page).
8. No sitemap/robots/per-page metadata; NEXT_PUBLIC_SITE_URL = localhost.

### Decisions
- Analysis only this session; no DB or code changes. Nothing pushed.

### Pending
- User to pick: order of fixes, which challenges stay private, domain before linking.

## Part 2 — implementation (user approved the plan; no DB-type migration)

- User decisions: stay on SQLite/Turso; add a "keep private permanently" flag
  (summarize-* and "the photo ones"); empty challenges hidden on public, behind
  "Show empty" locally; S3 offload allowed if useful.
- Backup: `[local path]` (WAL checkpointed first).
- Migration `20261113120000_keep_private_and_fk_indexes`: `Challenge.keepPrivate`
  + indexes Run(challengeId), Turn(runId, turnNumber), Artifact(runId|turnId|challengeId).
  Applied with `pnpm exec prisma migrate deploy`; `prisma migrate diff` = empty.
  Turn lookup now `SEARCH ... USING INDEX`.
- publish-snapshot.mjs: filterSnapshot(snapshot, {all}) always runs; keepPrivate and
  no-completed-run challenges withheld even under --all; Turn.rawResponse projected to
  usage/finish/refusal/ids (336.4 -> 3.2 MB on the full set), Turn.messages -> null
  (28 MB -> 0); insert batches capped at 4M chars; `--target-file` rehearses into a
  local file (refuses dev.db); dry run no longer opens the target.
  Tests: `pnpm test:publish` (5 pass).
- keepPrivate enforced: POST /api/publish (409; also lock/unlock op; updateMany in
  500-id slices), PATCH /api/runs/:id (409), Arena publish panel shows lock,
  /publish lock button + "no results" marker, create-challenges `keepPrivate` def field.
- /publish P2029 fixed: runs loaded without nested turns; snippets via one
  `substr(response,1,400)` SQL query.
- Empty challenges: `lib/emptyChallenges.ts` (HAS_RESULTS = has a completed run) applied on
  home (counts + hides benchmarks with none), benchmark page, challenges list, compare
  dropdown. Admin nav "Show empty" checkbox = cookie `jb-show-empty` (`components/ShowEmptyToggle.tsx`).
  Verified: `concentration-game` listed only with the cookie.
- Payload trim: run page selects explicit turn fields and gets usage via
  `json_extract(rawResponse,'$.usage')`; compare page uses COMPARE_RUN_SELECT. Image run
  page (turn rawResponse > 5 MB) now 88 KB.
- Dev server (pnpm dev, port 3058, started by me for testing). Warm timings: / 0.28 s,
  /benchmarks/coding 0.49 s, challenge page 0.73 s, compare(escalator) 0.91 s / 4.4 MB,
  run pages 0.36-0.46 s, /models 1.16 s / 1.75 MB, scoreboard 1.77 s / 1.45 MB,
  /publish 2.46 s / 5.7 MB (was 500).
- Locks set via POST /api/publish {keepPrivate:true}: 5 summarize-* + (user picked
  "your own photos") where-was-this, the-stand-in-the-parking-lot, the-sign-on-the-door.
  Verified 409 on publishing a locked challenge and on PATCH of a locked run.
- Visibility pass (sqlite3, local only): 1,456 completed runs -> public, 109 challenges ->
  public; 4 previously-public failed runs -> private. Result: completed 1,496 public /
  33 private (locked), failed 221 private; challenges 122 public + 8 locked.
- Dangling-import bug found: lib/recentRoundReviews -> review/[id]/deckTheme and
  lib/imageRunHistory -> arena/arenaShared (both stripped => Vercel build would fail).
  Moved shortModel -> lib/modelNames.ts, ImageRunHistory type -> lib/imageRunHistory.ts.
  publish-deploy now refuses (dry run too) on any shipped->stripped/untracked import.
- Rehearsal: `--target-file <scratchpad>/public-rehearsal.db` -> 8,322 rows, 47.8 MB,
  6 s. Verified absent: locked challenges, private/failed runs, empty challenges,
  judgeNotes, messages; max rawResponse 936 chars. `pnpm build` OK (36 s).
  `next start -p 3059` on that file: public pages 0.02-0.32 s; /publish, /reviews,
  /agentic, POST /api/runs|challenges|publish, PATCH /api/runs -> 404. Locked/empty
  challenge pages and the arena render Next's 404 UI with HTTP 200 (loading.tsx
  streaming); arena is physically stripped in the deploy anyway.
- Dev server 3058 and prod 3059 stopped (TaskStop left both node processes alive;
  stopped by PID after checking the command line).
- DEPLOY_DETAILS.md updated (keepPrivate, empty rule, slimming, rehearsal, order, import check).

### Pending (needs user OK: leaves the machine)
- `pnpm db:publish-snapshot` to Turso (applies 2 migrations: review_batch_api,
  keep_private_and_fk_indexes), THEN `pnpm publish-deploy`.
- After: sitemap/robots/per-page metadata, YouTube video links, decide agentic-coding
  smoke test, compare page 4.2 MB (HTML answers), /models 1.7 MB (841 models).

## Part 3 — video links, round pages, lazy loading (after the user published + deployed)

- User ran `db:publish-snapshot` + `publish-deploy` (deploy @ e2cc700). Live site verified:
  pages 200 in 0.1-0.6 s warm, locked challenges absent, /publish + POST /api/runs 404.
- `agentic-smoke-test` set visibility private ("omit for now", not locked).
- Video index: `frontend/scripts/build-video-index.py` -> `frontend/src/data/videos.json`
  (49 videos, 567 video-round links, 151 distinct rounds; 150 public). Inputs: Studio
  export zips + meta files (folders name the models). Subject = model new in the 21-day
  window; round = a subject's run in that session inside the window (rounds are
  long-lived; later videos add models). OVERRIDES for 10 videos. No view counts shipped.
  Wan 3.0 and Seedance 2.5 videos have no runs in the DB.
- New public pages: `/videos`; round page `/benchmarks/[b]/challenges/[c]/rounds/[session]`
  (`?v=<youtubeId>` leads with that video and rings its models; answers load per row via
  new public `GET /api/runs/:id/answer`, CDN-cached 1 h). Homepage "Latest videos",
  nav "Videos", video cards + "every model's answer from this round" on run pages,
  "Rounds" list on challenge pages, "Videos" + "Rounds" on model pages.
- Compare page: summary only; each card fetches its answer when within 600 px of the
  viewport. Escalator compare 4.2 MB -> 167 KB.
- SampleFlagControl hidden outside admin (it PATCHes a stripped route).
- sitemap.xml (force-dynamic; 466 URLs public), robots.txt (disallow /api/),
  metadataBase from `lib/siteUrl.ts` (PUBLIC_SITE_URL env, default vercel.app),
  titles on challenge/model/run/round/videos pages.
- Rehearsal on the public DB: /videos 0.26 s, round 0.28 s, compare 0.08 s.
- CHANNEL_URL in `src/lib/videos.ts` is null: the channel URL is not in any local file.
- Pre-existing, not touched: 9 Turbopack "overly broad pattern" warnings from
  `src/lib/agentRuns.ts` during `next build`.

### Pending
- User: channel URL; whether to deploy this; a Turso publish so agentic-smoke-test leaves.

## Part 4 — channel link and domain

- Channel: `CHANNEL_URL = https://www.youtube.com/@johannahendrix` (user's handle; the
  permanent form is /channel/UCj1UTplMRa2oIfI323wOAyg, noted in `src/lib/videos.ts`).
  Linked from a new public-only footer (`components/SiteFooter.tsx`, hidden in admin
  mode so it never shows in recordings), the homepage videos strip and /videos.
- Domain decision (user): `benchmarks.johannahendrix.com` (free; johannahendrix.com
  already owned, showcase on its apex). Nothing deployed by me.
- `next.config.ts` redirects johanna-benchmarks.vercel.app -> PUBLIC_SITE_URL with a 301,
  only when PUBLIC_SITE_URL is set (empty list otherwise; verified both ways).
- DEPLOY_DETAILS.md: domain steps + PUBLIC_SITE_URL row.

### Pending (user)
- Add the domain in Vercel + CNAME at the DNS host; once valid, set PUBLIC_SITE_URL;
  `pnpm db:publish-snapshot` (agentic hide) then `pnpm publish-deploy`.

## Part 5 — live check of benchmarks.johannahendrix.com (18:30 UTC)

- DNS: Porkbun nameservers; public resolvers (1.1.1.1, 8.8.8.8) return Vercel IPs
  (216.198.79.1/.65, 64.29.17.1/.65). The local Fios router (192.168.1.1) still answers
  NXDOMAIN; zone negative TTL is 1800 s. Test from this PC with
  `curl --resolve benchmarks.johannahendrix.com:443:216.198.79.1 ...`.
- TLS: Let's Encrypt cert CN=benchmarks.johannahendrix.com on all four IPs, issued
  2026-11-13 17:21 UTC, expires 2027-02-11. http -> https 308.
- PUBLIC_SITE_URL is live: johanna-benchmarks.vercel.app/* 308s to the subdomain with
  path and query kept; robots.txt and sitemap.xml (463 URLs: 1 home, /videos, /models,
  14 benchmark pages, 142 model pages, 91 challenge pages, 213 round pages) use the subdomain.
- 200 on /, /videos, /robots.txt, /sitemap.xml, /favicon.ico. Pages render per request
  (Cache-Control private, no-store); TTFB 0.25-0.5 s, sitemap 2.2 s; /videos HTML 600 KB.
- SEO gaps seen: no <link rel=canonical>, no og:/twitter: tags, no JSON-LD; /models has
  the generic site title. Model URLs carry %2F (models/openai%2Fgpt-6-astra).
- Showcase (johannahendrix.com) got the benchmarks notice + nav link, commit fa36d04 in
  that repo; not deployed.

## Part 6 — SEO: nicer URLs, link previews, canonicals, titles, video pages, JSON-LD

User request (13:40 ET): do items 2 (link previews), 3 (canonicals + titles), 4 (video pages),
5 (Person/WebSite JSON-LD on both sites); walk through Bing Webmaster Tools / Search Console.
Mid-task: "I haven't shared any links yet, so you could still change how urls are shown.
I would prefer links that look nice."

- Next 16.2.3 docs read: 01-getting-started/14-metadata-and-og-images.md, 02-guides/json-ld.md,
  03-file-conventions/01-metadata/opengraph-image.md, 04-functions/generate-metadata.md
  (title.template applies to child segments only; openGraph is replaced wholesale when a
  page sets it; params is a Promise).
- URL facts: model links built with encodeURIComponent in ModelsList.tsx, videos/page.tsx,
  sitemap.ts -> /models/openai%2Fgpt-6-astra. Round URLs end in the full arenaSessionId UUID.
  219 public rounds fall on 147 distinct (challenge, Eastern day) pairs, so a date alone
  can't name a round.
- Decision (user: "I would prefer links that look nice"; nothing shared yet):
  model pages /models/openai/gpt-6-astra (catch-all `models/[...id]`; the %2F form
  redirects); rounds `rounds/<UTC day of first completed answer>-<6 hex of session>`
  e.g. rounds/2026-11-12-51fe81, resolved by the hex prefix only (no 6-hex collision
  within any challenge in dev.db), old full-UUID form redirects; videos
  /videos/<slug from title> (youtubeId redirects). Helpers: src/lib/urls.ts, lib/rounds.ts.
  Run pages keep their cuid URLs (not in the sitemap).
- build-video-index.py: `slug` per video (whole title clauses up to 70 chars, version
  dots kept, kept once assigned; `--reslug` regenerates, used once today), `startedAt`
  per round. Rebuilt: 49 videos, 567 links.
- SEO: lib/seo.ts pageMetadata() (canonical, og, twitter, noindex); title template
  "%s | Johanna Benchmarks" in root layout (no canonical there: inherited by all pages);
  WebSite + Person JSON-LD in root layout (Person @id https://www.johannahendrix.com/#person,
  sameAs YouTube handle + channel id, LinkedIn, X; Upwork left out).
  noindex: model pages with 0 answers (~700 catalog rows), /benchmarks/*/runs, /compare.
  /models hides the "pnpm db:sync-models" line outside admin.
- Video pages: src/app/videos/[slug]/page.tsx, real youtube-nocookie iframe (Google needs
  an embed in the HTML for video indexing), VideoObject JSON-LD, og:image = YouTube
  maxresdefault (not fetched to check: user rule against pulling channel info).
  VideoCard now links to /videos/<slug> instead of YouTube.
- Link-preview cards: lib/og.tsx + route handlers app/og/** (URL = "/og" + page path),
  Geist 400/600/700 TTFs from geist@1.3.1 (jsDelivr) in src/assets/og-fonts,
  outputFileTracingIncludes "/og/**". Cache-Control s-maxage=86400, swr 7 d.
  Dataviz validator: benchmark accents all >= 3:1 vs #09090b (categorical checks n/a,
  one accent per card).
- Showcase (www.johannahendrix.com, apex 308s to www): robots.txt names /sitemap.xml,
  which 404s. Title "Johanna Hendrix", description "Johanna's personal website", no og image.
- User committed the in-progress files as an in-progress commit during a usage-limit
  pause; the rest is committed on top.
- Tests (dev 3058 on dev.db; then `pnpm build` + `next start -p 3059` and public-mode dev on a copy
  of the public rehearsal DB, scratchpad/public-rehearsal.db, PUBLIC_SITE_URL=benchmarks.johannahendrix.com):
  sitemap 536 URLs locally, none with %; 49 sampled sitemap/video round links and all 567 round
  links on /videos (public DB) land without a redirect; legacy model/round URLs -> meta refresh
  (loading.tsx streams first), /videos/<youtubeId> -> 308; head tags checked as bingbot;
  canonical/og/JSON-LD on the real domain in prod mode; catalog-only model -> noindex.
  OG cards rendered and inspected (bar rows needed flexShrink 0; price labels shortened;
  subtitle clip at word boundary). Fonts present in the og routes' .nft.json traces.
- Phone nav (pre-existing overflow, 488-827 px at 390): icon-only links below sm with aria-label,
  benchmark crumb hidden below sm, Runs/Compare icons hidden below sm. All checked pages 390.
- Two Playwright screenshots loaded the YouTube embed of cwiniX0odDw (it reports "This video is
  private": published today, likely scheduled). Later checks block youtube/ytimg requests.
- Build: `pnpm build` passes (only the pre-existing agentRuns "overly broad pattern" warnings).
- Showcase repo: commit 4e8f552 (card with the avatar, sitemap.xml, Person/WebSite JSON-LD,
  description/title, Upwork variant no longer carries the full name in keywords/author).
  Person node here gained the same jobTitle. Neither repo deployed.
