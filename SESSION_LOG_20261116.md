# Session log 2026-11-16

## Public-site audit of https://benchmarks.johannahendrix.com/ (before first mention to YouTube viewers)

Request: once-over for obvious bugs and anything embarrassing, plus SEO and feature/UI ideas.
Deliverable: a handoff doc for Opus 5.5 at the repo root, `20261116_PUBLIC_SITE_AUDIT_HANDOFF.md`.

Scratch files (fetched pages, crawler): `[local path]\` (`site\`, `tools\`). Disposable.

### Checked so far (read-only GETs with curl, plus code reading)

- Home, /videos, /models, robots.txt, sitemap.xml, favicon, 404 page: all respond. http -> https 308.
- Admin pages (/publish, /agentic, /reviews, /review/1) and /api/admin/* return 404 on the live site.
- Write surface: every POST/PUT/PATCH/DELETE handler under `src/app/api` is behind `adminGate()` / `isAdminMode()` /
  `isAdminModeRequest()` or stripped by `scripts/publish-deploy.mjs` EXCLUDE_PATTERNS. Live DELETE/PATCH against
  nonexistent IDs returned 404.
- Public JSON: /api/benchmarks (6 KB), /api/challenges (903 KB), /api/runs (2.4 MB) answer unauthenticated. All rows
  `visibility: public`; no keys, no local paths, no Controversial benchmark content.
- /benchmarks/coding/challenges/new returns HTTP 200 with title "Challenge not found" (soft 404).

### Crawl and browser pass (done)

- `tools\crawl.py 1500`: 504 sitemap URLs + linked pages, 4 concurrent. 1,500 fetched, all HTTP 200 (cap reached).
- `tools\shoot.mjs`: one headless Chrome over CDP, 18 pages at 1440x900 and 390x844. No horizontal overflow, no
  broken images. One console error: React #418 on /models.
- Bugs found: `[object Object]` in model pricing (77 pages), `web_search` shown as `$10000` per million,
  `$-1000000.000` for Auto Router on /models, "27 answersin this database", duplicated model name in video meta
  descriptions, recording clock visible in the public header, phone nav shows 4 of 6 icons, soft 404s (HTTP 200) for
  missing challenge/round/run/model, empty scoreboard page for non-Small-Models benchmarks.
- Request widened mid-session: also SEO and feature/UI ideas, all logged in one doc for Opus 5.5.

### Deliverable

- `20261116_PUBLIC_SITE_AUDIT_HANDOFF.md` at the repo root: sections A (visible bugs) to F (feature ideas), with URLs,
  file pointers and a suggested order. No site code was changed in this session.

### Pending

- Implementation of the handoff doc (planned for Opus 5.5).
- Johanna's decision on section C (public `/api/challenges` and `/api/runs` return `judgeNotes` and other internal fields).
- Not checked: interactive behavior, real phones, Safari/Firefox, Lighthouse.

## Implementing the audit handoff (Opus 5.5, second session)

User additions to the handoff:
- Arena/round dates: the first-run date stays prominent after models are added later; label it "First run:" or similar.
- `/models` lists only reviewed models (models with public runs); refresh at site publish time.
- No model-only pages for models without runs (404, not just noindex).
- Caching: content only changes on a full site publish (user always does a site publish after new runs), so treat
  the public site as static content.

Findings before coding:
- Next 16.2.3, no `cacheComponents`. Segment config must be static, so `force-dynamic` cannot be conditional on
  admin mode. `next dev` renders every page on demand whatever the config, and the admin instance only ever runs in
  dev, so dropping `force-dynamic` from public pages changes nothing locally.
- Only public client fetches: `/api/runs/:id/answer` (round + compare pages) and `/api/benchmarks/:slug` (Nav title).
  `/api/runs`, `/api/challenges`, `/api/challenges/:slug`, `/api/runs/:id`, `/api/benchmarks`, `/api/reviews` GETs have
  no public caller.
- `cookies()` (Show empty toggle) is only read when `isAdminMode()`, so it does not force public pages dynamic.
- Home Turf `sortOrder = 1` is deliberate data, not a sort bug. Small Models has `color = NULL`.

Decisions:
- Caching: ISR. Public pages drop `force-dynamic`, export `revalidate = 86400`, dynamic segments get
  `generateStaticParams() { return [] }` so each page renders on first visit and is cached. A deploy starts a fresh
  cache, so `publish-deploy` after `db:publish-snapshot` is the refresh; the one-day revalidate is a safety net for a
  snapshot published without a deploy. Pages that read searchParams (`compare`, `scoreboard`) stay dynamic; the round
  page's `?v=` moves to the client.
- `/models` and model pages: only models with a completed public run (or :free twin). Others 404.
- Section C: strip the unused GET routes from the deploy (no public page reads them).

## Qwen4 Max (qwen/qwen4-max) coding runs
- Synced catalog (user ran db:sync-models); added new-model and newly-expiring listings to scripts/sync-openrouter-models.ts console output (not yet run).
- Price $1.50/$4.50 per M, 1M context, 131,072 max completion, reasoning on by default.
- Plans: frontend/batch-plans/qwen4-max-shakedown-2026-11-16.json (umbrella) and qwen4-max-coding-rest-2026-11-16.json (9 rounds, skipped the-contradictory-spec by request; maxSpendUsd 2).
- Settings: extendSession, 131,072 ceiling, temp 0.3, default reasoning, sync.
- Results: 7 of 7 finish_reason stop, 23k to 64k output tokens (ceiling 131,072), $0.10 to $0.29 each, 6.5 to 19 min each. No cut-offs, no empty answers.
- Total spent $1.67 ($0.22 shakedown + $1.45 batch). Runner stopped before stadium-exit-gate-bottleneck (spent + $0.59 worst case > $2).
- Pending: stadium-exit-gate-bottleneck, tablecloth-yank-trick, dropped-garden-hose-whip (`pnpm batch-run <plan> --resume` with a higher cap, about $0.75 expected). Grading not done.
