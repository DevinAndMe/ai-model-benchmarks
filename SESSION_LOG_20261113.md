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
