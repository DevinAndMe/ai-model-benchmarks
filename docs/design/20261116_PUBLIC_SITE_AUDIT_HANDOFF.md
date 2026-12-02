# Public site audit, 2026-11-16: handoff for implementation

Audit of https://benchmarks.johannahendrix.com/ before the first mention to YouTube viewers.
Scope: navigation, visible bugs, anything that reads as careless, SEO, and feature/UI ideas.
Out of scope: challenge prompts, answer keys and scores (they cannot change without dropping runs).

Read `AGENTS.md` first: this Next.js version differs from older ones, and the caching items below
depend on the docs in `node_modules/next/dist/docs/`.

Deploying any fix is two steps (code via `pnpm publish-deploy`, data via the Turso migration); see the
memory note "Deploy is two steps". Back up `frontend/dev.db` to `[local path]` before any DB edit.

## How this was checked

- Crawl of 1,500 live URLs with a script: all 504 sitemap URLs plus pages linked from them. Every one
  returned HTTP 200. The crawl stopped at the 1,500 cap, so some linked pages were not fetched.
- 18 page types opened in headless Chrome at 1440x900 and 390x844: screenshots, console errors,
  failed requests, horizontal overflow.
- Code reading for the write/admin surface and for the source of each text bug.

Not checked: clicking through interactive behavior (opening an answer row, the Compare selector, the
model search box), real phones, Safari, Firefox, Lighthouse scores.

## What passed

- No page overflows horizontally at 390 px. No broken images. No failed requests on any real page.
- Admin pages and `/api/admin/*` return 404 on the live site. Every POST/PUT/PATCH/DELETE handler is
  either stripped by `scripts/publish-deploy.mjs` or behind `adminGate()` / `isAdminMode()` /
  `isAdminModeRequest()`. Live DELETE and PATCH calls against nonexistent IDs returned 404.
- The public JSON holds only `visibility: public` rows. No API keys, no local paths, no Controversial
  benchmark; `/benchmarks/controversial` is a 404.
- Model-written HTML renders in `sandbox="allow-scripts"` frames without same-origin access.
- http redirects to https, trailing slashes redirect, canonicals are correct (round pages with `?v=`
  point at the bare URL), `robots.txt` and `sitemap.xml` are valid, OG images render, the home page
  and video pages carry JSON-LD.

## A. Visible bugs (fix before or right after the announcement)

| # | Where | What a visitor sees | Pointer |
|---|-------|---------------------|---------|
| A1 | Model pages, Pricing table. 77 of the 556 crawled model pages, e.g. `/models/openai/gpt-5.5-pro`, `/models/anthropic/claude-haiku-5.5` | A row reading `overrides  [object Object]  —` | `src/app/models/[...id]/page.tsx`, pricing table near line 355. Skip non-scalar pricing fields or render them as a nested list. |
| A2 | Same table, e.g. `/models/anthropic/claude-opus-5.5` | `web_search 0.01` shown as `$10000` per million. The field is a per-request price. | Same file. Apply the per-million column only to token-priced fields (prompt, completion, cache read/write, reasoning); label the rest "per request". |
| A3 | `/models` list, rows "Auto Router" and "Auto Code" | In and Out prices of `$-1000000.000` | `src/app/models/ModelsList.tsx`. OpenRouter uses -1 for variable pricing; show "varies". Check the detail pages for the same value. |
| A4 | `/models`, both viewports | Console error: Minified React error #418 (hydration text mismatch) | Probable cause, not confirmed: `new Date(...).toLocaleDateString()` at `ModelsList.tsx:191` formats on the server in UTC and on the client in the visitor's locale and time zone. Same call at `models/[...id]/page.tsx:186-187`. Use one fixed formatter (`en-US`, `timeZone: "UTC"`), in the "Nov 12, 2026" style the rest of the site uses instead of `11/12/2026`. |
| A5 | Every model page with answers | "27 answersin this database." | `src/components/ModelRounds.tsx:59`. A space is lost at a JSX line break. |
| A6 | Video pages, meta description and JSON-LD, e.g. `/videos/ernie-5.5-flash-preview-vs-glm-5.3-flash` | "ERNIE-5.5-Flash-Preview, ERNIE-5.5-Flash-Preview tested in 14 benchmark rounds" | `src/app/videos/[slug]/page.tsx:41`. The paid and `:free` variants share a display name; dedupe the names. |
| A7 | Header, every page from 640 px up | A ticking clock, "November 16 at 9:22 a.m.", in monospace | `LocalClock` in `src/components/Nav.tsx`. It is a recording aid (proof a take was not cut). Render it only when `isAdminMode()`. |
| A8 | Phone header inside a benchmark | Four unlabeled icons (Videos, Models, Overview, Challenges). Runs and Compare do not appear in the 390 px screenshot, Home is gone, and the first icon touches the "Benchmarks" wordmark. | `Nav.tsx`. Confirm whether Runs/Compare are clipped or hidden on purpose, then give the phone layout a second row or a menu with labels. |
| A9 | Phone run page, e.g. `/benchmarks/coding/runs/cmulot90x000748unvge2k1ry` | Title row "Run Detail / Completed / model / 95 Excellent" is squeezed and the score badge is cut off at the right edge. Below it, full-width video cards stack for several screens before the answer; the page is 7,750 px tall. | `src/app/benchmarks/[slug]/runs/[id]/page.tsx`. Wrap the title row. Put the video list in a horizontal scroller, or collapse it after the first card, or move it below the answer. The same stacking occurs on the benchmark overview (four cards before "Rounds") and round pages. |
| A10 | Missing challenge, round, run or model, e.g. `/benchmarks/coding/challenges/nope`, `/models/nope/nope`, `/benchmarks/coding/runs/nope` | HTTP 200 with a "not found" title. The visible page is the unstyled default Next 404 in a different font with no link back. | The 200 comes from `loading.tsx` streaming the shell before `notFound()` runs. Options: validate the slug in `generateMetadata` or the layout before streaming, or drop `loading.tsx` on those segments. Add a styled `not-found.tsx` at the app root with links to Home, Videos and Models. `/benchmarks/nope` and `/videos/nope` already return 404. |
| A11 | `/benchmarks/coding/scoreboard` and every benchmark except Small Models | "Coding scoreboard ... No graded runs yet." | `src/app/benchmarks/[slug]/scoreboard/page.tsx:218`. Call `notFound()` when a benchmark has no scoreboard data. |

