# Johanna Benchmarks — Code Analysis

**Date:** 2026-05-28
**Scope:** `frontend/` (Next.js 16 app), Prisma schema/migrations, API routes, lib, and React pages.
**Author:** Claude (code review pass)

This is a deep read of the codebase against its two stated uses:

1. **Dev/streaming mode** — you run challenges against models locally, scoring as you go.
2. **Public deploy** — the same app deployed read-only so visitors can browse results.

The single most important theme: **the security model assumes "dev = trusted, prod = read-only", but that boundary is only half-implemented.** Several money-spending and data-mutating API routes are wide open in production. Everything else flows from understanding that gap.

Findings are grouped by severity. Each has a location, the problem, and a concrete fix.

---

## ✅ Remediation pass — 2026-05-28 (editor's notes added inline)

A first fix pass landed the same day, prioritizing "admin must never be
deployed" + low-hanging fruit + the deploy pipeline. Items marked
**✅ ADDRESSED** / **🟡 PARTIAL** below carry an _Editor's note_ with what
changed. Summary:

- **C1 ✅** — `adminGate()` (`src/lib/adminGuard.ts`) now guards every mutating/cost route (404 when not admin).
- **C2 ✅** — `ScoreForm` + `ContinueChainButtons` wrapped in `<AdminOnly>`.
- **C3 ✅** — `dev.db` untracked + gitignored; stray empty `prisma/dev.db` removed.
- **C4 ✅** — iframe artifact sandbox dropped `allow-same-origin`.
- **Deploy ✅** — `scripts/publish-deploy.mjs` + `docs/DEPLOY_DETAILS.md` added, mirroring johanna-showcase; admin routes/pages physically stripped from the deploy. Three-layer admin suppression (runtime gate + UI gating + build-time strip).
- **H2 🟡** — record-not-found now → 404 on delete/patch routes; full schema validation still open.
- **H3 ✅** — `?runs=` scoped to the benchmark; CompareView warns (banner + per-chip version labels) when the selection mixes prompt versions or challenges.
- **H5 🟡** — separate dev/prod model: local dev on `file:./dev.db`, Turso updated by explicit snapshot publish. Turso is **created, migrated, and published** (`pnpm db:publish-snapshot`). Remaining: set runtime `DATABASE_URL`/`DATABASE_AUTH_TOKEN` in Vercel.
- **M1 ✅, M2 ✅, M3 ✅, L1 ✅, L6 ✅** — see inline notes.
- **H1 ✅** — retry penalty deleted (field/helper/seed/forms/docs); scoring is now purely the scorer's holistic judgment, with turn count surfaced as context. See `docs/ABOUT_SCORING_AND_COMPARING_MODELS.md`.
- **Still open:** H4 (turn-number race), M4–M8, L2/L3/L4/L5/L7/L8.

---

## 🔴 Critical — must fix before any public deploy

### C1. Most mutating API routes have **no authentication** — ✅ ADDRESSED
> **Editor's note (2026-05-28):** Added `src/lib/adminGuard.ts` exporting
> `adminGate()`, called at the top of every mutating handler: `POST /api/runs`,
> `runs/[id]` PATCH+DELETE, `runs/[id]/refine`, `runs/[id]/resubmit`,
> `runs/manual`, `turns/[id]` PATCH, `challenges` POST, `challenges/[slug]`
> PATCH+DELETE, `challenges/[slug]/artifacts`, `benchmarks` POST,
> `benchmarks/[slug]` PATCH+DELETE, `artifacts/[id]` DELETE. It returns **404**
> when not in admin mode, so the endpoints are invisible on the public deploy.
> `isAdminMode()` was moved to an explicit flag (`NEXT_PUBLIC_ADMIN_MODE`,
> defaulting to dev-on/prod-off); `s3.ts` `isAdminModeRequest()` now delegates to
> it (single source of truth). The standalone admin route files are *also*
> stripped from the deploy bundle by the publish script (defense in depth).
The intended gate is `isAdminMode()` (`src/lib/adminMode.ts`), which is simply `NODE_ENV === "development"`. It is used to:
- Hide UI via `<AdminOnly>` (`src/components/AdminOnly.tsx`)
- Guard the upload routes (`uploads/start|part|complete`) and `api/admin/models`

