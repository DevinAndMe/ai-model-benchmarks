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