## B. Things a critical viewer could point at

- **B1. Averages over different subsets.** The "Scores" table on `/benchmarks/coding` ranks
  `gpt-6.1-sol-pro` first on an average of 88 with three of the seven visible columns scored, and
  ranks `ernie-5.5-flash-preview:free` on a single score. Show the count behind each average
  ("88 over 3"), and either require a minimum coverage for a rank or sort uncovered models into a
  separate unranked block. State the rule in the table caption.
- **B2. Round dates disagree.** The benchmark overview lists "Two kilobytes, Nov 12, 2026"; the round
  page says "Recorded August 16, 2026" and the URL contains `2026-08-16`. Label the overview date
  "last answer added", or show both.
- **B3. Repeated rows with no distinguishing label.** On a model page the same challenge appears two
  or three times (Opus 5.5: "Spinning cat meme" three times, "The spec that can't be built" twice on
  the same date). Add the effort setting or a take number to each row.
- **B4. `/models` is the whole OpenRouter catalog.** It reports 841 models, renders 544 rows, weighs
  1.7 MB of HTML (139 KB compressed) and is 33,500 px tall. Nothing marks which models have answers
  on this site. Add an "answers" count column, default the list to models with answers, and offer
  "all catalog models" as a filter. Paginate or virtualize the rest. Free models show "—" for price;
  show "free".
- **B5. Internal wording on public pages.** "Run Detail" as the h1 of every run page (use
  "Claude Opus 5.5 on Neon Unicorn Frappuccino"); "Cache last refreshed"; "canonical: ..." under the
  model name; "in this database"; and in `runs/[id]/not-found.tsx:30`, "the link came from a
  different database".
- **B6. Layout inconsistency.** `/benchmarks/*/compare` spans the full window while every other page
  sits in the 1216 px container, so the title jumps left when the tab is opened. Its empty state asks
  for a challenge; preselect the newest one.
- **B7. Home page cards.** "Small Models" has no title color and no dot; the other 13 do. "Home Turf"
  sorts last, after "Visual Generation", while the rest are alphabetical.
- **B8. British spelling.** "judgement" appears in the Psychology & Business Acumen and Real Life
  Challenges descriptions on the home page. These are benchmark descriptions in the DB, not prompts,
  so they can change to "judgment" without touching runs.
- **B9. Model description is cut with "…"** on model pages and cannot be expanded.
- **B10. Two h1 elements** on 42 challenge pages (e.g. `/benchmarks/coding/challenges/rosebud-2045`),
  probably a `#` heading inside rendered prompt Markdown. Demote Markdown headings by one level.
- **B11. Small touch targets.** 148 links under 24 px tall on `/benchmarks/coding` (the model chips),
  204 on `/benchmarks/coding/runs`. Some pages use 10 px text.

## C. Public JSON endpoints (decision needed from Johanna)

`/api/challenges` (903 KB) and `/api/runs` (2.4 MB, 100 runs) answer anyone, uncached
(`max-age=0, must-revalidate`), on every request. They return fields no public page displays as far as
the audit could tell: `judgeNotes`, `keepPrivate`, `hideFromRatings`, `reviewModel`, `batchId`,
`billingMode`, `externalMeta`, `manualNotes`, `errorMessage`. Nothing secret was found in them.