…but it is **not** applied to the routes that matter most. The following accept requests from anyone in production:

| Route | Method | Impact if public |
|---|---|---|
| `api/runs/route.ts` | POST | **Spends your OpenRouter credits.** Arbitrary model + `maxTokens` → financial drain / DoS. |
| `api/runs/[id]/refine/route.ts` | POST | Spends credits (multi-turn). |
| `api/runs/[id]/resubmit/route.ts` | POST | Spends credits (sampler, up to `maxTurns`=50). |
| `api/runs/manual/route.ts` | POST | Inject fake results. |
| `api/runs/[id]/route.ts` | PATCH/DELETE | Rewrite scores / delete runs. |
| `api/turns/[id]/route.ts` | PATCH | Rewrite sample flags. |
| `api/challenges/route.ts` | POST | Create challenges. |
| `api/challenges/[slug]/route.ts` | PATCH/DELETE | Edit/delete challenges + version history. |
| `api/challenges/[slug]/artifacts/route.ts` | POST | Inject media. |
| `api/benchmarks/route.ts` | POST | Create benchmarks. |
| `api/benchmarks/[slug]/route.ts` | PATCH/DELETE | Edit/delete benchmarks. |
| `api/artifacts/[id]/route.ts` | DELETE | Delete any artifact. |

The author clearly knows the pattern (`isAdminModeRequest()` is checked in `uploads/*` and `isAdminMode()` in `api/admin/models`). These routes were simply missed.

Worse: even gating on `NODE_ENV` is the wrong primitive for the runs/mutation routes — in dev they're open to anyone on your LAN while you stream, and in prod they 403 entirely (so you can't run from a deployed instance even if you wanted to). What you actually want is a **shared secret**.

**Fix:**
- Add one helper, e.g. `requireAdmin(req)` that checks a header/cookie against an `ADMIN_API_KEY` (separate from `INGEST_API_KEY`), and call it at the top of every mutating handler. Constant-time compare; refuse if the env var is unset.
- Alternatively add a `middleware.ts` matching `/api/:path*` that allows `GET` through and requires the secret for `POST|PATCH|PUT|DELETE`, with an explicit allowlist for `/api/ingest` (its own key) and the read-only GETs.
- Keep `isAdminMode()` for *UI hiding* only; never rely on it for authorization.

### C2. Admin controls render on **public pages** without `<AdminOnly>` — ✅ ADDRESSED
> **Editor's note (2026-05-28):** `ScoreForm` and `ContinueChainButtons` in
> `runs/[id]/page.tsx` are now wrapped in `<AdminOnly>`. Combined with C1 they're
> both hidden and non-functional on the public deploy.
`RunChallengeButton` *is* wrapped (`challenges/[cSlug]/page.tsx:108`), but on the **run detail page** (`runs/[id]/page.tsx`) neither is:
- `ScoreForm` (line 128) — public visitors see a score slider that PATCHes the run.
- `ContinueChainButtons` (line 144) — public visitors see "Continue chat" / "Resubmit", which call the credit-spending endpoints.

Combined with C1, a visitor can actually use them. Even after C1 is fixed, these should be hidden.

**Fix:** wrap both in `<AdminOnly>`. (Note: because `AdminOnly` keys off `NODE_ENV`, the moment you introduce real auth you'll want `AdminOnly` to read the same session/secret signal, not `NODE_ENV`.)

### C3. `dev.db` is **committed to git** — ✅ ADDRESSED
> **Editor's note (2026-05-28):** Ran `git rm --cached frontend/dev.db` and added
> `dev.db`, `*.db`, `*.db-journal` to `.gitignore`. The working file is kept on
> disk for local dev but no longer tracked. (History still contains it — run
> `git filter-repo` before making the repo public if that matters.) Note the
> deploy never includes the DB anyway: production uses a remote Turso DB.
`.gitignore` ignores `prisma/dev.db` but **not** the root `frontend/dev.db`, which is the database actually in use (`DATABASE_URL="file:./dev.db"`). `git ls-files` confirms `dev.db` (1.5 MB) is tracked.

Consequences:
- All benchmark data — including raw OpenRouter response blobs in `Turn.rawResponse` — is in the repo history.
- Every local run dirties the working tree and produces noisy binary diffs.
- If the repo is ever pushed publicly, the DB contents (and anything sensitive captured in responses) leak.

**Fix:**
```
git rm --cached frontend/dev.db
echo "dev.db" >> frontend/.gitignore   # or /dev.db, and *.db
```
Consider `git filter-repo` if the history needs scrubbing before going public.

### C4. `iframe`/`html` artifacts use an **unsafe sandbox** — ✅ ADDRESSED
> **Editor's note (2026-05-28):** `ArtifactViewer.tsx` sandbox changed from
> `"allow-scripts allow-same-origin"` to `"allow-scripts"`. Scripts still run but
> in a null origin, so framed content can no longer reach the parent origin.
> `next.config.ts` also now sends baseline security headers (see L6).
`ArtifactViewer.tsx:92` renders model/ingest-supplied HTML via `srcDoc` with:
```jsx
sandbox="allow-scripts allow-same-origin"
```
Per the HTML spec, `allow-scripts` + `allow-same-origin` together effectively disables the sandbox: the framed document runs scripts **in your origin**, so it can read `localStorage`/cookies and call your (currently unauthenticated, per C1) admin APIs. Since artifact `content` can originate from a model response or an external `/api/ingest` payload, this is a stored-XSS vector on the public site.

**Fix:** for untrusted HTML drop `allow-same-origin` (keep just `allow-scripts`, or neither). If you need same-origin for trusted previews, store a per-artifact "trusted" flag set only by the admin and default to the locked-down sandbox.

---

## 🟠 High — correctness / data integrity

### H1. The retry-penalty feature is **dead code** — ✅ ADDRESSED
> **Editor's note (2026-05-28):** Resolved via **option 2 (delete)**. Removed
> `calculateFinalScore` from `scoring.ts`, the `retryPenaltyPct` column from the
> schema (migration `20260528120000_remove_retry_penalty`), the seed values, the
> new/edit challenge form fields, the create/patch API handlers, and the
> challenge-page config card. Scoring is now explicitly the scorer's single
> holistic judgment; the turn/sample count is surfaced as context instead (run
> header `ChainBadge`, a new Turns/Samples metadata card, and the challenge
> config panel). Rationale + the full scoring/comparison model are written up in
> `docs/ABOUT_SCORING_AND_COMPARING_MODELS.md`.
`calculateFinalScore(rawScore, turnNumber, retryPenaltyPct)` (`src/lib/scoring.ts:28`) is defined and exported but **never called** (verified by grep). The schema documents `retryPenaltyPct` ("percentage deducted per turn beyond the first, chat mode only"), the seed sets per-challenge values (15/20/10), and the chain-mode docs lean on it — but `ScoreForm.tsx:28` saves `finalScore = score` (the raw slider) with no penalty applied.

So a model that needed 3 chat turns scores identically to one that nailed it in one. The headline differentiator of "chat" vs "single" mode isn't reflected in the score.

**Fix:** decide the intent.
- If penalties are wanted: when saving a `chat`-mode run, compute `finalScore = calculateFinalScore(rawSlider, turnCount, challenge.retryPenaltyPct)` server-side in `PATCH /api/runs/[id]`, and surface the breakdown in the UI.
- If not: delete `calculateFinalScore` + `retryPenaltyPct` from schema/seed/docs to stop implying behavior that doesn't exist.

### H2. No input validation → unhandled `500`s leaking Prisma internals — 🟡 PARTIAL
> **Editor's note (2026-05-28):** Added `src/lib/apiErrors.ts` →
> `isRecordNotFound()`; the DELETE/PATCH handlers (`runs`, `challenges`,
> `benchmarks`, `turns`, `artifacts`) now catch Prisma P2025 and return a clean
> **404**. Added a minimal `title` presence check to `POST /api/challenges` and
> `POST /api/benchmarks`. **Still open:** full schema validation (zod) across all
> bodies, and the ingest `turns[].response` non-null case.
Most write routes parse `await req.json()` and index fields directly with no schema check:
- `api/challenges/route.ts:52` does `body.title.toLowerCase()` — if `title` is missing, `TypeError` → unhandled `500`.
- `api/benchmarks/route.ts:67` — same.
- `DELETE`/`PATCH` on a non-existent `slug`/`id` (`challenges`, `benchmarks`, `runs`, `artifacts`, `turns`) throws Prisma `P2025` → `500` instead of a clean `404`.
- `api/ingest/route.ts:99` maps `turns` and writes `response: t.response`; a turn without `response` violates the non-null column → raw Prisma error in the HTTP body.

**Fix:** add a validation layer (zod is the natural fit) at the top of each handler; wrap Prisma calls so `P2025` → `404`; never return raw error objects to clients in prod.

### H3. Compare view mixes challenges *and* versions silently — ✅ ADDRESSED
> **Editor's note (2026-05-28):** Two fixes in `compare/page.tsx` +
> `CompareView.tsx`:
> 1. The `?runs=` query is now scoped with `challenge: { benchmarkId }`, so an
>    arbitrary id list can no longer pull runs from other benchmarks.
> 2. Each run now carries its `challengeId` + `challenge {title,slug}`.
>    `CompareView` shows a per-chip version label and an amber warning banner
>    whenever the visible selection spans multiple prompt versions ("Scores from
>    different versions may not be directly comparable") or multiple challenges
>    (named in the message — only reachable via `?runs=`).
>
> Not done: hard *grouping* by version (the warning is advisory, not enforced).
`compare/page.tsx`:
- When `?runs=id1,id2` is supplied (line 88), it fetches `where: { id: { in: runIds } }` with **no benchmark/challenge scoping** — runs from any challenge or benchmark can be pulled into this benchmark's compare screen.
- When `?challenge=` is supplied, runs across **different challenge versions** are compared side-by-side. The version chip shows `v1.0` vs `v2.0`, but scores from different prompts are presented as directly comparable — which the whole versioning system (added in `20260428...challenge_versioning`) exists to prevent.

**Fix:** scope `?runs=` to the current benchmark; consider grouping/filtering compare results by `challengeVersionId`, or at least a visual warning when versions differ.

### H4. Concurrent chain requests can break turn numbering
`refine` and `resubmit` both do `count = prisma.turn.count(...)` then `create({ turnNumber: count + 1 })`. Two concurrent POSTs read the same count, both pass the `>= maxTurns` check, and both insert the same `turnNumber`. There is **no unique constraint on `(runId, turnNumber)`** (verified against migrations).

Low risk for a solo dev tool; real once the endpoints are reachable by others (and they currently are — see C1).

**Fix:** add `@@unique([runId, turnNumber])` to `Turn` and wrap the count-check-create in a transaction, or derive `turnNumber` from `max(turnNumber)+1` inside a serializable tx and handle the unique-violation retry.

### H5. SQLite is a poor fit for the production deploy target — 🟡 PARTIAL
> **Editor's note (2026-05-28):** `src/lib/db.ts` now reads `DATABASE_AUTH_TOKEN`
> and passes it to the libSQL adapter, so pointing `DATABASE_URL` at a
> `libsql://…turso.io` DB works with no code change. The default fallback was
> also corrected to `file:./dev.db` (was the empty `prisma/dev.db`). The deploy
> playbook (`docs/DEPLOY_DETAILS.md`) documents the Turso model (local dev writes,
> Vercel reads the same remote DB).
>
> **Update (2026-05-29):** Settled on a **separate dev/prod** model: local dev
> stays on `file:./dev.db`; the Turso DB
> (`libsql://jbenchmarks-johanna0709…turso.io`) is updated only by an explicit
> snapshot publish. Turso is provisioned, **migrated**, and **seeded with a first
> snapshot** (432 rows across 10 tables mirrored from `dev.db`).
>
> Prisma 7's `migrate deploy` can't target `libsql://` (rejects the scheme,
> requires `datasource.url`), so two scripts handle it over the libSQL protocol
> with Prisma-compatible checksum bookkeeping (both idempotent):
> - `pnpm db:deploy-turso` (`scripts/migrate-turso.mjs`) — schema only.
> - `pnpm db:publish-snapshot` (`scripts/publish-snapshot.mjs`) — migrate +
>   replace all data with `dev.db`'s contents (FK-ordered; `--dry-run` to
>   preview). This is the "go live" command.
>
> The publish target uses dedicated `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`
> env vars, kept separate from the app's runtime `DATABASE_URL` /
> `DATABASE_AUTH_TOKEN` so a publish can't hit local. **Still on you:** set the
> runtime `DATABASE_URL` + `DATABASE_AUTH_TOKEN` in Vercel. Full workflow in
> `docs/DEPLOY_DETAILS.md`.
`schema.prisma` hardcodes `provider = "sqlite"`; `db.ts` wires the libSQL **file** adapter (`file:./dev.db`). On serverless hosts (Vercel/Lambda — the natural deploy for a Next app, and there's an `aws/` SAM dir) the filesystem is ephemeral and effectively read-only, so:
- Writes are lost between invocations or fail outright.
- A file-based SQLite DB can't be the shared source of truth for a public site.

`AGENTS.md` says "swap to PostgreSQL for production," but that's a non-trivial change (provider + adapter + migration dialect), not a config flip.

**Fix:** pick the deploy story explicitly. Easiest given the existing libSQL adapter: use **Turso** (remote libSQL) — change `DATABASE_URL` to the `libsql://…` URL + auth token, keep the adapter. Otherwise move to Postgres (Neon/RDS) and regenerate migrations. Either way, validate before relying on the deploy.

---

## 🟡 Medium — robustness, semantics, footguns

### M1. Three inconsistent `DATABASE_URL` fallbacks — ✅ ADDRESSED (mostly)
> **Editor's note (2026-05-28):** `db.ts` default changed from
> `file:./prisma/dev.db` (the empty 0-byte file) to `file:./dev.db`, matching
> `.env`, `seed.ts`, and `sync-openrouter-models.ts`. The stray empty
> `prisma/dev.db` was deleted. The remaining defaults all resolve to the same
> root `dev.db` now.
- `src/lib/db.ts:7` → `file:./prisma/dev.db`
- `prisma/seed.ts:7` & `scripts/sync-openrouter-models.ts:39` → `<root>/dev.db`
- `prisma.config.ts` → `prisma/dev.db`

A real `dev.db` (1.5 MB) lives at the frontend root; a **0-byte** `prisma/dev.db` also exists. If `DATABASE_URL` is ever unset, the app (`db.ts`) silently opens the empty `prisma/dev.db` while the CLI tools open the real one — "my data vanished" with no error.

**Fix:** one shared constant for the default path; delete the stray empty `prisma/dev.db`.

### M2. `INGEST_API_KEY` auth is fragile — ✅ ADDRESSED
> **Editor's note (2026-05-28):** `api/ingest` now returns **503** when
> `INGEST_API_KEY` is unset (so an empty env var can't authenticate an empty
> header), then compares. (The ingest route is also stripped from the public
> deploy entirely.)
`api/ingest/route.ts:8`: `if (apiKey !== process.env.INGEST_API_KEY)`. If the env var is unset/empty in prod, a request with header `x-api-key: ""` would match an empty string and authenticate. Also a plain `!==` is not constant-time.

**Fix:** refuse all requests when the key isn't configured (`if (!process.env.INGEST_API_KEY) return 503`), then constant-time compare.

### M3. `maxTokens` / `temperature` passed through unvalidated — ✅ ADDRESSED
> **Editor's note (2026-05-28):** `runModel` (`openrouter.ts`) now clamps
> `max_tokens` to `[1, 32000]` and `temperature` to `[0, 2]` for every caller.
`POST /api/runs` forwards `body.maxTokens`/`temperature` straight to `runModel` (`openrouter.ts:182`). No upper bound on `maxTokens` → a caller can request very large (expensive) completions. Compounds C1's financial exposure.

**Fix:** clamp `maxTokens` to a sane ceiling; validate `temperature ∈ [0,2]`.

### M4. Run `durationMs` semantics are inconsistent across turns
`POST /api/runs` sets `durationMs` = turn-1 wall clock. `refine`/`resubmit` then `{ increment: result.durationMs }`, turning it into "sum of per-turn latencies," which is neither wall-clock-of-run nor obviously meaningful for samplers (where samples may be issued minutes apart). The run-detail and compare UIs present it as a single "Duration."

**Fix:** decide on one definition (e.g., sum of turn latencies, labeled "compute time") and label it; or compute wall-clock as `completedAt − startedAt`.

### M5. "Top model" metric is an average of per-challenge maxima
`GET /api/benchmarks` includes only the single highest-score run per challenge (`take: 1`, `route.ts:9-19`) and then averages those across challenges (`route.ts:24-43`). The label implies "highest average score" but the inputs are already per-challenge bests, so the number overstates typical performance and ignores models that ran some challenges but not others.

**Fix:** if you want a true average, fetch all completed scored runs and average per model per challenge first; document whatever metric you choose.

### M6. Sampler resubmit prompt fallback ignores the version snapshot
`resubmit/route.ts:57`: `openingPrompt = firstTurn?.userMessage ?? run.challenge.openingPrompt`. The first branch is correct (verbatim, version-pinned). The fallback uses the challenge's **current** `openingPrompt`, which may differ from the version the run was started against. Only hit when turn-1 is missing, but then the sample silently diverges from the rest of the run.

**Fix:** fall back to `run.challengeVersion.openingPrompt`, not the live challenge prompt.

### M7. `PATCH /api/challenges` can leave `chainMode`/`maxTurns` inconsistent
Switching `chainMode` to `chat`/`sampler` doesn't bump `maxTurns` off its `single` default of 1, so the new mode can't actually add turns until `maxTurns` is also edited. The POST route computes sensible per-mode defaults (`route.ts:80`) but PATCH doesn't.

**Fix:** on a `chainMode` transition where the caller didn't pass `maxTurns`, apply the same per-mode default.

### M8. A failed image upload still reports a "completed" run
`runs/route.ts:193-206` (and the same block in refine/resubmit): if S3 upload throws, it records a `text` artifact "Image upload failed" but the run is still marked `completed`. For an image challenge, the run looks done but has no image. Reasonable as a soft-fail, but there's no status signal that the artifact is missing.

**Fix:** at least surface a per-run warning flag, or a distinct artifact type the UI styles as an error.

---

## 🟢 Low — polish, dead weight, DX

- **L1. ✅** `prisma/dev.db` (0 bytes) — deleted (see M1).
- **L2.** `numericToSubjective` thresholds (`scoring.ts:18`) aren't the inverse of `SUBJECTIVE_SCALE` (e.g. excellent=95 but the band starts at ≥90). Probably intentional banding, but worth a comment so it's not "fixed" later by mistake.
- **L3.** Lots of stale handoff/planning markdown at both repo root and in `frontend/` (`HANDOFF.md`, `HANDOFF_ERROR.md`, `docs/design/ATTEMPT_TO_TURN.md`, `docs/design/CHANGES_20260421.md`, `docs/design/PROMPT_ALLOW_MULTITURN_CHAT_FOR_BENCHMARKS.md`, `docs/RETRIEVE_ALL_OPENROUTER_MODELS.md`, etc.). Consider moving to a `docs/` folder so the working tree stays legible.
- **L4.** `{{variable}}` interpolation is referenced as TODO in the schema and `runs/route.ts:118` but unimplemented — placeholders in a prompt are sent literally. Either implement or drop the promise from the comments.
- **L5.** `openrouter.ts` defaults `temperature: 0.7` even for image/tts requests; some image models reject `temperature`. Consider omitting it for non-text modalities.
- **L6. ✅ (partial)** `next.config.ts` was empty. Now sets `poweredByHeader:
  false` and baseline security headers (`X-Content-Type-Options`,
  `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`). A full CSP and
  `images` config are still worth adding. (Note: this Next version does **not**
  run ESLint during `next build` — verified in `node_modules/next/dist/build` —
  so the two pre-existing `react-hooks/set-state-in-effect` errors in `Nav.tsx` /
  `ModelPickerModal.tsx` won't block the Vercel build. Still worth fixing.)
- **L7.** No tests anywhere. The pure functions are the cheap, high-value targets: `scoring.ts` (esp. if H1 is wired up), `youtube.ts` parsing, `models.ts` `formatPricePerMillion`/`serializeModel`, and `openrouter.ts` `extractImages`/`resolveModalities`.
- **L8.** No rate limiting on any route. Even post-auth, a per-IP limit on the run endpoints is cheap insurance.

---

## Things that are done well (so they don't get "refactored" away)

- **Markdown rendering is safe** — `Markdown.tsx` uses `react-markdown` + `remark-gfm` with **no** `rehype-raw`, so model output HTML is escaped. (Contrast with the iframe artifact path, C4.)
- **Failed runs are cleanly quarantined** — `errorMessage`/`externalMeta` kept separate from `scoreNotes`, excluded from leaderboards, unscoreable (`runs/[id]/route.ts:47`, run page `isFailed` handling). Good separation of "transport failure" vs "bad model output."
- **Challenge versioning** — immutable `ChallengeVersion` snapshots with runs pinned to a version is the right design for keeping old results interpretable; the prompt-change → mandatory `versionBump` + `changeNote` flow in `PATCH` is enforced server-side.
- **OpenRouter provenance capture** — `openrouterId`/`providerName`/`resolvedModel`/`finishReason` + raw payload give real traceability and billing reconciliation.
- **`resolveModalities`** — the intersection logic with a sensible cache-miss fallback is a thoughtful handling of OpenRouter's modality quirks.
- **Defensive JSON parsing** — `safeParse` in `models.ts`, try/catch around `messages`/`metadata` parsing in refine and ArtifactViewer.

---

## Suggested order of attack

1. ~~**C1 + C2** — lock the mutating APIs and hide the admin UI.~~ ✅ done (runtime gate + UI gating + deploy-time strip).
2. ~~**C3** — get `dev.db` out of git.~~ ✅ done (untracked + ignored; history scrub still optional).
3. ~~**C4** — fix the iframe sandbox.~~ ✅ done.
4. **H5** — settle the production database story. 🟡 Turso support + docs landed; **provision + migrate the Turso DB** and set `DATABASE_URL`/`DATABASE_AUTH_TOKEN` in Vercel.
5. ~~**H1** — decide whether retry penalties are real; wire up or delete.~~ ✅ done (deleted; scoring is holistic + turn count shown as context).
6. ~~**H3**~~ ✅ done. **H4**, then the remaining Medium/Low items as time allows.

### Deploy pipeline (new, 2026-05-28)
`scripts/publish-deploy.mjs` + `docs/DEPLOY_DETAILS.md` mirror the johanna-showcase
setup. The deploy repo gets the app minus admin routes/pages. `package.json`
`build` is now `prisma generate && next build` so Vercel can build the Prisma
client (its output dir is gitignored). Remaining one-time steps (deploy repo,
Vercel project, Turso DB) are in `docs/DEPLOY_DETAILS.md`.

> **Verify before first deploy:** run `pnpm build` once locally against the
> production target to confirm the modified Next 16 + `prisma generate` chain
> builds cleanly. (Not run as part of this pass — `tsc --noEmit` and `eslint`
> on the edited files both pass; a full `next build` was not executed here.)