Check which public pages call these routes. If none do, strip the GET handlers from the public deploy
the same way the admin routes are stripped. If some do, return only the fields the page uses and add
`s-maxage`. Whether judge notes should be publicly readable is Johanna's call.

## D. Performance and caching

Every HTML response carries `Cache-Control: private, no-cache, no-store` and `X-Vercel-Cache: MISS`;
most page files declare `export const dynamic = "force-dynamic"`. Each visit runs the queries against
Turso. Measured server times: 0.6 to 2.2 s for the home page, up to 1.9 s for video and challenge
pages. The data only changes when a snapshot is published.

- Cache public pages at the edge and revalidate on publish (time-based revalidation or an on-demand
  revalidate call from the publish step). Read the caching guide in `node_modules/next/dist/docs/`
  for the mechanism this version uses before choosing one. `force-dynamic` must stay in admin mode,
  where the DB changes under the page.
- `/videos` is 556 KB of HTML and 32,800 px tall on a phone: 48 videos, each with its rounds
  expanded. Show the video grid first and load rounds on the video page, or collapse them.
- `/benchmarks/coding` is 371 KB; challenge pages reach 302 KB.

## E. SEO

- **E1. Thin catalog pages.** 416 crawled model pages exist only because the model is in the
  OpenRouter catalog; they have no answers and repeat OpenRouter's description. They are indexable
  and linked from `/models`. Add `robots: noindex` to model pages with zero public answers. The
  sitemap already lists only models with answers.
- **E2. Title length.** 1,432 of 1,500 titles exceed 65 characters. The suffix " | Johanna Benchmarks"
  uses 21. Shorten templates, e.g. "Two kilobytes: 58 models compared | Johanna Benchmarks".
- **E3. Soft 404s** (A10) should return real 404s.
- **E4. Structured data.** Add `BreadcrumbList` to benchmark, challenge, round, run and model pages.
  Fix the duplicated name in the `VideoObject` description (A6). Run the video and model pages
  through Google's Rich Results Test.
- **E5. Sitemap.** 361 of 504 entries carry `lastmod`; add it to the rest.
- **E6. "X vs Y" pages.** Video titles and search queries take the form "Model A vs Model B". A page
  per model pair with shared rounds, scores and cost side by side would match those queries (see F3).
- **E7. An About / Methodology page.** Who scores, what 95 "Excellent" and 30 "Bad" mean, which
  rounds are auto-graded, that costs are the price on the day of the run, that unscored answers are
  listed below scored ones. Link it from the footer. It also answers the questions a skeptical viewer
  asks first.
- **E8. Off-site, for Johanna.** Add the property to Google Search Console and submit the sitemap;
  link the site from the channel's About tab, video descriptions and johannahendrix.com.

## F. Feature and UI ideas

1. **Search in the header** across models, challenges and videos.
2. **Leaderboard per benchmark** with the coverage rule from B1, plus a cost-versus-score scatter
   plot. Use the `dataviz` skill conventions if charts are added.
3. **Head-to-head page** for two models: shared rounds, win/loss/tie count, total cost, links to each
   answer.
4. **Thumbnails for coding answers.** `pnpm grade-capture` already saves screenshots; show one per
   answer row on round pages so a visitor sees results before opening anything.
5. **Sort controls on round pages**: score, cost, output tokens, duration. The current order is
   fixed at "score, then cost".
6. **"Copy prompt" and "Copy answer" buttons**, and a stable link to one answer within a round.
7. **Deep links into the video** at the moment a round is shown, where timestamps are known.
8. **Snapshot date in the footer** ("Data as of Nov 14, 2026") in place of the header clock.
9. **RSS/Atom feed** of new videos and rounds.
10. **Previous / next answer** navigation on run pages, with arrow keys.
11. **Privacy-friendly analytics** (e.g. Vercel Web Analytics) to see which pages viewers open.
12. **Explain score-less rows.** Many answers on a round page have no score; a one-line caption
    ("not scored: shown in the video only") removes the question.

## Suggested order

1. A1 to A7 and A11: small, text-level or one-line fixes.
2. A8 to A10: phone layout and 404s.
3. D caching, then C.
4. B1 to B5, then E1 to E5.
5. Remaining B items, E6, E7, and section F as separate pieces of work.

## Verifying a fix on the live site

The audit scripts are in a temp folder and may be gone. The checks are simple to recreate:
fetch every `<loc>` in `/sitemap.xml`, assert HTTP 200, and search the tag-stripped text for
`[object Object]`, `$-1`, `$10000` and `answersin`; then open `/models` in Chrome and confirm the
console is free of React error #418.
