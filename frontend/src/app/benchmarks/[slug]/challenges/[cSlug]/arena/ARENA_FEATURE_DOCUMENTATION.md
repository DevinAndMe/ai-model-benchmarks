# Arena — feature documentation

Reference notes for anyone (human or AI) about to modify the Arena. Written so a
fresh session can change design, fix bugs, or add features without re-deriving
how the whole thing hangs together. Update this file when the shape of the
feature changes.

> ⚠️ **Repo-wide caveat (see `AGENTS.md`):** this project runs a *modified* build
> of Next.js with breaking changes vs. what you may remember. Before writing
> framework-level code (routing, server components, `params`, caching,
> `route.ts` handlers), read the relevant guide in
> `node_modules/next/dist/docs/`. The Arena UI itself is plain React + Tailwind,
> so most edits here don't touch that surface.

---

## 1. What the Arena is

A **record-the-video / livestream tool.** You fan one input out to many models
**at once** and watch the answers stream into side-by-side columns under one
shared prompt. Nothing to copy-paste on camera.

The input UI adapts to the challenge's `type` (four **input modes**):

| Challenge type | Input mode | Section 1 UI |
|---|---|---|
| `vision-frame` (and retired `vision-video` / `vision`) | `video` | "Frame source": load a local video, scrub/frame-step, grab a frame (or fall back to a still) |
| `vision-image` | `image` | "Image": load a single still image |
| `vision-clip` | `clip` | "Clip": grab your latest recording in one click, or pick a short video/audio file — the whole thing is uploaded and sent, no frame grab |
| everything else (`text`, `code`, `image`, …) | `none` | no input section at all — the locked prompt is the whole input |

The mapping lives in `arenaInputMode()` (`arenaShared.ts`), which normalises
retired stored values first — the view never switches on a type string itself.

Note `vision-frame` and `vision-clip` are opposites despite both starting from a
video: `vision-frame` reduces one to *one still* before anything leaves the
browser (so it only needs an image-input model, and is really image evaluation —
which is why it is no longer called `vision-video`), while `vision-clip` sends
the *whole file* (so it needs a video- or audio-input model, a far smaller
catalog). Two
code flags separate them — `needsImage` covers the still-image paths (canvas,
frame grab, lightbox), `needsInput` covers "this challenge attaches something".

In `none` mode every media affordance disappears (input section, the media cell
in the exact-input panel, the guard before Run, the media token overhead in the
cost estimate) and the model picker is filtered for the challenge type instead
of image-input models (`arenaCatalogQuery` in `arenaShared.ts`).

Live URL (dev):
`/benchmarks/<benchmarkSlug>/challenges/<challengeSlug>/arena`
e.g. `…/benchmarks/vision-perception/challenges/car-identification/arena`

**Admin-only as a tool; public as a viewer.** Running it spends OpenRouter
credits and writes `Run` rows, so every control is admin-only. Since 2026-11-21
the public deploy serves `…/arena?session=<id>` as a **read-only** view of one
published round (§6, §8aa); without `?session=` it 404s there.

---

## 2. Files

| File | Role |
|------|------|
| `page.tsx` | Server component. Admin-gates (`isAdminMode()` → `notFound()`), loads the challenge from Prisma, passes plain props to `ArenaView`. Also handles **session restore**: `?session=<arenaSessionId>` reloads that fan-out's runs (deduped per model, retries win), maps them to `RunResult`s, finds the input-frame artifact's S3 URL, and passes it all as `initialSession`. `export const dynamic = "force-dynamic"`. |
| `ArenaView.tsx` | **The whole client UI.** All state, frame capture, fan-out, and every sub-component (result columns, modals, lightbox) live here in one `"use client"` file. Exports the `RunResult` / `RestoredSession` types `page.tsx` builds props with. |
| `history/page.tsx` | **Arena history.** Server component listing past fan-outs for this challenge (grouped by `Run.arenaSessionId`, newest first: frame thumbnail, date, model badges, finished/failed + public counts, snippet). Each card links back to `arena?session=<id>`. Admin-gated like the arena. |
| `ModelBrowserModal.tsx` | The large "Browse" model picker (list + detail pane) opened from the Models section. Talks to `/api/admin/models` using the `catalogQuery` prop (`arenaCatalogQuery(challengeType)` from `ArenaView`), so it offers the same challenge-type-appropriate catalog as the inline list. Backdrop is `z-[110]` — above the `Zoomable` overlay (`z-[100]`) so Browse works from inside the enlarged Models panel. |
| `ARENA_FEATURE_DOCUMENTATION.md` | This file. |

**Ways back into a finished round.** The `History` link in the arena's own
header, and **"Arena history (past fan-outs)"** on the challenge detail page
directly under "Open Arena (fan-out)" (added because the header link meant
opening the run screen just to look at rounds already run), both land on the
history page. **"Recent Arena Lineups"** — home page, and near the top of every
benchmark page — skips the list entirely and restores a round in one click.

Outside this directory:

- `@/lib/recentArenaLineups.ts` + `@/components/RecentArenaLineups.tsx` — the
  **Recent Arena Lineups** section: the 12 most recently *grown* rounds (3 shown,
  the rest behind "Show N more"), each row a link to `arena?session=<id>`. Used
  twice — `app/page.tsx` unscoped, and `benchmarks/[slug]/page.tsx` above the
  ratings matrix with `loadRecentArenaLineups(n, slug)` and
  `showBenchmark={false}`, since the page heading already names the benchmark.
  The sort key is the moment the **newest column joined** — per model, the first
  `Run` for it; per session, the newest of those — not `max(createdAt)`. Rounds
  here are filled in over days as models land, and a retry writes a second `Run`
  for a model already in the lineup, so `max(createdAt)` would rank re-running
  yesterday's failures as the round changing. Admin-gated at both call sites; the
  public deploy never runs the query. The home page also passes `withinHours: 12`
  and `tilesForHours`: every round with a run in the last 12 hours, at least 12
  in all, shown as 3 full rows and then tiles (2 to 6 per row by window width),
  with nothing collapsed.

Shared components/libs the Arena leans on (elsewhere in the tree):

- `@/components/ModelBadge` — colored pill for a model id (`shortName` + hash color).
- `@/components/Markdown` — renders model answers / the locked prompt.
- `@/components/Zoomable` — wraps a panel to make it click-to-enlarge (CSS `zoom`, not transform) for screen recording. Wraps the "exact input" panel.
- `@/components/CopyButton` — one-click copy of an answer, admin-only, self-gating (§8r).
- `@/components/PagePreview` — a returned page's live iframe plus its Open / Save / Copy strip; `PageActions` is the strip alone (§8r). Sits on `@/lib/pageLaunch`.
- `@/lib/uploadMultipart` — browser→S3 multipart upload client (`uploadFileViaMultipart`).
- `@/lib/scriptModels` — the **second provider**: `script/…` model ids that run a
  local Python CLI (fal.ai / Replicate) instead of OpenRouter. See §8e.
- `@/lib/openrouter` — OpenRouter itself is **two endpoints**, picked per model by
  `usesImagesEndpoint()`: chat/completions for everything that outputs text, and
  `POST /api/v1/images` for image-only models (Flux 2, Seedream, GPT-Image, …).
  `runModel` dispatches internally, so callers never choose. See §8f.

APIs it calls:

- `POST /api/runs` — run one challenge against one model (see §5).
- `PATCH /api/runs/<id>` — `{ finalScore, scoreLabel, scoreNotes }`, the same
  endpoint the run detail page's `ScoreForm` uses. Backs the arena's own rating
  bar (§8g). Refuses to score a `failed` run (400), which is why only finished
  columns offer it.
- `POST /api/publish` — `{ visibility, runIds?, challengeIds? }`, the same
  endpoint the `/publish` screen uses. Backs the arena's inline publish controls
  (§8i): one call for a single column's toggle, one for "Publish all", one for
  the challenge itself. Marks rows only — the public site sees nothing until
  `pnpm db:publish-snapshot`.
- `GET  /api/admin/models?<arenaCatalogQuery(challengeType)>&limit=1000` — populate
  the model pickers (inline list and Browse modal). The response comes back in
  **picker rank order** (`rankCatalog` in `lib/models.ts`): router aliases
  (`~vendor/…-latest`, group "Router") always last, vendors as blocks (most
  recently active first), latest parsed version number first within a vendor —
  so e.g. `gemini-3.5-flash` tops a "gemini" filter even though older 3.1
  variants were *listed* on OpenRouter more recently.
- `POST /api/uploads/{start,part,complete}` — via `uploadFileViaMultipart`, to push the grabbed frame to S3.
- `GET/PUT /api/admin/arena-preset` — the user-saved "Preset lineup", stored
  **per bucket** (`text` / `vision` / `image` / `audio`).
  `GET ?bucket=image` → `{ lineup: string[] | null }`; `GET` without the param →
  `{ lineups: { … } }`. `PUT` takes `{ bucket, lineup }` and replaces just that
  bucket. Backed by a plain gitignored JSON file
  (`frontend/data/arena-preset.json`, shape `{ lineups, savedAt }`) — fine
  because the app only runs locally in dev mode. Nothing saved for a bucket →
  `GET` returns `lineup: null` and the client keeps the built-in
  `PRESET_BUCKETS` fallback from `arenaShared.ts`. (Reading also accepts the
  pre-bucket `{ lineup: [...] }` shape, mapping it to `text`.)

---

## 3. End-to-end data flow

```
Load local video (stays on your machine)
  └─ scrub / frame-step / "Grab current frame" / "Random"      [<video> + hidden <canvas>]
       └─ drawScaledToFrame(): downscale long edge ≤ MAX_FRAME_EDGE (1536px),
          re-encode JPEG @0.9 → frameBlobRef (Blob) + frameUrl (object URL preview)
  └─ OR "Use an image": same downscale path via an <img>

Run on all N models
  └─ upload frameBlobRef ONCE via multipart → one S3 publicUrl (imageUrl)
       (stashed in lastAttachRef so "Retry failed" reuses it, no re-upload)
  └─ Promise.allSettled( runOne(model, attachment) for each selected model )
       └─ POST /api/runs { challengeId, model, maxTokens, temperature, inputImageUrls:[imageUrl] }
            └─ patchResult(model, …) as each returns → columns update live
```

Key point: the **video never leaves the browser** — only the single grabbed,
downscaled frame is uploaded. `MAX_FRAME_EDGE = 1536` trims upload size / latency
/ per-image token cost; vision models tile+cap anyway so there's no real accuracy
loss for "what cars are these".

`clip` mode (`vision-clip`) is the exception to that key point — there the whole
file *is* the input:

```
Load a clip (video or audio)                       [<video>/<audio> + object URL]
  └─ clipFile (File) + clipKind ("video"|"audio") + clipSeconds (from metadata)
     nothing is re-encoded: a browser can't transcode without a wasm encoder,
     and re-encoding would destroy the audio track being tested

  ── OR "Grab latest recording" ──────────────────────────────────────────
  └─ POST /api/admin/latest-clip → server reads the newest file in
     CLIP_SOURCE_DIR and PUTs it to S3 itself, returns { url, kind, … }
       └─ clipFile stays null (nothing local to upload), clipUrl = the S3 URL,
          lastAttachRef primed so Run uses it directly

Run on all N models
  └─ upload clipFile ONCE via multipart → S3 publicUrl        [progress shown]
     (skipped entirely when the clip was grabbed — already on S3)
  └─ POST /api/runs { …, inputVideoUrls:[url] }   ← video clip
     POST /api/runs { …, inputAudioUrls:[url] }   ← audio clip
```

The two clip kinds diverge **server-side**, because OpenRouter's contract is not
symmetric: video is sent as a `video_url` part (the provider fetches the URL, so
the S3 object must be publicly readable — it is), while audio has **no URL form
at all** and must be inlined as base64. `lib/mediaInput.ts` does that fetch-and-
encode, capped at `MAX_INLINE_AUDIO_BYTES` (20 MB). A video's own audio track
rides along inside the file: models with audio input (Gemini) hear it, video-only
ones (Qwen3.x-VL) report no audio.

---

## 4. `ArenaView` internals

### Props (from `page.tsx`)
`benchmarkSlug, challengeId, challengeSlug, challengeTitle, challengeType,
scoringMethod, openingPrompt, versionLabel`. `scoringMethod`
(`"numeric" | "subjective"`, straight off the `Challenge`) picks which rating
control the large view shows (§8g). `challengeType` derives `inputMode` via
`arenaInputMode()` (`"video" | "image" | "clip" | "none"`, see §1) plus the
helpers `needsImage`
(the still-image paths: hidden canvas, frame/image section, exact-input
Frame/Image cell, per-image cost overhead), `needsClip` (the clip section,
player cell, clip upload, duration-based cost), `needsInput` (either — gates the
section numbering and the "load one first" guard) and `inputNoun`
("frame"/"image"/"clip", used in copy).

### State (top of the component)
| State | Purpose |
|-------|---------|
| `videoUrl` / `frameUrl` | object URLs for the loaded video and the preview of the grabbed frame. Revoked on replace. |
| `frameBlobRef` | the actual JPEG Blob that gets uploaded. |
| `clipFile` / `clipKind` / `clipUrl` / `clipSeconds` | clip mode: the picked `File` (cleared once uploaded, so a re-run reuses the upload), `"video"`/`"audio"`, the object URL (or S3 URL on restore) for local playback, and the duration read from the media element's `loadedmetadata` — `null` when it's `Infinity`/`NaN`, which some streamed WebM files report. |
| `uploadingClip` / `clipProgress` | clips are uploaded whole, so this is the one arena upload worth a progress readout. |
| `lastAttachRef` | (ref) `{imageUrl}` **or** `{clipUrl, clipKind}` — what the last fan-out actually attached, so "Retry failed" and a re-run of a restored session re-send the identical input with no re-upload. One ref, not one per modality: it's a single fact, and splitting it is how the halves drift apart. |
| `models` / `selected` / `modelQuery` | model catalog, the chosen lineup (`Set<string>`), and the inline filter box. Seeded with `defaultPresetFor(challengeType)` — `CLIP_LINEUP` on clip challenges, empty on image/tts. |
| `presetBucket` | `presetBucketFor(challengeType)` — which preset this challenge reads and writes (`text` / `vision` / `clip` / `image` / `audio`). |
| `catalogQuery` | `arenaCatalogQuery(challengeType, clipKind)`. On a clip challenge this **changes when the loaded clip changes** (`.mp4` → video-input models, `.mp3` → audio-input models) and the catalog effect re-fetches, because those are different overlapping sets: Gemini does both, Qwen3.x-VL takes video but is deaf, GPT-4o-audio hears but can't watch. Also passed to `ModelBrowserModal` so Browse offers the same list. |
| `preset` / `presetSaved` | what the "Preset lineup" button restores. Starts as the built-in `PRESET_BUCKETS[presetBucket]` fallback, replaced on mount by the user-saved preset from `GET /api/admin/arena-preset?bucket=…` (if any). "Save" (`savePresetLineup`) PUTs the current `selected` to that bucket and flashes `presetSaved` ("Saved ✓") for 2s. Also passed to `ModelBrowserModal` as `presetLineup`. Both restore buttons disable when it's empty. |
| `focusModel` | id of the model singled out as the video's protagonist, or `null` for plain arena mode. Drives ordering + amber highlight (see "Focus mode" below). |
| `maxTokens` / `temperature` | run params (default 8000 / 0.3). |
| `effort` | reasoning effort for this round (§8t), or `null` = send no `reasoning` field and take each provider's default. Seeded from `Challenge.defaultReasoningEffort`. |
| `results` | `Map<modelId, RunResult>` — the live per-column state (`running`/`done`/`error`). |
| `running` / `uploadingFrame` / `error` | run lifecycle + the top error banner. |
| `fps` | used by `stepFrames` (HTML5 video has no native frame step; nudges `currentTime` by `N/fps`). |
| `browserOpen` | ModelBrowserModal visibility. |
| `largeResult` | model id whose answer is open in `LargeResultModal` (TV-readable view). |
| `bigRating` | rating mode for the large view: `false` = compact bottom bar, `true` = the full-height `RatingSidebar` (§8o). Lives in `ArenaView`, not the modal, because the modal is keyed by model and remounts on every column you open. Persisted in the `setupKey` blob. |
| `lightboxUrl` | image URL open in `ImageLightbox` (full-screen single image). |
| `prevBatch` | `{ count, runIds }` of the results that were cleared when a new frame or clip was loaded — feeds the "previous batch" notice + compare link. Reset on the next `runAll`. |
| `batchRef` | (ref) monotonic fan-out token. `runOne` drops its patch if the token moved on (new frame / new fan-out), so late responses can't repaint cleared columns. |
| `sessionIdRef` | (ref) the current `Run.arenaSessionId`. Regenerated (`newSessionId()`) on every `runAll`; `retryFailed` keeps it so retries join the batch they repair; initialized from `initialSession.id` on restore. |
| `restoredNotice` | shows the "Restored session from …" banner; cleared by `runAll` / a new frame. |
| `setupKey` effects | persist `{selected, maxTokens, effort, temperature, fps, focusModel}` (plus the `maxTokensDefault` / `effortDefault` stamps) to `localStorage` (`arena-setup:<challengeSlug>`) and restore them on mount (lineup restore is skipped when a session is being restored — the session dictates the lineup). |

### Session restore (`initialSession` prop)
When set: `results`/`frameUrl`/`clipUrl`/`clipKind`/`selected`/`sessionIdRef`
initialize from it, and `lastAttachRef` gets the input's S3 URL — so **Run
re-fans-out on the exact same input without re-uploading** (`runAll` falls back
to `lastAttachRef` when nothing is loaded locally). Restored error columns can
"Retry failed" the same way. Reasoning/cached token counts aren't persisted per
turn, so restored usage pills show plain in/out/total.

`RestoredSession` carries `frameUrl` and `clip` as **separate fields** rather
than one polymorphic input, because they restore into different UI (an image
cell with a lightbox vs. a mounted player). Exactly one is ever set — whichever
the challenge type sent. `page.tsx` tells them apart by the input artifact's
`type` (`image` vs `video`/`audio`); the arena history page uses the same
distinction to show a labelled placeholder where a clip session has no
thumbnail.

#### What restore costs, and the two things keeping it down (2026-09-10)

This is the heaviest screen in the app, and it grows with the lineup rather than
with the suite — so it is the first place to look when navigation feels slow.
Reference numbers, `coding/cybertruck-rally` session `b4d77d6c` (24 runs, 17
unique models after the retry dedupe): **1190KB of RSC payload, ~70ms of server
render** (`[perf] arena:… [challenge 10ms, restore 51ms] columns=17` — see
`lib/perf.ts`, dev-only). It was 1831KB before the two rules below.

**1. Reasoning text is fetched, not shipped.** Reasoning is big (664KB of the
old 1831KB on this round; one nemotron run in `three-bugs-and-a-lie` stored
117,616 characters on its own) and it is only ever read deliberately. So
`page.tsx` sends each column `reasoningChars` — the count — and `ReasoningPanel`
fetches the text from **`GET /api/runs/:id/reasoning`** the first time you open
it. Collapsed by default, so nothing is fetched unless asked for.

The panel is offered on **every** column that has thinking on record, including
ones that answered normally and ones that returned only media. That is the point
of doing it this way: it used to be reachable *only* on a column that returned
nothing at all, which is not where you usually want it.

Two cases still carry the text inline, both deliberate:
- a column with no answer and no media, where the thinking is the only thing
  that happened and `emptyAnswerNote` leads with it (`tone="survived"`);
- a live column, which came back with `reasoningText` beside its answer and has
  nothing to fetch.

> Do not "optimize" this back into a gate on the empty-answer case. That was
> tried on 2026-09-10 and immediately hit the reason it is wrong: wanting to
> read a model's working on a column that *did* answer is the normal case, not
> the exception.

**2. `Turn.rawResponse` is parsed once, not four times.** `usageFromRaw`,
`reasoningFromRaw`, `refusalFromRaw` and `errorFromRaw` all take `unknown` and
JSON.parse only when handed a string — convenient, and quietly quadratic. This
round stores 2.35MB of payloads, so the restore was parsing 9.4MB of JSON.
`parseRawResponse()` (`lib/openrouter.ts`) does it once; pass every extractor the
object. It returns `null` for absent or unparseable input, which is the fallback
each helper already had.

`rawResponse` itself still has to be read in full — it is the only record of
reasoning tokens, refusals, and the 200-with-`{error}` rows. The artifact select
is explicit (`type`, `url`, `content`, `metadata`, `turnId`); `content` stays
because it *is* the rendered page for an html artifact.

#### Paging: the 12 newest columns by default (2026-10-16)

A round keeps gaining columns as new models come out (the cybertruck round ran
from 2026-08-27 to 2026-10-15 and holds 33 models). Columns from a generation
back are not what a video compares against, so `page.tsx` restores only the
**12 models with the most recent run** in the session (`PAGE_SIZE`).

- `?show=N` shows the N newest; `?show=all` shows every column. Anything else
  falls back to 12. "Load N older" links to `show = shown + 12`, so paging back
  adds to the page rather than replacing it.
- A cheap first query reads every run's `model`/`createdAt`/`challengeVersionId`
  (no payloads), ranks models by their latest run, and picks the page. The
  round's start date and pinned `challengeVersionId` come from it, so they stay
  correct when the first runs are off the page. Only the heavy query is
  filtered, by `model in (shown)`.
- The input frame/clip is read by its own query (run-level artifacts, no
  `content`), so it restores whichever columns are on the page.
- `RestoredSession.window` carries `{ limit, pageSize, hiddenModels,
  totalModels, newestHidden }`. `SessionWindowBar` renders an amber banner
  above everything else in the round ("Showing the 12 newest of 33 models · 21
  older models not shown") with **Load 12 older** / **Load all 33**, sized to
  be readable on camera, since viewers need to see that not every column is
  shown. With `show=all`, or any page that already holds every column, it
  becomes a plain gray line linking back to the 12 newest. It sits outside the
  restored notice, which clears on Run.
- `page.tsx` keys `ArenaView` by `session:show`. The paging links are
  `next/link` client navigations, and ArenaView seeds `selected` and `results`
  from `initialSession` only on mount; before the key (fixed 2026-10-23) a page
  back changed the URL and banner but kept the old columns until a hard reload.
- Hidden columns are not in `results` or the initial selection, so "add models
  to this round" would re-run a hidden model if you pick it. Load all first if
  that matters.

Measured on cybertruck (dev, warm): 12 columns 591KB payload / 0.8s; 24 columns
1522KB / 1.5s; all 33 columns 2074KB / 1.8s.


#### Pages, Jump to, picks and low-priority models (2026-10-27)

"Load 12 older" grew one page until a 26-column round was a 12,000 px scroll,
and Opus 5.5 could not be found in the umbrella round. Replaced by
`SessionPager.tsx` (the old `SessionWindowBar` is gone):

- `?page=N` shows page N of `PAGE_SIZE`, newest first, with Newer / page
  numbers / Older. `?show=all` still shows everything; a legacy `?show=N`
  still loads the newest N.
- The bar is sticky and has a "Jump to" row: one chip per model in the round,
  newest first. A chip on this page scrolls to the column (each grid item is
  wrapped in a div with `id = columnDomId(model)`) and flashes it; a chip on
  another page links to `?focus=<model>`, which `page.tsx` turns into that
  model's page and the pager scrolls to on load.
- "Pick models" turns the chips into checkboxes; "Show N picked" links to
  `?models=a,b,c`, which loads exactly those columns.
- Low-priority models (`src/lib/lowPriorityModels.ts`: beam, flint, pareto,
  stealth/*, nemotron, plus mercury, granite, xing, laguna-xs, hy-mt) are
  dropped before paging unless their column ran in the last 2 days or they were
  named in `?models=` / `?focus=`. "Show N low-priority" toggles `?lowpri=1`.
- `RestoredSession.window` gained `page`, `pages`, `picked`, `focus`, `models`
  (every model with its page), `lowPriorityHidden` and `showLowPriority`;
  `totalModels` counts the round after low-priority hiding. `page.tsx` keys
  `ArenaView` by every one of these params.
- The caveat above still applies: "add models to this round" does not see
  columns that are not loaded, low-priority ones included.
### Focus mode (single-model spotlight)
For videos themed "model X vs the field": one selected model can be promoted to
**focus model** (`focusModel` state). While set:

- It is **always the first chip and the first result column** —
  `orderWithFocus(ids, focus)` (module-level helper) is applied to the chip
  row, to the fan-out order in `runAll` (so its placeholder column leads from
  the start), and to `resultIds` **at display time**, so toggling focus
  reorders columns that are already on screen (works on restored sessions too).
- Its column gets an **amber border + ring** and a ⭐ **"focus" chip** next to
  the model badge; `LargeResultModal` shows the same chip in its header. Amber
  ⭐ = focus, not a warning (cf. §7 palette).
- **Set/unset:** the ⭐ star button on each selected-model chip (dim on normal
  chips, filled amber on the focused one), or **double-click a result column's
  header**. Setting focus on another model just moves the spotlight; unsetting
  returns to plain arena mode. *Deliberately not double-click on the chip
  itself:* the chip's single click removes the model, so the first click of a
  double-click would delete the pill before `dblclick` could fire.
- **Invariant:** focus must be one of `selected`. An effect clears `focusModel`
  whenever its model leaves the lineup (chip ×, checkbox, browser modal,
  Clear, Preset, session restore with a different lineup).
- Persisted in the `setupKey` localStorage blob, so the spotlight survives a
  reload mid-recording.
- Purely a client-side view concern — nothing about focus is sent to
  `/api/runs` or stored on the `Run`.

### Cost estimate
Under the Run button: worst-case ceiling per fan-out = for each selected model,
`promptPrice × (prompt chars/4 + ~1100 image tokens if vision + clip tokens) + completionPrice × effMaxTokens`.
Prices parsed from the model catalog (`pricing.prompt/completion`, $-per-token
strings); models missing from the catalog are counted as "without pricing
data". `effMaxTokens`/`effTemperature` are the send-time-clamped params (guards
against cleared number inputs, where `Number("") === 0`).

**Clip input is billed by duration, not file size**, and it dominates
everything else: `clipSeconds × VIDEO_TOKENS_PER_SECOND (300)` or
`× AUDIO_TOKENS_PER_SECOND (32)` — so half a minute of video is ~9k input
tokens *per model*, i.e. the difference between pennies and a real bill on a big
lineup. Both constants are coarse ballparks from Gemini's published rates
(~258 tokens per sampled frame at 1 fps, ~32 tokens per second of audio); other
providers differ, some by a lot. When the duration isn't known yet the estimate
falls back to `ASSUMED_CLIP_SECONDS` (15) rather than 0 — showing "$0.00" for an
unmeasured clip is the one wrong answer. Past `CLIP_WARN_SECONDS` (90) the clip
panel warns, with the token count spelled out.

### Layout
Two-column grid `lg:grid-cols-[420px_1fr]`:
- **Left (controls):** `1 · Frame source` / `1 · Image` / `1 · Clip` (per input mode) → `2 · Models` (chips + inline filter + Browse/Preset/Clear; wrapped in `Zoomable` so the lineup and on-camera model picking can be enlarged for viewers) → `3 · Run` (max tokens, temperature, Run, Retry failed, "open in compare") → `Publish` (only once something has finished: `n/N public`, Publish all / All private, and the private-challenge warning — §8i). Numbering shifts down by one in `none` mode.
- **Right (output):** the `<Zoomable>` "exact input every model receives" panel (Frame or Clip player | locked Prompt), then the result columns grid (container-queried, 1 → 2 columns; see below and §8x).

### Component tree (all defined in `ArenaView.tsx`)
- `ArenaView` (default export)
  - `FrameStepButton` — the ⏮/◀/▶/⏭ frame nudge buttons.
  - `TokenPill` — in/out/reasoning/cached/total token chips.
  - `PublishToggle` — the 🌐/🔒 publish control for one run (§8i). `sm` = icon-only, in a column header; `md` = labelled pill, in the large view's header. Owns its own busy/error state.
  - `ResultColumn` — one model's live column. Header (badge + optional ⭐ focus chip + status icon + JSON toggle + copy + publish toggle + expand) and body (running/error/`Markdown` answer). Whole answer is a `cursor-zoom-in` button → `onExpand`. Double-clicking the header toggles focus mode for this model (clicks landing on the header's buttons/links are ignored). Focused column: amber border + ring.
  - `LargeResultModal` — big, TV-readable single answer over everything. **The input is pinned on top of the scroll area (≤40vh, `sticky top-0`)** so it stays in view while the answer scrolls beneath it: the frame on image/frame challenges (click to enlarge in place, see §7), a playable `<video>`/`<audio>` on clip challenges (Bigger/Smaller instead of enlarge, §8n). Prompt-only runs (neither `frameUrl` nor `clip`) render just the text. Also hosts the model info card and the rating bar (§8g); given `key={largeResult}` at the call site so per-model draft state can't leak between columns.
  - `ModelInfoPanel` + `InfoFact` + `priceFacts` — the model detail card expanded from the badge in the large view. Reads the already-loaded catalog row (`PickedModel`), so opening it costs no fetch.
  - `useRatingControls` — the hook that owns *all* rating state (draft slider, draft note, saving/justSaved/error, the save + pickLabel actions, the 1–6 key binding). Called once by `LargeResultModal`; `RatingBar` and `RatingSidebar` are both fed from it, so the two surfaces can never disagree or double-save.
  - `RatingBar` — score/label/note controls at the bottom of the large view. In big mode it drops the verdict controls (the rail owns them) and keeps the note field + the way back.
  - `RatingSidebar` — the big mode: a full-height rating sidebar down the right side of the large view (§8o). Six colour-coded verdict buttons on a subjective challenge, a draggable mercury thermometer on a numeric one.
  - `ImageLightbox` (+ `LightboxButton`) — full-screen single image (≤90vw/90vh, aspect preserved) with **pan/zoom** for pixel-peeping: wheel zooms at the cursor, drag pans, double-click toggles fit ⇄ 1:1, and a toolbar shows the magnification *relative to the image's own pixels* (§8h). Used by the "exact input" Frame thumbnail and by generated images in a result column.
- `ModelBrowserModal` (imported) + inside it `ModelDetail`, `Fact`, `ChipRow`, `priceSummary`.

### Fan-out functions
- `runOne(model, attachment, batch)` — POSTs `/api/runs`, then patches the column with either a `done` payload (text, durationMs, costUsd, provider, resolved, openrouterId, finishReason, usage, runId) or an `error` (via `friendlyError(upstreamStatus, raw)`). The patch is dropped if `batch !== batchRef.current` (the run is still persisted server-side; only the stale paint is suppressed). `attachmentBody()` maps the `RunAttachment` onto `inputImageUrls` / `inputVideoUrls` / `inputAudioUrls`.
- `runAll()` — validates (≥1 model; frame required if vision, clip required if clip mode), bumps `batchRef`, uploads the frame **or** clip once, `Promise.allSettled` over `runOne`. If the upload fails the placeholder columns are cleared (no eternal spinners). After a successful clip upload `clipFile` is dropped so a re-run reuses the S3 object instead of re-sending the bytes.
- `clearResultsForNewInput()` — called from the `drawScaledToFrame` blob callback (the choke point both "grab frame" and "use an image" go through) and from `onClipFile`/`clearClip`. If results are on screen: bump `batchRef`, stash `{count, runIds}` into `prevBatch`, empty `results`, close `LargeResultModal`. Rationale: results always answer the *previous* input at that point, which reads as wrong data on stream — and clearing loses nothing because each column is saved as a `Run` the moment it finishes.
- `onClipFile()` / `onClipMetadata()` / `clearClip()` — load a clip (kind from the MIME type, falling back to the extension, then to video), read its duration when the element reports one, and unload it.
- `retryFailed()` — re-runs only the `error` columns, reusing `lastAttachRef` (no re-upload). Handy when a free endpoint 429s mid-recording.
- `rerunOne(model)` — the same thing narrowed to **one** column, from the ⟳ button in that column's header. Offered on finished columns too, not just failed ones (§8v). Same session id, same batch token, same input, same pinned version, so the new answer replaces the old one *inside* the round rather than starting another.
- `friendlyError(status, details)` — maps upstream HTTP status → stream-friendly copy (429 overloaded, 404 no endpoints, 401/403 auth, 408/504 timeout, ≥500 transient with the provider's own line when there is one, bare `terminated` as a dropped connection). Credit errors are matched on the text before the status (`creditError`), since a credit failure inside a 200-with-`{error}` arrives as a 502 stand-in; OpenRouter's two 402 shapes get separate copy: the in-flight reservation refusal (each running request reserves its max_tokens, so a wide fan-out can be refused on a balance that covers any single column) and "can only afford N tokens" (the balance itself is short). A restored session runs its stored failures through it too, with the status from `storedRunErrorStatus` (externalMeta, else the message's leading code), so a reopened round reads the same as a live one.

### `PRESET_LINEUP`, buckets, and the saved preset
`PRESET_LINEUP` (in `arenaShared.ts`, single source) is only the **fallback**
5-model lineup (3 Western frontier + 2 Chinese challengers). The preset the
buttons actually restore is the `preset` state: user-editable via the **Save**
button next to "Preset lineup", persisted to the gitignored
`frontend/data/arena-preset.json` through `/api/admin/arena-preset` (filesystem
is fine — dev-only app). Ids are just selected; an id not in the synced catalog
is still selectable/runnable. See `docs/design/20260619_CAR_ID_VISION_MODELS.md` (referenced
in code).

**A stale id here is not cosmetic, and "only until someone hits Save" was
wrong.** No `arena-preset.json` has ever been saved on the recording machine, so
the constants *are* the live preselection — and a preselected lineup is the
lineup a round gets recorded on. One generation behind means paying to produce a
video that is out of date the day it posts. `pnpm check-presets` reports any
preselected id that has fallen behind the synced catalog, and
`pnpm db:sync-models` prints the same report at the end of every sync, because
the sync is the moment the catalog moves underneath these constants. It reads
and never rewrites them: picking a lineup is editorial (see `CLIP_LINEUP`'s
axes below), so it prints a prompt to paste into Claude Code instead. A model
kept deliberately goes in `PRESET_PINS` with its reason and the date of the
decision (`asOf`), and is reported as `pinned` rather than stale — but only
against successors listed on or before that date. A model listed later reopens
the slot. Details in `scripts/presetFreshness.ts`.

**Presets are per bucket, not global.** `presetBucketFor(challengeType)` maps a
challenge to `text` / `vision` / `clip` / `image` / `audio` using the same cases
as `arenaCatalogQuery`, so the preset is always a subset of what the picker
offers. `clip` is its own bucket rather than sharing `vision` precisely because
the vision lineup is *image*-input models, most of which cannot take a video at
all — inheriting it would preselect models that must fail.
`PRESET_BUCKETS` seeds `text` with `PRESET_LINEUP`, `vision` with
`VISION_LINEUP`, `clip` with `CLIP_LINEUP`, and leaves `image` and `audio`
**empty**. The five in
`PRESET_LINEUP` are text-output models, and preselecting them on an image/tts
challenge opened the Arena with a lineup that physically could not answer it
*and* could not be unticked from the list below (the catalog list is
modality-filtered, so the chips had no matching rows). An empty selection is the
honest default there; pick a lineup once and Save it. Both "Preset lineup"
buttons (panel + Browse modal) disable on an empty preset.

`clip` was empty for the same reason until it turned out the emptiness had a
cost of its own. Video input is the narrowest catalog in the app — 46 of ~390
live models take video and emit text, and **no** non-Google Western frontier lab
is among them (no OpenAI, Anthropic, xAI, Mistral, DeepSeek) — so three of the
five names in `PRESET_LINEUP` cannot answer a clip challenge at all. Opening the
Arena with nothing ticked meant hand-picking under time pressure, which in
practice meant Gemini and Qwen every time: the two vendors already known to be
in the list. `CLIP_LINEUP` is six models checked against the synced catalog,
spread across the two axes that actually separate video models — whether the
model receives the clip's **audio track** (`mimo-v2.5` is probed `hears`;
`qwen3.7-flash` and `glm-5.3-flash` are probed `deaf`, and the clip challenges
ask them to say so) and **price**, ~40× from end to end. The sync's preset
report re-checks it for you.

Two things this lineup does that the text one doesn't. **Newest is not
automatically right here**: `qwen3.7-flash` is the $0.03/M floor of the price
axis and every 3.8 is 15× dearer, so it is kept in `PRESET_PINS` rather than
upgraded — the lineup would otherwise span 4× instead of ~40×. And **upgrading a
clip model puts a hole in the audio axis**: `gemini-3.8-flash`,
`muse-spark-1.3` and `seed-2-1-turbo` replaced probed entries and are not probed
themselves, so the report flags them for `pnpm probe-audio`. A family's verdict
does not carry across a generation — that assumption is the reason the probe
exists at all.

The 2026-09-03 refresh is what those three cost. It moved `gemini-3.7-flash` →
`3.8-flash`, `muse-spark-1.2` → `1.3` and `glm-5v-turbo` → `glm-5.3-flash`, and
the price axis came through intact — the first two are same-price successors and
GLM's is 16× cheaper, which lifted a column off the $1.20/$1.25 huddle at the
top. The audio axis did not: muse-spark 1.2 was one of the two probed `hears`
entries, so until `pnpm probe-audio` settles the new three, the hearing side of
the lineup rests on `mimo-v2.5` alone. `claude-opus-5` sat out the same refresh
and was pinned — `claude-fable-5.1` is a dearer parallel line rather than an
Opus successor, and it refuses at the classifier on security-adjacent wording,
which is a fine result to record on purpose and a bad one to preselect.

That pin had no date, and when `claude-opus-5.5` was listed on 2026-09-22 the
pin silenced it too: the report said `pinned` for two weeks while the text and
vision lineups and three benchmark judges stayed on `claude-opus-5`. Pins carry
`asOf` since 2026-10-05, and the same day moved both lineups to
`claude-opus-5.5` and `gpt-6.1-sol`.

The per-challenge `arena-setup:<slug>` localStorage payload carries a `bucket`
field for the same reason: a stored lineup is only restored when its bucket
matches. Entries written before the split have no `bucket` and are accepted only
for `text`/`vision`, where the old global lineup could not have been wrong.

---

## 5. `POST /api/runs` contract (what the columns depend on)

**Request:** `{ challengeId, model, maxTokens, temperature, reasoningEffort?: string, inputImageUrls?: string[], inputVideoUrls?: string[], inputAudioUrls?: string[], arenaSessionId?: string }`
(`reasoningEffort` off the §8t ladder; omit it entirely for the provider default —
an off-ladder value is a 400, never a silently ignored field)
(image and video sources are data URLs or https URLs OpenRouter can fetch;
**audio must be an https URL the server itself can fetch**, because it gets
base64-inlined before the model call — see below; `arenaSessionId` — ≤64 chars —
is stamped on the created `Run` to group one fan-out for history/restore).

**Success (201):** the updated `Run` (with challenge/turns/artifacts/tags) **plus**
`latestUsage: { inputTokens, outputTokens, reasoningTokens, cachedInputTokens, totalTokens }`.
The Arena reads: `turns[0].response`, `durationMs`, `totalCostUsd`, `providerName`,
`resolvedModel`, `openrouterId`, `finishReason`, `latestUsage`, `id`.

**Failure (500):** `{ error, details, upstreamStatus, code }` — `upstreamStatus`
feeds `friendlyError`.

Server-side notes (see `route.ts`): rejects `mode === "manual"` challenges (400);
runs the challenge version matching current `major.minor` unless
`challengeVersionId` given; **persists every input as an `Artifact` row with
`metadata.role = "input"` and the matching `type` (`image`/`video`/`audio`) up
front** (the input is kept with the run even if the completion fails); output
images (for image-gen challenges) are stored to S3 and linked as artifacts.
`POST` is guarded by `adminGate()`.

The three input lists are parsed, persisted and resolved by shared helpers in
`lib/runExecution.ts` (`readInputMedia`, `persistInputMedia`,
`resolveInputMedia`) so the blocking and SSE routes can't drift — same rationale
as `persistFirstTurn`. `resolveInputMedia` is where audio is fetched back off S3
and base64-encoded (`lib/mediaInput.ts`); a failure there throws *before* the
model is called, so it surfaces as an ordinary failed run with a readable
message ("Audio clip is 34.2 MB — the limit is 20 MB…") rather than an opaque
upstream 400.

---

## 6. Admin gating / prod behavior

- `page.tsx` passes `readOnly={!isAdminMode()}` to `ArenaView`. Non-admin
  without `?session=`, with a session that has no published runs, or with a
  benchmark slug that is not the challenge's → `notFound()` (404).
- `POST /api/runs` is guarded by `adminGate()` / `adminGuard`, and every
  endpoint the arena's controls call (`/api/runs*`, `/api/admin/*`,
  `/api/publish`, `/api/reviews*`, `/api/runs/:id/reasoning`) is stripped from
  the deploy by `scripts/publish-deploy.mjs`.
- `loading.tsx` and this doc are stripped from the deploy (a loading boundary
  turns a 404 into a soft 200). `history/` ships as the public "Every round"
  list (§8aa).
- Keep any new "run/spend/write" surface behind the same gates **and** behind
  `readOnly`: a control that renders publicly calls an endpoint that does not
  exist there, which is a dead button on the public site.

---

## 7. UI conventions & patterns worth knowing

- **Dark, zinc-based Tailwind palette.** Borders `border-zinc-800`, panels
  `bg-zinc-900/50`, blue accents for primary actions, emerald for cost/success,
  amber for warnings/truncation, red for errors. Match this when adding UI.
  One nuance: amber paired with a ⭐ star icon means **focus model** (§4
  "Focus mode"), not a warning — the icon carries the semantics.
- **`zoom`, not `scale`, when a scaled element sits next to other content.**
  CSS `transform: scale()` does **not** reserve layout width, so a scaled element
  visually overflows onto its neighbor. `Zoomable` and the `LargeResultModal`
  header badge both use `style={{ zoom: … }}` (or Tailwind `zoom` where enlarging
  in place) precisely so layout reflows and nothing overlaps. (This was the fix
  for the model-pill-overlapping-the-timing-text bug in the modal header.)
- **Two distinct "enlarge" affordances — don't confuse them:**
  1. **`Zoomable`** (shared component): a corner Maximize button pops the *same
     panel* up over everything, scaled to fill the screen via CSS `zoom`. Used on
     the "exact input" panel, the **Models panel**, and the **§1 Frame / Image
     source panel** (all keep their header row `pr-8` clear so the corner button
     doesn't cover other controls; interactions keep working inside the enlarged
     copy because state lives in `ArenaView` and the overlay renders the same
     React elements). Esc / backdrop / ✕ closes. Anything that must open *over*
     a zoomed panel needs `z > 100` (see `ModelBrowserModal`, `z-[110]`).
     - **Source-panel caveat — the `<video>` is stateful, so it can't be blindly
       duplicated.** `Zoomable` renders a *second* copy of the panel while
       enlarged, which means two `<video>`s can be live at once. The scrub video
       uses the `attachVideo` **callback ref** (not `videoRef` directly) plus a
       `data-arena-video` marker: it points `videoRef` at whichever copy is on
       screen (the enlarged one while open, so Grab/step act on what's shown),
       falls back to the surviving copy via `querySelector` when one unmounts (so
       closing the overlay doesn't null the ref), and seeds a freshly-mounted copy
       to the other's `currentTime` so enlarging/closing never jumps the scrub
       back to 0. Keep that ref indirection if you touch the source panel.
  2. **`ImageLightbox`** (local to `ArenaView`): full-screen view of a *single
     image*, `max-h-[90vh] max-w-[90vw] object-contain` so aspect ratio is kept,
     **plus pan/zoom on top of that fit** (§8h). Opened by clicking the "exact
     input" **Frame thumbnail** or a generated image in a column
     (`cursor-zoom-in`). Esc / backdrop / ✕ closes; locks `body` scroll while
     open; `z-[60]`. Keyed by url at the call site, so a different image always
     opens fitted instead of inheriting the last one's zoom.
- **Pinned input in `LargeResultModal`.** The input sits in a `sticky
  top-0` band at the top of the modal's scroll area (`max-h-[40vh]`,
  `object-contain`, solid `bg-zinc-950` so scrolled text doesn't show through) —
  it stays eyeball-able while the answer scrolls beneath it. It replaced the old
  left-rail `w-64` thumbnail. Two variants, exactly one ever rendered: `clip`
  (a playable video/audio element, §8n) takes precedence, else `frameUrl` (the
  still). Prompt-only runs have neither and show only the answer.
- **In-modal frame enlarge (no modal-in-modal).** Clicking the pinned input
  frame enlarges it: it toggles `frameZoomed` (local
  state) which renders an `absolute inset-0` takeover *inside the same modal*
  (Back button + `object-contain` image). It is deliberately **not** a nested
  modal — the answer stays mounted underneath so its scroll position is preserved
  when you press Back. `Esc` backs out of the enlarged frame first, then (second
  press) closes the modal. The modal's inner box is `relative overflow-hidden` so
  the overlay is clipped to its rounded corners.
- **Modal dismissal idiom:** backdrop `onClick={onClose}`; inner box
  `onClick={(e) => e.stopPropagation()}`; a `keydown` Esc listener in
  `useEffect`. Reuse this for new modals.
- **`ResultColumn` grid** is a **container query**, not a viewport one: the
  wrapper carries `@container` and the grid steps `grid-cols-1` →
  `@3xl:grid-cols-2` → `@6xl:grid-cols-3`, capped at the result count. Viewport
  breakpoints are wrong here — the 420px config rail exists above `lg` and
  vanishes below it, so the same window width gives the results wildly different
  space. The old `repeat(min(N,3),1fr)` was unconditional and rendered three
  ~200px slivers on a narrow window. More models than columns wrap to new rows.
- **`ResultColumn` answers never scroll.** The body is capped at `max-h-[22rem]`
  with `overflow-hidden`; when the content exceeds it (measured with a
  `ResizeObserver` against `scrollHeight`, +8px slack) the text is faded out with
  a `mask-image` and a **More** button appears that opens `LargeResultModal`.
  Short answers get neither, so a one-line verdict shows whole. Rationale: six
  nested scrollbars inside a page that also scrolls is unreadable on a 1080p
  stream, and a 6px scroll thumb tells a viewer nothing about how much is left.
- **`eslint-disable-next-line @next/next/no-img-element`** precedes every raw
  `<img>` — these are blob/S3 URLs, not statically-optimizable assets, so plain
  `<img>` is intentional. Keep the disable comment when adding images.
- Pre-existing lint warning: an unused `jsx-a11y/media-has-caption` disable on the
  `<video>` — harmless, not introduced by recent work.

---

## 8. Recent changes (2026-07-05)

Three tweaks aimed at the "read results to the audience on camera" workflow:

1. **Click the "exact input" Frame → full-screen `ImageLightbox`** (≤90vw/90vh,
   aspect preserved) so you can hold the frame up to the audience without leaving
   the arena. New state `lightboxUrl`; new `ImageLightbox` component.
2. **Click the frame inside `LargeResultModal` → in-place enlarge** with a Back
   button (see §7). New local state `frameZoomed`; Esc handling updated to back
   out of the zoom before closing.
3. **Fixed the modal-header overlap** where the colored model pill collided with
   the timing/cost text: swapped `scale-125` (transform, no layout width) for
   `style={{ zoom: 1.25 }}` and let the header row `flex-wrap`.

Second pass, same day — stale-results fixes (user-reported: old answers stayed
on screen after grabbing a new frame, and it wasn't obvious results are saved):

4. **New frame clears the old columns.** `clearResultsForNewFrame()` +
   `prevBatch` notice with an "open the previous batch in compare" link
   (`?runs=<ids>`). Also prevents the worse variant where `LargeResultModal`
   paired the *new* frame thumbnail with an *old* answer.
5. **Batch token (`batchRef`)** so a slow response from a superseded fan-out
   can't repopulate a cleared column.
6. **"saved ✓" link on each finished column** → its run detail page. Makes the
   auto-persistence visible (every fan-out column has always been saved as a
   `Run` + `Turn` + input-frame `Artifact`; the UI just never said so).
7. **"Open these in the compare gallery" now deep-links the exact batch**
   (`compare?runs=id1,id2,…`) instead of the whole challenge (which is sorted
   by score and mixes in every historical run).
8. **Frame-upload failure no longer leaves columns spinning** — the placeholder
   columns are cleared alongside the error banner.

Third pass, same day — sessions, history, setup persistence, cost:

9. **Arena sessions.** Every fan-out stamps its runs with a shared
   `Run.arenaSessionId` (schema migration `20260706014923…`); retries join the
   batch they repair. The two pre-existing car-identification batches were
   backfilled by grouping on createdAt.
10. **History screen** (`arena/history`) + **session restore**
    (`arena?session=<id>` → `initialSession` prop) — see §2/§4. "History"
    button added to the arena header.
11. **Setup persistence** — lineup + max tokens + temperature + fps survive a
    reload via `localStorage`.
12. **Worst-case cost estimate** under the Run button, from catalog pricing.
13. **Send-time param clamping** (`effMaxTokens`/`effTemperature`) so a cleared
    number input can't submit `max_tokens: 0`.
14. Related, outside this folder: `Run.visibility` publish curation (`/publish`
    screen, `POST /api/publish`, filtered `db:publish-snapshot`) — new arena
    runs default to **private** until published. See `docs/DEPLOY_DETAILS.md`.

---

## 8b. Recent changes (2026-07-11)

- **Pinned input frame in `LargeResultModal`.** Reworked the modal body from a
  side-by-side [frame | text] flex into a vertical scroll area with the frame
  in a `sticky top-0` band on top (`max-h-[40vh]`) so it stays visible while the
  answer scrolls under it — better for reading results to camera while keeping
  the image in shot. Only rendered when the run had an input frame; click still
  enlarges via `frameZoomed`. See §7.
- **Challenge-type split + adaptive input modes.** The `vision` challenge type
  was split into `vision-video` (frame grabbed from a local video + prompt;
  renamed `vision-frame` on 2026-08-05, see §8m) and
  `vision-image` (uploaded still + prompt); the one existing `vision` row
  (car-identification) was migrated to `vision-video` in dev.db (re-run
  `db:publish-snapshot` to propagate). The arena now renders per input mode
  (see §1): prompt-only challenges (e.g. reasoning) no longer show any frame
  UI, never attach an image to runs, and get a type-appropriate model catalog
  via `arenaCatalogQuery`. Touched alongside: `ChallengeType` in
  `lib/types.ts`, `modalityFilters` in `ModelPickerModal`, `typeIcons` in
  `ChallengeList`, the TYPES arrays in the challenge new/edit forms, and the
  history page's empty-thumbnail copy. Section numbers on the left rail
  renumber (Models/Run become 1/2) when the input section is hidden.

## 8c. Recent changes (2026-07-12)

- **Focus mode** — single out one model as the video's protagonist ("model X
  vs the field" recordings): ⭐ star toggle on each selected-model chip, or
  double-click a result column header. The focus model is always the first
  chip/column, gets an amber border/ring + ⭐ "focus" chip (also in
  `LargeResultModal`'s header), reorders live even for results already on
  screen, and persists via the `setupKey` localStorage blob. Cleared
  automatically when the model leaves the lineup. Client-side only — runs and
  the API are untouched. See §4 "Focus mode".
- **Picker ranking** — `GET /api/admin/models` now returns `rankCatalog` order
  (see `lib/models.ts` and §2) instead of raw listing date: latest generation
  per vendor first, `~…-latest` Router aliases last. Fixes "old 3.1 variant
  listed last week outranks gemini-3.5-flash" in every picker at once (inline
  list, Browse modal, shared `ModelPickerModal`). Aliases are demoted rather
  than hidden: they obscure on camera which model actually answered, but stay
  reachable for off-camera smoke tests (runs record `resolvedModel` anyway).
- **Stale-sink + age filter in the pickers** — rank order alone still makes you
  scroll a busy vendor's whole back-catalog (e.g. `openai/o1`) before reaching a
  newer rival, so `applyPickerFilter` (`arenaShared.ts`) adds two things on top
  of the API's `rankCatalog` order, shared by the inline list and Browse modal:
  (1) with **nothing typed**, models older than `STALE_MODEL_DAYS[bucket]` (by
  OpenRouter listing date) are floated to the bottom — stably, so rank order
  survives within the fresh and stale blocks; nothing is hidden. The threshold
  is **per preset bucket**: 120 days (≈4 months) for `text`/`vision`, 365 for
  `image`/`audio`, because media models re-list far less often than text ones
  (see §8d). Callers pass the challenge's `presetBucket`; the default is `text`.
  (2) an **age token** typed anywhere in the filter box — `> 200 days` (unit
  word optional; `>` reads "newer than N days ago") — hard-limits the list to
  models listed within that many days and can combine with text (`gpt > 30 d`).
  (3) a **`chinese` token** narrows to the Chinese labs (`CHINESE_VENDORS` in
  `arenaShared.ts`) — a shortcut for the "Western frontier vs Chinese
  challenger" framing — and composes with the age token (`chinese > 100 days`).
  A typed text or age filter suppresses the stale-sink (you asked for something
  specific; show it in rank order); `chinese` alone keeps it (broad category, so
  floating fresh labs up still helps). Needs `id` + `openrouterCreatedAt` on the
  model — both already in the Browse modal's shape, and `openrouterCreatedAt`
  newly threaded into the inline picker's `PickedModel`. Placeholders hint the
  syntax (`… e.g. "chinese", "> 200 days"`).
- **Browse modal follows the challenge type** — `ModelBrowserModal` had the
  vision filter hardcoded from before the challenge-type split; it now takes
  `catalogQuery` (`arenaCatalogQuery(challengeType)`) from `ArenaView`.
- **Models panel is `Zoomable`** — hover the panel, click the corner Maximize
  button to blow up the lineup/picking UI for viewers. Picking keeps working
  while enlarged; `ModelBrowserModal` z-index raised to `z-[110]` so Browse
  opens above the overlay. See §7.
- **Editable preset lineup.** New **Save** button (Browse | Preset lineup |
  Save | Clear) makes the current selection the new preset, persisted to
  `data/arena-preset.json` via the new `GET/PUT /api/admin/arena-preset` route
  (file on disk, not localStorage — dev-only app, and it survives
  browser/profile switches). `preset` state loads from it on mount; the
  hardcoded `PRESET_LINEUP` is now just the fresh-checkout fallback, was
  de-duplicated to live only in `arenaShared.ts`, and had stale
  `openai/gpt-5.5` swapped for `openai/gpt-5.6-terra` (GPT-5.6 series landed
  2026-07-09; Terra = balanced tier).

## 8d. Recent changes (2026-08-02)

- **`chinese` filter token covered only the text labs.** `CHINESE_VENDORS` listed
  the six LLM vendors (`deepseek`, `qwen`, `z-ai`, `moonshotai`, `minimax`,
  `01-ai`), so typing `chinese` on an **image** challenge matched *nothing* —
  OpenRouter's one Chinese image model ships as `bytedance-seed/seedream-4.5`,
  and the video/TTS equivalents ship as `alibaba/*` (Wan), `bytedance/*`
  (Seedance), `kwaivgi/*` (Kling), `minimax/hailuo-*`. Expanded to every Chinese
  vendor prefix in the feed (`alibaba`, `baai`, `baidu`, `bytedance`,
  `bytedance-seed`, `inclusionai`, `kwaipilot`, `kwaivgi`, `meituan`, `stepfun`,
  `tencent`, `xiaomi` added), and `vendorOf` now strips the leading `~` so
  router aliases (`~deepseek/…-latest`) classify with their vendor.
- **The stale-sink for image challenges** — *fixed 2026-08-03.* A single
  `STALE_MODEL_DAYS = 120` was tuned for text models, which re-list constantly.
  Image models don't: 12 of the 40 image-output entries — *all* of Flux 2,
  Seedream 4.5, GPT-5-Image, Gemini 2.5/3-Pro-Image — were older than 120 days
  and got floated to the bottom with nothing typed, sinking about a third of the
  real contenders on an image challenge. `STALE_MODEL_DAYS` is now a
  `Record<PresetBucket, number>` (text/vision 120, image/audio 365) and
  `applyPickerFilter` takes the challenge's bucket. Both call sites — the inline
  picker in `ArenaView` and `ModelBrowserModal` — pass `presetBucket`.

## 8e. Recent changes (2026-08-02) — media output + a second provider

Two things that both had to land before an **image-generation challenge** was
actually usable in the Arena.

### 1. The Arena never rendered generated media (bug)

`RunResult.images` / `.audio` and the `mediaFromTurnArtifacts()` helper existed
in `arenaShared.ts` but were **dead code**: `runOne` never read the run's output
artifacts, and `ResultColumn` only rendered `result.text`. So every image
challenge — Flux, Gemini-Image, anything — produced a column reading
"(no text returned)" with the image nowhere on screen, even though it had been
generated, uploaded to S3 and linked as an `Artifact` the whole time.

Root cause was a **duplicated type**: `RunResult` was declared in *both*
`ArenaView.tsx` and `arenaShared.ts`, and the copies drifted — the shared one
grew `images`/`audio`, the ArenaView one didn't, so there was nowhere for media
to land. `ArenaView` now re-exports the shared types instead of redeclaring them
(same de-duplication `PRESET_LINEUP` got in §8c). If you add a field to
`RunResult`, there is now exactly one place to add it.

Now: `runOne` pulls output media via `mediaFromTurnArtifacts(data.turns[0].artifacts)`
(input frames are run-level with no `turnId`, so they can't leak in);
`ResultColumn` renders images above the text with the existing `ImageLightbox`
on click; `LargeResultModal` shows them at up to `70vh`; and session restore in
`page.tsx` repopulates them by filtering artifacts on `turnId`. The
"(no text returned)" placeholder now only appears when there's no media either.

### 2. `script/…` models — running local CLIs as a second provider

**Why:** OpenRouter carries almost no Chinese image models. Its entire image
catalog (38 entries via `/api/v1/images/models`) has exactly one:
`bytedance-seed/seedream-4.5`. Qwen-Image, HiDream and Hunyuan-Image aren't
listed at all. Since this app only runs locally in dev, the cheapest route to
them is to shell out to the standalone image CLIs in the spokesperson repo,
which already talk to fal.ai and Replicate.

**How it works** (`src/lib/scriptModels.ts`):

| Piece | What it does |
|---|---|
| `SCRIPT_MODELS` | Hardcoded registry: `script/…` id, which `.py` to run, upstream model id, required env var, per-image cost estimate, and a `buildArgs()` that turns run params into CLI flags. |
| `runScriptModel()` | `spawn(uv, ["run", script, ...args])` — **args array, never a shell string**, because challenge prompts routinely contain quotes/newlines/`$`/`&`. Parses the `@@RESULT_JSON@@` line the scripts print under `--emit-json`, reads the files into data URLs, returns the **same `RunModelResult` shape** `runModel()` returns. |
| `scripts/seed-script-models.ts` | `pnpm db:seed-script-models` upserts the registry into `OpenRouterModel` as `isManual: true` rows. |

Because the adapter returns the normal `RunModelResult`, `persistFirstTurn`
uploads the images to S3 and links artifacts with **no special-casing** — the
arena, publish flow and compare gallery are all provider-agnostic. Routing is a
single `isScriptModel(model)` branch in `POST /api/runs` and `/api/runs/stream`.

Registering them as manual catalog rows means **no picker changes at all**:
`availableOnOpenRouter` defaults true so they show up, and `db:sync-models`'
retire sweep only inspects `isManual: false` rows, so a catalog refresh can
never retire a model OpenRouter has never heard of.

Currently registered: `script/fal-z-image-turbo`, `script/fal-z-image-base`
(Alibaba Z-Image via fal.ai), `script/replicate-hidream-l1-fast` (HiDream-L1 via
Replicate). All default to **1024×1024 square**.

**Known trade-offs — accepted deliberately, don't "fix" them by accident:**

- **Hardcoded.** If fal/Replicate rename a model or change a flag, edit
  `SCRIPT_MODELS` by hand. Nothing auto-discovers these.
- **Cost is an estimate**, not a billed figure — these providers return no cost
  field. It's `costPerImageUsd × images`, and the catalog row deliberately
  carries no prompt/completion token price, so the arena's token-based cost
  panel reports them as "without pricing data" rather than silently showing $0.
- **Token counts are always zero.** Not reported by either provider.
- **Env vars must be set in the process that runs `next dev`** (`FAL_KEY`,
  `REPLICATE_API_TOKEN`), and `uv` must be on its PATH — override with `UV_BIN`,
  the script repo location with `IMAGE_SCRIPT_REPO_DIR`, the 300s cap with
  `IMAGE_SCRIPT_TIMEOUT_MS`. A missing key fails fast with a named error rather
  than a stack trace.

## 8f. Recent changes (2026-08-02) — OpenRouter's images endpoint, per-type presets

### 1. Image-only models 404'd on chat/completions

**Symptom:** running `openai/gpt-image-1-mini` on an image challenge failed with
`404 … is an image generation model and cannot be used with the chat/completions
endpoint. Use the /api/v1/images endpoint instead.`

**Cause.** `db:sync-models` fetches `GET /api/v1/models?output_modalities=all`
(455 models) — deliberately, to pick up media generators. But the *default*
models feed (337) is precisely "models servable on chat/completions"; the extra
118 live on OpenRouter's other endpoints (images, speech, video, transcription,
embeddings, rerank). `runModel` only ever called chat/completions, so **29 of the
43 image models the Arena offered could not run at all**.

**Discriminator:** `output_modalities === ["image"]` (image, *no* text) means
images-endpoint-only; `["image","text"]` means a normal chat model that attaches
images. Verified against the authoritative `GET /api/v1/images/models` — agreed
on all 29 image-only models with no false positives among the 9 dual ones.

**Fix** (`src/lib/openrouter.ts`): `usesImagesEndpoint(modelId)` reads the cached
`outputModalities`, and `runModel` / `runModelStream` divert to the new
`runImageModel()`, which POSTs `/api/v1/images` and returns the *same*
`RunModelResult`. No route, persistence or UI change — every caller is
endpoint-agnostic, exactly like the `script/…` provider in §8e.

Notes on that path:
- Request is deliberately minimal: `model`, `prompt`, `n: 1`. The endpoint also
  takes `resolution` / `aspect_ratio` / `quality` / `output_format` / `seed` /
  `background`, but support is **per model** (`GET
  /api/v1/images/models/<id>/endpoints`) and an unsupported parameter errors
  rather than being ignored. `max_tokens` / `temperature` are meaningless and
  dropped.
- Images arrive as `data[].b64_json` + `media_type` and get wrapped into a data
  URL, so `storeGeneratedImage` handles them unchanged.
- There is no assistant message: `response` is `""` and `finishReason` is null.
  Provenance comes off the `x-generation-id` / `x-provider-name` **headers**;
  cost and tokens come from the response `usage` (real billed cost, unlike the
  `script/…` estimates).
- `rawResponse` has the base64 replaced with a placeholder before it's persisted
  — a Turn from this path is ~500 bytes against ~1.4 MB for a chat-path image
  run, which stuffs whole data URLs into `Turn.rawResponse`.
- `input_references` (image-to-image) is mapped from `inputImages` but is
  **untested** — image challenges show no image input, so nothing sends it yet.

Still unfixed, same root cause: **TTS models never reach the catalog** at all
(they report `output_modalities: ["speech"]`, which isn't in the sync's
`GENERATIVE_OUTPUTS` set), and `arenaCatalogQuery` had no `video` case, so a
`video` challenge was offered text models (fixed in §8z). The 20 video models in the catalog are
non-chat-servable too.

### 2. Presets are now per challenge type

An image challenge opened the Arena with `PRESET_LINEUP` — five text-only models
that could not answer it, and that the modality-filtered picker list below didn't
even show. See "PRESET_LINEUP, buckets, and the saved preset" in §4.

## 8g. Recent changes (2026-08-02) — rating in the arena, model info card

Both driven by the same live-stream workflow: a generated image is on screen,
the other columns are still running, and leaving the arena would drop the board.

### 1. Results are now ratable without leaving the arena

Before this, nothing in the Arena scored anything — the only rating UI in the
app was `ScoreForm` on the run detail page (`/benchmarks/<b>/runs/<id>`),
reachable from the tiny "saved ✓" link. Fine for a review pass, useless on
camera: navigating away loses the fan-out (and any still-running columns).

`LargeResultModal` now ends in a **`RatingBar`**:

- **Subjective challenges** (`scoringMethod === "subjective"`) get the six
  `SUBJECTIVE_LABELS` as buttons, best-first, matching `ScoreForm`. One click
  saves; the selected one is tinted with `scoreBgColor`/`scoreColor`. **Keys
  1–6** pick the same labels (ignored while typing in the note field) so a
  verdict is one keystroke.
- **Numeric challenges** get a 0–100 slider + Save (disabled until it differs
  from the stored score).
- An optional one-line **note** (`scoreNotes`) rides along with the save; Enter
  in the field saves it on its own, re-sending the existing score so the PATCH
  can't clear it.
- Saving is `PATCH /api/runs/<id>` — the run has existed since the column
  finished, so **scoring one column is completely independent of the rest of the
  fan-out**. The bar only renders for `status === "done"` columns with a `runId`
  (the API rejects scoring a failed run anyway).
- `scoreResult()` in `ArenaView` re-checks the column still holds the same
  `runId` before painting the result — a fan-out that started mid-request can't
  get another run's score pasted onto it (the DB write stands either way; only
  the stale paint is suppressed).
- The score shows up as a `ScoreBadge` in the column's meta row and in the large
  view's header, so at a glance you see which columns still need a verdict.
- `RunResult` gained `score` / `scoreLabel` / `scoreNotes`, and **session restore
  repopulates them** from `Run.finalScore/scoreLabel/scoreNotes` — reopening a
  past fan-out shows the verdicts you already gave it.

Deliberately *not* added: rating from the small column header. The column header
uses double-click to toggle focus mode and ignores clicks landing on
`button, a`, so scattering more buttons there would erode that gesture.

### 2. Click the model badge for a model info card

The badge in `LargeResultModal`'s header is now a button that expands a
**`ModelInfoPanel`** under the header (chevron indicates state; Esc unwinds
enlarged-frame → info card → close). It shows name + id, **listed on OpenRouter**
(date *and* a relative age like "about 3 months ago"), knowledge cutoff, context
length, family, pricing, and the catalog description — the facts you don't have
memorised when a model's name comes up mid-recording.

Data comes from the catalog fetch the arena already does for the picker, so
opening the card costs nothing. `PickedModel` grew `description`,
`contextLength`, `knowledgeCutoff` and the raw `pricing` map to carry it, and —
like `RunResult` before it (§8e) — was **de-duplicated**: it (plus `parsePrice`,
`friendlyError`, `newSessionId`, `MAX_FRAME_EDGE`, `IMAGE_TOKENS_ESTIMATE`) lived
in both `ArenaView.tsx` and `arenaShared.ts`. `arenaShared` is now the only copy.

**Pricing units are a trap** (`priceFacts`): `prompt`/`completion`/`image` are
$-per-token, and `image_output` is $-per-image-*token* on OpenRouter models but
$-per-*image* on the hand-registered `script/…` rows (§8e stores the per-image
estimate there). They're labelled accordingly — `isScriptModelId()` picks the
branch. Mixing them up would show a 1000× wrong number on stream. Note the
column header's `$0.0043` remains the *actual billed* cost of that run; the card
is list pricing.

## 8h. Recent changes (2026-08-02) — pan/zoom in the lightbox

`ImageLightbox` only ever *fitted* an image to the screen. On an image-generation
challenge that's the wrong tool for the actual question — "did it get the hands
right", "is that text real text or model soup" — because the answer lives in a
few hundred pixels of a 1024×1024 output that the fit view is downscaling.

It now pans and zooms:

- **Wheel zooms at the cursor**, exponentially (`s × e^(−Δy·0.002)`), so every
  notch is the same proportional step and trackpad deltas stay smooth. The
  listener is registered **natively with `{ passive: false }`**, not via
  `onWheel`: React's wheel listener is passive, and `preventDefault()` is what
  stops ctrl+wheel from zooming the whole browser window mid-recording.
- **Drag pans** (pointer events + pointer capture) once zoomed in.
- **Double-click toggles fit ⇄ 1:1** (or 2× when the image is smaller than the
  view, where there are no extra pixels to reveal).
- Toolbar top-left: −, magnification, +, `1:1`, `Fit`. Keyboard: `+`/`−` zoom,
  `0` refits, Esc still closes. **Digits other than 0 are deliberately unbound** —
  `RatingBar` owns 1–6 for score labels, and both listeners sit on `window`.

Things worth knowing before touching it:

- **`scale` is measured against the *fit* size, not the image's own pixels.**
  `scale: 1` always means "the whole image on screen"; `nativeScale =
  naturalWidth / renderedWidth` is the scale at which one image pixel covers one
  screen pixel. The readout shows `scale / nativeScale` — so a 4096px image opens
  at "25%", which is the honest number and tells you there's detail to go find.
  `1:1` is disabled when `nativeScale ≤ 1` (fit already shows every pixel).
- **Zoom-at-cursor is one line of algebra.** With a centred `transform-origin`, a
  point *p* of the image sits at *m = t + s·p* (m measured from the container
  centre), so pinning *p* while *s* changes gives *t′ = m − (s′/s)·(m − t)*.
- **Panning is clamped** to how much of the image hangs off-screen
  (`(fit·scale − viewport)/2` per axis), so at fit there's nothing to pan and the
  image can never be dragged out of view. Resize remeasures and drops back to fit
  rather than preserving a now-wrong offset.
- **`draggedRef`** suppresses the backdrop's close-click when a pan happens to
  end over the backdrop; `onPointerDown` also bails on `closest("button")`,
  because capturing the pointer would otherwise retarget a toolbar click away
  from the button that was pressed.
- Two rendering details that only show up once zoomed: `rounded-lg` is dropped
  (the radius scales too, and becomes a huge bite out of the corner), and
  `image-rendering: pixelated` kicks in past ~1.5× native, where smoothing would
  otherwise invent detail that isn't in the file.

## 8i. Recent changes (2026-08-02) — publish from the arena

Curating what the public site shows meant leaving for `/publish` and finding the
runs again by model + timestamp. But the fan-out on screen *is* the selection you
want to make, and the judgement is freshest while the answers sit side by side —
same argument as rating (§8g), and the same mechanism: every finished column is
already a persisted `Run`, so publishing is a flag flip on rows that exist.

Three controls, all `POST /api/publish` (the endpoint `/publish` already used):

- **Per column** — a 🌐/🔒 `PublishToggle` in the column header, next to
  "expand". Rating stayed out of the header because it's six buttons and a note
  field; this is one glanceable bit of state, and the header's
  double-click-to-focus gesture already ignores clicks landing on a `button`.
- **In the large view** — the same toggle as a labelled pill in the header, with
  the score badge: "how good is it" and "does it go in the video" are one pass.
- **Whole board** — a `Publish` section in the left rail (below Run), showing
  `n/N public` with "Publish all" / "All private". It only appears once a column
  has finished.

Notes:

- **`Run.visibility` defaults to private, `Challenge.visibility` to public.**
  `RunResult.visibility` is read back from the POST response rather than assumed,
  and session restore repopulates it, so a reopened fan-out shows what you
  already marked.
- **A public run inside a private challenge still never ships** —
  `publish-snapshot` keeps a `Run` only when `visibility === "public"` *and* its
  challenge survived the same filter. That's invisible until snapshot time, so
  the panel warns when `challengeVis === "private"` and offers a one-click
  "Publish the challenge too" (`challengeIds: [challengeId]`). `page.tsx` passes
  `challengeVisibility` for this.
- **Nothing here goes live.** Every control only marks rows; the public site sees
  only what `pnpm db:publish-snapshot` copies. The panel says so, because a
  button labelled "Publish" on a recording tool otherwise reads as "post it now".
- `setRunsVisibility(models, visibility)` re-checks each column still holds the
  same `runId` before painting — the same staleness guard as `scoreResult` (the
  DB write stands either way; only the stale paint is suppressed). The per-column
  toggles surface failures on themselves; the sidebar has its own
  `publishBusy` / `publishError`.

## 8j. Recent changes (2026-08-03) — whole-clip input (`vision-clip`)

Until now every "video" challenge in the arena was really an *image* challenge:
`vision-video` (now `vision-frame`) grabs one frame and the video never leaves
the browser — the naming confusion this created is what §8m fixes. With
video-input models now common on OpenRouter (57 in the catalog take video, 33
take audio), the arena can send the clip itself.

### 1. New challenge type + input mode
`vision-clip` (in `lib/types.ts`, the challenge form type list,
`ModelPickerModal.modalityFilters`, `arenaCatalogQuery`,
`presetBucketFor`). Input mode `clip`: load a video **or** audio file, see it in
a player, and the whole file is uploaded to `arena-clips/` and sent. Nothing is
re-encoded on the way — a browser can't transcode without shipping a wasm
encoder, and re-encoding is exactly what would destroy the audio track being
tested. Guidance in the panel is to keep clips short and low-resolution.

### 2. The audio asymmetry (the one real gotcha)
OpenRouter's content parts are **not** symmetric:

| Modality | Part | Source |
|---|---|---|
| image | `image_url` | URL or data URL |
| video | `video_url` | URL or data URL — provider fetches it |
| audio | `input_audio` | **base64 only — no URL form exists** |

So video costs nothing extra (pass the S3 URL through), while audio must be
fetched back off S3 and base64-encoded server-side before the request can be
built. That's the whole reason `lib/mediaInput.ts` exists, and why audio has a
size cap (`MAX_INLINE_AUDIO_BYTES`, 20 MB) that video doesn't.

Because the provider fetches video URLs itself, **the assets bucket must stay
publicly readable** — it already is (the same property the grabbed-frame flow
has always depended on).

### 3. Video carries its own audio
A model with audio input hears the clip's soundtrack from the `video_url` part;
a video-only model doesn't. Verified against the real API with a generated test
clip (6s, red→green→blue, a 1 kHz tone only during seconds 2–4):

- `qwen/qwen3.7-flash` — correct colour sequence with timings, then
  "NO AUDIO INPUT" (matches its declared `text+image+video->text`).
- `google/gemini-3.5-flash` — same colours, *plus* the tone.
- Standalone `.mp3` through `input_audio` — silence, steady tone, silence,
  with roughly correct boundaries.

That difference is the interesting thing to put on camera, and it's why the
picker re-queries by `clipKind`: loading an `.mp3` switches the catalog to
audio-input models, since a video-input filter would offer deaf models.

### 4. Shared plumbing
`readInputMedia` / `persistInputMedia` / `resolveInputMedia` in
`lib/runExecution.ts` (both run routes), `buildUserContent` / `buildMessages` in
`lib/openrouter.ts` — the latter also collapsed the message-building that was
copy-pasted between `runModel` and `runModelStream`, which is precisely how
media support could have landed on one path and silently not the other.

---

## 8k. Recent changes (2026-08-03) — split verdicts

A prompt that asks for its answer under headings ("## Visuals" / "## Audio") is
asking two questions at once, and the interesting comparison on camera is the
*same* heading across models — "who noticed the mic clipping?" As one blob of
prose that comparison is buried mid-paragraph.

`splitVerdictSections()` (`arenaShared.ts`, pure + unit-checked) parses an
answer into headed sections; `VerdictPanes` renders them as stacked labelled
panes in both `ResultColumn` and `LargeResultModal`, so headings line up
row-wise across columns.

Deliberately **opportunistic**: fewer than two headings → `null` → the caller
renders the plain `Markdown` it always did. Nothing in the schema or the
challenge declares "this challenge is sectioned" — the prompt is the only thing
that decides, so changing the format means editing the prompt, and existing
challenges (car identification) are untouched.

Parsing notes, all driven by what models actually emit:
- ATX headings (`#`–`####`) **and** whole-line bold (`**Audio**`, `**Audio:**`),
  because models use the latter about as often when asked for sections.
- Inline bold (`**Tip:** move the overlay`) is not a heading — only a line that
  is *entirely* bold.
- Fenced code blocks are content: a `# comment` inside one isn't structure.
- Text before the first heading is kept as an unlabelled lead-in pane; a headed
  section with an empty body is kept too (an empty "## Audio" is itself the
  finding).
- Heading → icon is matched on meaning (`/audio|sound|voice|mic|music/` etc.),
  so "🔊 On the audio" and "Audio" get the same icon; unknown headings get none.

### Field note: models take the escape hatch
A prompt of the form "if you received no audio, say exactly X" gets X from
models that **can** hear. `gemini-3.5-flash-lite` said "No audio reached me" on
a consultant-style prompt, then correctly reported "a beep at 00:02" on the same
clip when asked directly. Word the fallback narrowly ("only if you received no
audio stream at all — if you can hear anything, however faint, describe it").

Conversely `xiaomi/mimo-v2.5` is listed with audio input but answered `NONE` when
asked directly — and *invented* an audio description ("consistent tonal signal
pattern") under the consultant prompt.

> **Superseded 2026-08-08.** The 1kHz tone was the flaw, not mimo. A pure tone
> is hard to report even when a model does receive it, which is why that probe
> produced both false negatives and a hallucinated "tonal signal pattern". Re-run
> with *speech* — a spoken codeword — `xiaomi/mimo-v2.5` returns it verbatim and
> OpenRouter bills 47 audio tokens for the call. It hears. The "sloppy timing"
> reading of `nemotron-3-nano-omni` was the same artefact.
>
> Every verdict now comes from `pnpm probe-audio` (`scripts/probe-audio.ts`) and
> is stored on the model, not in this file — see §8q.

### Field note: audio inside a clip is a *probed* property (§8q)
`pnpm probe-audio` sends one committed stimulus two ways: `audio-probe.mp4` as a
`video_url` (a spoken codeword over a static yellow square) and the same audio as
a bare `input_audio` part. The codeword is only ever spoken and the square only
ever shown, so each channel proves itself — a model that can't name the square
never received the video, and its audio answer is `unclear`, not `deaf`.

Results are written to `OpenRouterModel.audioInVideo` / `audioStandalone` /
`audioProbedAt` / `audioProbeDetail`, which `db:sync-models` never overwrites.
The arena's `ModelInfoPanel` renders the verdict via `audioClaim()`
(`lib/models.ts`), which refuses to state a verdict without a probe behind it —
an untested model reads "not tested" even when the catalog implies an answer.

First full sweep (2026-08-08, 46 video-capable text-output models): **16 hear,
28 deaf, 2 inconclusive** (`gemma-4-31b-it:free` rate-limited,
`nemotron-nano-12b-v2-vl:free` never delivered the video). Deaf includes every
Qwen 3.5/3.6/3.7/3.8 VL, all `bytedance-seed/seed-*`, `z-ai/glm-4.6v` and
`glm-5v-turbo`, `gemma-4-*`, `minimax-m3`, `nova-2-lite`, `step-3.7-flash`,
`reka-edge`, `perceptron-mk1`. Hearing is the Gemini family, `meta/muse-spark-*`,
`nemotron-3-nano-omni`, `xiaomi/mimo-v2.5`.

Notably, catalog and probe **agreed 44/44**: every model advertising `audio`
input heard the clip, and no model lacking it did. The feared case — accepts a
standalone audio part but silently strips the track from video — does not occur
in the current catalog. That makes `inputModalities` a sound prior today; the
probe is what keeps it honest as models land.

---

## 8l. Recent changes (2026-08-03) — "Grab latest recording"

Recording a clip and then hand-navigating a file dialog to it is the slowest
part of the loop, and it happens on camera every take. The browser can't help:
whether a file dialog reopens in the last-used folder is OS/Chrome behaviour, not
something a page can set or rely on.

`GET/POST /api/admin/latest-clip` closes it. GET peeks at the newest file in
`CLIP_SOURCE_DIR` (default `~/Videos/Screen Recordings`, where Windows Game Bar
writes) so the button can name the take — "newest: Screen Recording ….mp4 · 8s
ago · 1.2 MB". POST reads that file and PUTs it to S3 server-side, returning the
same shape a browser upload produces, so everything downstream is identical and
`clipFile` simply stays `null` (there is nothing local left to upload).

The peek re-runs on **window focus**, because the moment that matters is
alt-tabbing back from stopping a recording — a mount-time fetch is stale by then.

Only possible because the app runs locally in dev: server and recordings share a
machine. Three things worth keeping:

- **The directory is server-configured and never client-supplied.** A path in
  the request body would turn this into "read any file on this box and publish it
  to a public S3 bucket". It is not worth the convenience.
- **Settle check.** A file still being flushed by Game Bar has a very recent
  mtime; if it's under 1.5s old the route waits and re-stats, and refuses with a
  409 if the size moved. Uploading mid-write yields a truncated clip that fails
  confusingly at the provider.
- **512 MB ceiling**, so a full session recording left in the folder produces a
  clear refusal rather than a very long silent upload.

`storeBuffer()` (`lib/s3.ts`) is the server-side counterpart to the browser
multipart flow — same key naming, so objects from either path sort together.

---

## 8m. Recent changes (2026-08-05) — `vision-video` → `vision-frame`, typed labels

`vision-video` named the *source* and mislabelled the *test*. Nothing about a
frame-grab challenge is video evaluation: one still is downscaled and uploaded,
an image-input model answers, and the video never leaves the machine. Sitting
next to `vision-clip` — which genuinely does send moving pictures — the old name
made the two look like variants of one thing when they are opposites.

**The value is now `vision-frame`.** `vision-video` and the older pre-split
`vision` are retired, not deleted: `normalizeChallengeType()` (`lib/types.ts`)
maps them onto `vision-frame`, and the three switches that care
(`ModelPickerModal.modalityFilters`, `presetBucketFor`, `arenaCatalogQuery`)
plus the new `arenaInputMode()` normalise before switching. A row that never
gets re-synced still buckets, filters and labels correctly instead of falling
through to the text defaults. The one affected row (`car-identification`) was
updated in dev.db; **re-run `pnpm db:publish-snapshot` to propagate**.

**Stored values are no longer rendered anywhere.** `CHALLENGE_TYPE_LABELS` and
`CHALLENGE_TYPE_HINTS` (`lib/types.ts`) own the display strings, read by the
challenge cards, the type filter row, the challenge header, and the type
dropdowns in the new/edit forms. The card badge used to be a cryptic mono
abbreviation (`VIS·V`, `VIS·C`, `VIS·I`) which said nothing at a glance; it now
reads "Video frame" / "Video clip" / "Image" / "Image gen" with the hint on
`title`. The filter row stopped upper-casing the raw slug for the same reason.

Adding a type now means: the union + `CHALLENGE_TYPES` + both label maps in
`lib/types.ts`, then the modality/bucket/input-mode switches. The form pages and
list UI pick it up for free.

---

## 8n. Recent changes (2026-08-07) — the clip is pinned in the large view too

`LargeResultModal` took a single `frameUrl` prop, so on a `vision-clip`
challenge the enlarged answer had **no input on screen at all** — the one place
you'd want it, since a clip verdict is a claim *about the clip* ("colours go
red→green→blue, there's a beep at 0:02") and the only way to check it on camera
was to close the modal and scrub the player in the exact-input panel. §8j
shipped clip input; this is the half of it that never reached the read-the-
result view.

The modal now takes `clip: { url, kind, seconds } | null` alongside `frameUrl`
and renders the same `sticky top-0` band with a playable element instead of an
image — `<video controls>` (or `<audio controls>` + the Music icon), captioned
"Input clip · 0:12". Exactly one band renders: `clip` wins, `frameUrl` is the
fallback, neither on prompt-only runs.

Two things worth keeping if you touch it:

- **"Bigger / Smaller", not the frame's enlarge-takeover.** `frameZoomed` swaps
  in an `absolute inset-0` view; doing that to a `<video>` moves it in the React
  tree, which **remounts it and throws away playback position and play state** —
  mid-recording that means re-scrubbing on camera. So `clipBig` only swaps the
  element's class (`max-h-[40vh]` ⇄ `max-h-[72vh]`) — same element, same node,
  playback survives. Same class of hazard as the `attachVideo` callback-ref
  dance in §7, different fix, because here there is only ever one copy.
- **Esc is deliberately not wired to `clipBig`.** The Esc chain unwinds real
  layers (enlarged frame → info card → close); a size toggle isn't one, and
  making it swallow a keypress would cost a press when closing the modal.

Audio clips get no size toggle — there's nothing to make bigger.

---

## 8o. Recent changes (2026-08-07) — the big rating sidebar

The compact `RatingBar` is a 13px control strip on the **bottom edge** of the
modal, which is the first thing a cropped viewport, a stream overlay or a
phone-sized player covers — so on stream the verdict was effectively invisible,
and it was easy to miss even while driving it. Big mode moves rating to a
**full-height sidebar** down the right side of the large view: the answer stays
readable next to it, and the score sits in the middle third of the frame where
nothing crops it.

Toggle: the **Big / Small** button at the right of the rating bar, or the **R**
key while a result is open (ignored while typing a note, same guard as 1–6).
The mode is a persisted preference, not a view layer — it rides in the
`arena-setup:<slug>` blob (so it survives a reload mid-recording) and lives in
`ArenaView`, because `LargeResultModal` is keyed by model and remounts every
time you open a different column.

**Subjective challenges** get the six labels as full-height buttons, best at the
top. Each wears its own colour as a **muted left edge stripe at all times**, so
the scale reads as a scale before anyone has voted; picking one gives *that
button only* the full colour fill, `text-lg font-black` and a coloured glow.
**Clicking the lit verdict again clears it** (`finalScore: null,
scoreLabel: null` — PATCH takes explicit nulls), because a misclick on camera
otherwise sticks until you go to the run detail page. Keys 1–6 toggle the same
way.

- The ramp is **its own six-stop scale**, not `scoreColor()`. That function
  buckets 0–100 into five colours, so "excellent" and "very good" would render
  as the same green and read as one block from across the room.
  `VERDICT_COLORS` gives each label a distinct hue (emerald → green → lime →
  amber → orange → red) as **static** Tailwind class strings — dynamic
  `bg-${x}-500` names don't survive Tailwind's scan.
- The fill carries **dark ink** (`text-zinc-950`), because white on lime/amber
  turns to mush at stream bitrates.
- **Only the picked verdict lights up.** The first cut filled every step at or
  below it, thermometer-style, on the theory that the height of the stack reads
  as the score. On camera it read as five verdicts at once — the eye takes six
  bright blocks as six selections, not as one level. Kept for the *numeric*
  control below, where a continuous fill is unambiguous.

**Numeric challenges** get a mercury thermometer instead: click or drag anywhere
on the track (pointer capture, so a drag that leaves the sidebar keeps
steering), a 5xl readout above, Save below. The colour ramp is a full-height
gradient with the *unfilled* part masked from the top, so the mercury's colour
at any level matches the ramp at that level — a fill that merely stretched a
gradient would show green at 20.

**Submit feedback** is a `SAVED ✓` badge that pops over the sidebar
(`animate-score-pop`, defined in `globals.css` — a small overshoot, 420ms).
The bar's 12px "Saved ✓" is fine for an operator and useless to an audience.

One structural change behind all this: rating state moved out of `RatingBar`
into **`useRatingControls`**, called once by `LargeResultModal`. Both surfaces
render from that one hook, so a verdict picked with the keyboard, in the bar, or
in the sidebar is the same save path, the same draft note, and the same
`justSaved` flash. Adding a third surface later means reading the hook, not
copying state.

### Field check: a published clip *does* play for viewers

Verified end to end, because "the model watched a video" is worthless on the
public site if the audience can't watch it too:

1. `POST /api/runs` persists the clip as an `Artifact` row (`type: "video"` /
   `"audio"`, `metadata.role = "input"`, `turnId` null) pointing at the S3
   object — §5.
2. `filterSnapshot()` in `scripts/publish-snapshot.mjs` keeps an artifact when
   its run survives, so the row reaches Turso with the run.
3. `ArtifactViewer` (`@/components/ArtifactViewer`) already had `video` and
   `audio` cases — an HTML5 player. The run detail page renders run-level
   artifacts under **"Run attachments"**, and the compare gallery renders them
   per run. Neither is admin-gated.
4. The S3 object is world-readable, checked with an unauthenticated ranged GET:
   `206 Partial Content`, `content-type: video/mp4`. Range support is what lets
   a `<video>` seek. That bucket policy is load-bearing for a second reason —
   OpenRouter's provider fetches `video_url` itself (§8j).

So the only step between a recorded clip and a viewer watching it is the
ordinary one: mark the runs public (arena toggle or `/publish`) and run
`pnpm db:publish-snapshot`. Nothing about clips needs special handling.

Two things that follow from this and are *not* bugs: every run in a fan-out
carries its own `Artifact` row for the same shared clip, so the compare gallery
shows one player per column (same URL, browser-cached); and a clip only ever
reaches the public site as an attachment on a **published run** — there is no
challenge-level "here's the clip" surface.

**Not a bug, for the record: rating already worked here.** `RatingBar` is the
bottom bar of this same modal for every finished column (`runId` + status
`done`), clip challenges included — six label buttons on a subjective challenge
(also keys 1–6), a 0–100 slider + Save on a numeric one, plus the optional note.
It renders for *no* other state, which is the likely source of the doubt: a
`running`, `error` or restore-of-a-failed-run column shows no bar at all,
because `PATCH /api/runs/<id>` refuses to score a failed run (§2).

## 8p. Recent changes (2026-08-08) — the arena renders returned pages

A `code` challenge asks for a complete single-file page. Until now the answer
arrived as **prose**: the column showed the markdown, so seeing the thing run
meant copy-pasting the source into a file. `ArtifactViewer` had rendered `html`
artifacts in a sandboxed iframe since the manual-result flow was built — nothing
ever *created* one from an automatic run. A fan-out on a code challenge is now a
wall of live pages, the same way an image challenge is a wall of images.

### The extractor — `src/lib/htmlArtifact.ts`

`extractHtmlDocuments(response)` pulls every complete HTML document out of a
turn's answer; `persistHtmlArtifacts()` stores each as an `html` Artifact on the
run **and** the turn (inline `content`, `mimeType: "text/html"`, `metadata.role
= "output"`). No S3 — unlike images, the page *is* text and lives in the row.

Three decisions worth keeping:

- **A block must look like a document** (`<!doctype html>` or `<html`) to
  qualify. This is the whole false-positive defence, and it is not theoretical:
  `three-bugs-and-a-lie` asks models to quote the broken lines they are patching,
  and they fence those as ```` ```html ````. Without the test every quoted
  `<circle …>` would have become its own empty iframe. Unfenced answers are
  accepted only when the response *starts* with the marker, so prose that
  mentions `<html>` can't trigger it.
- **An unterminated fence is kept**, deliberately against CommonMark. A model
  that hits its token ceiling mid-file produces exactly that, and half a rendered
  layout is a better diagnosis on screen than a column claiming nothing came
  back.
- **Not gated on `challenge.type === "code"`.** The document test is what
  decides; a creative-writing answer has no doctype, and if one does, rendering
  it is the right outcome. Gating would couple persistence to the taxonomy for
  nothing.

Wired into all three turn-creating paths: `persistFirstTurn` in
`lib/runExecution.ts` (so `POST /api/runs` *and* `/api/runs/stream` get it for
free), plus `refine` and `resubmit`. Refine matters most — a chat-mode code
challenge returns a fresh full file every turn, and comparing turn 3's page
against turn 1's is the entire point of `dont-break-it`.

### The arena side

`mediaFromTurnArtifacts()` gained a third bucket, `pages: string[]`. Note the
`if (!a.url) continue;` guard that used to sit at the top of its loop is now
per-branch: page artifacts carry `content` and no `url`, so hoisting the guard
back would silently drop every one of them.

`RunResult.pages` follows `images`/`audio` (one declaration, in `arenaShared` —
§8e). `ResultColumn` renders each page as a live `h-64` iframe above the write-up;
`LargeResultModal` renders it at `70vh`. Both use `sandbox="allow-scripts"`
**without** `allow-same-origin`, for the reason spelled out in `ArtifactViewer`:
the two together are spec-defined as effectively unsandboxed, and this is the
admin origin with the spending endpoints on it. It is also why the challenge
prompts ban `localStorage` — in a null origin, touching it throws.

Session restore in `page.tsx` now calls `mediaFromTurnArtifacts` instead of the
hand-rolled artifact filtering it carried before. That copy was the §8e drift
trap forming again: it would have kept working, silently, while showing no pages
on any restored session.

**Fixed in passing:** the large modal gated its media block on
`{(result.images?.length || result.audio?.length) && …}`. Once a run completes
those are always arrays, so a text-only answer evaluated `0 && …` and React
rendered a literal **"0"** above the text. Now wrapped in `Boolean()`.

---

## 8q. Recent changes (2026-08-11) — the round that produced no answers

Everything in this section comes out of one live fan-out: `translate-video-titles`, nine
models, fifty rows of JSON asked for at the app's 8,000-token default. Five
columns landed. **Two of them showed "(no text returned)". One stopped mid-JSON.
The Round Review then failed with "The judge's reply was not valid review JSON."**

None of that was the models. Reasoning tokens are billed against the same
`max_tokens` allowance as the answer and are spent *first*, so a reasoning model
given too small a ceiling returns `finish_reason: "length"` with `content: ""` —
it never reached the answer. Qwen burned 8,002 tokens and wrote 26,183 characters
of reasoning the app already had in hand and threw away. Muse Spark did the same.
Gemini stopped at row 4 of 50. The judge filled 6,000 tokens and stopped
mid-`aside` on its eighth slide.

So: one number was wrong, and three separate surfaces reported it as a model
failure. All four are fixed, and the fix is in four places because the *lie* was
in four places.

### 1. The budget belongs to the challenge

`Challenge.defaultMaxTokens` and `Challenge.reviewMaxTokens` (both nullable,
neither bumps the version — they don't change what was asked). Fallback chain
everywhere: **caller → challenge → `DEFAULT_MAX_OUTPUT_TOKENS`**, in
`POST /api/runs`, `/api/runs/stream`, `/refine`, `/resubmit`, and the reviews
route. `lib/tokenBudget.ts` restates the bounds without importing prisma, because
`ArenaView` is a client component and `lib/openrouter.ts` is not importable from
one.

In the arena: `defaultMaxTokens` arrives as a prop and seeds `maxTokens`. The
saved setup blob now also stamps `maxTokensDefault` — the challenge budget in
force when it was written — and the stored `maxTokens` is honoured **only while
that stamp still matches**. Without this, raising the challenge's budget (the fix
for a truncated round) would lose to localStorage and look like it did nothing.
A line under the field says where the number came from, offers a reset, and links
to the challenge editor.

Authoring guidance lives in `challenge-defs/AUTHORING_CHALLENGES.md`, which opens
with this failure because it is the one that costs a recording.

`Challenge.defaultReasoningEffort` (§8t) is the other half of this decision — it
sets how much of the budget gets spent before the answer starts — which is why
the two sit in one panel in the challenge form.

### 2. "(no text returned)" is now four different sentences

`RunModelResult.reasoningText` captures `message.reasoning` (string form) or the
text/summary parts of `reasoning_details[]` — `extractReasoning()` in
`lib/openrouter.ts`; the streaming path accumulates `delta.reasoning` and writes
it into the synthesized `rawResponse` in the same shape, so `reasoningFromRaw()`
reads a streamed turn and a blocking one identically. **Reasoning is never passed
to `onDelta`** — thinking must not scroll into the answer column as though the
model had said it.

`runOne` stores `text` verbatim (including empty) plus `reasoningText` and
`maxTokensUsed`. `emptyAnswerNote(result)` then decides what a completed-but-empty
column *says*, and the four cases are the point:

| Case | What the column now says |
|---|---|
| `finish_reason: "length"` | "Ran out of room before it answered — the 8,000-token ceiling went on thinking", plus the reasoning-token count and "raise Max tokens" |
| reasoning but a normal finish | "Thought, then returned an empty answer" — a provider fault, worth a retry |
| nothing at all | "Returned nothing at all", with the finish reason quoted. Since §8v this is a much rarer sentence: the most common cause of it — a payload that carried an error where the answer should have been — now fails the run instead |
| media, no text | nothing — an image model answering with an image is not missing anything |

`ReasoningFallback` renders the thinking, collapsed, labelled twice ("Reasoning,
not the answer. Do not score it."). It is shown **only when there is no answer**:
it is not what the model chose to say, and scoring it would be scoring the wrong
artefact. The truncation chip in the column header names the ceiling it hit
(`⚠ cut off at 8,000`) because the fix is a number and the operator needs it.

Restored sessions get all of this too: `page.tsx` selects `turn.rawResponse` and
runs `usageFromRaw` + `reasoningFromRaw` over it. That also retires a real
inaccuracy — a restored column used to report **zero** reasoning and cached tokens
for every run, with a comment claiming they weren't persisted. They were, inside
the stored completion payload.

### 3. JSON answers are formatted (`lib/jsonSalvage.ts`)

A challenge whose output contract is JSON came back as one 9,000-character line.
Unreadable on a stream, and unscoreable: you cannot count rows in it.

`useJsonView(text)` + `JsonToggle` + `JsonBlock` in `ArenaView`, in both the
column and the large view. It is **on by default when the whole answer is JSON**
(`looksLikeJson`) and off when JSON is wrapped in prose — because on these
challenges the prose *is* a scored failure and hiding it would hide the finding.
`highlightJson()` is a hand-rolled four-token colouriser over `JSON.stringify`
output; a highlighter dependency for one view isn't worth the bundle.

The salvage half matters more than the formatting. `scanJsonDocument()` walks the
document tracking string/escape state and a bracket stack, and on a reply that
simply *stops* it cuts back to the last complete value and closes what was open —
so a column truncated at row 43 is still readable, countable and scoreable. It
refuses malformed input (a mismatched bracket is not a cut) and it never invents
a value: a dangling `"key":` is dropped with its key. Every repair is reported
(`repaired`, `droppedChars`) and the UI states it, because "this model got cut
off" is the finding, not a footnote. `trailingChars` surfaces prose after the
JSON for the same reason.

### 4. A cut-off judge no longer loses the round

`salvageReviewPayload()` (`lib/roundReview.ts`) runs only after a strict parse
fails, feeds the repaired object through the *same* `validateReviewPayload`, drops
a final slide whose `aside` never arrived (it would render as a blank half-slide
the host pages into on camera), and returns a note. The route stores it in
`SessionReview.recoveryNote` and the review completes normally.

A recovered review **announces itself twice**: an amber line in the rail, and a
banner above the judge's own words in the modal. `JUDGE_MAX_TOKENS` went 6,000 →
16,000, and `Challenge.reviewMaxTokens` overrides it per challenge.

`RawReplyButton` puts the judge's reply, verbatim and copyable, behind one click —
on a failed review, on a recovered one, and (small, at the bottom) on a clean one.
Before this, a review that failed validation had its `rawResponse` sitting in the
database with no route to it anywhere in the UI: the only way to read what a
paid-for judge had said was a SQL query, mid-recording. It is rendered as-is, not
pretty-printed: this is the evidence.

---

## 8r. Recent changes (2026-08-13) — getting a result *out* of the arena

Three surfaces, one complaint: reading an answer on screen is solved, and doing
anything with it afterwards was not. Both additions are admin-only and both gate
themselves rather than trusting a caller to wrap them (§6).

### 1. `CopyButton` (`src/components/CopyButton.tsx`)

One icon, top-right of a result panel, puts `result.text` on the clipboard. It
sits in `ResultColumn`'s header beside the JSON toggle and the publish toggle, in
`LargeResultModal`'s header beside Close, and on both bubbles in the run detail
page's `TurnsSection`.

Two decisions worth keeping:

- **It copies the raw answer, never the rendered view.** The JSON formatter and
  the verdict panes are reading aids; the text as sent is the evidence, and on a
  JSON challenge the envelope (a stray fence, a line of prose before the brace)
  is itself scored. Copying the pretty version would destroy the thing being
  measured.
- **The gate is inside the component.** `isAdminMode()` is checked in
  `CopyButton`, not at each call site. The arena is already admin-gated by
  `page.tsx`, but the run detail page is public with admin islands, and a copy
  button appearing in production because someone forgot an `<AdminOnly>` is
  exactly the failure worth designing out. In a production build the compiled
  gate is `"true" === process.env.NEXT_PUBLIC_ADMIN_MODE`, which
  `docs/DEPLOY_DETAILS.md` forbids setting — so it renders `null`.

### 2. `PagePreview` / `PageActions` (`src/components/PagePreview.tsx`)

§8p put returned pages in a live `h-64` iframe. That is right for comparing six
of them and wrong for using one: `drop-the-slinky` needs a button press and ten
seconds of watching, `a-hundred-thousand` needs its frame counter read,
`three-bugs-and-a-lie` needs the patches applied and the file re-run. All of that
used to mean select → paste → save as `.html` → open.

`PagePreview` wraps the same iframe with an **Open / Save / Copy** strip.
`PageActions` is the strip on its own, for `ArtifactViewer`, which already has a
header of its own to hang it from.

- **Open** (`openPageInTab`, `src/lib/pageLaunch.ts`) opens a new tab whose entire
  body is one full-bleed `sandbox="allow-scripts"` iframe. The page is
  deliberately **not** served from our origin: the sandbox reasoning in §8p gets
  *stronger* at top-level, not weaker, because a model's script at the admin
  origin in a real tab could call the spending endpoints with the operator's own
  session. The shell costs one DOM node and keeps the null origin at any window
  size. `title` and `srcdoc` are set as properties, never written into the shell's
  markup — a page titled `</title><script>` would otherwise break out.
  Returns `false` when the popup is blocked, and the strip says so rather than
  appearing to do nothing.
- **Save** (`downloadPage`) writes `<challenge>--<model>.html`. The name is the
  point: a Downloads folder of `page.html`, `page(1).html` is not evidence of
  anything. The object URL is revoked on a timer, not synchronously — Firefox
  cancels an in-flight download if you release it immediately after the click.

`ResultColumn` and `LargeResultModal` therefore both take a `challengeSlug` prop
now, purely to name saved files.

**Note for the repair challenges:** `the-hundredfold-yen`, `the-queue-that-stopped`,
`page-two-again` and `works-in-firefox` quote TypeScript, SQL and YAML, so
`extractHtmlDocuments` correctly finds no page and no preview appears. That is the
`DOCUMENT_MARKER` false-positive defence in §8p doing its job, not a regression.

---

## 8s. Recent changes (2026-08-14) — adding models to a round that already ran

The complaint, verbatim: *"I ran a challenge and then decided that I should have
included a couple more models."* There was a button for re-running the columns
that **failed** and nothing at all for running the ones that were never picked.

The two workarounds both had real costs. Re-running the whole lineup pays for
six answers to obtain two and burns the original answers off the screen. Running
the extra models separately produces a second `arenaSessionId`, which splits the
round everywhere the session id is the unit — the history screen, session
restore, the Round Review, and any compare link built from `doneRunIds`.

### `runAdditional()`

Tick more models; a green **"Add N models to this round"** button appears under
Run with its own worst-case estimate (its own number, not a share of the lineup's
— the point of the feature is that you pay for two answers rather than eight).
`pendingIds` is `selected` minus everything already holding a column, and is
empty before the first fan-out, so the button cannot appear when "already run"
means nothing.

Mechanically it is `retryFailed()` aimed at a different set, and the sameness is
the design: same `sessionIdRef`, same `batchRef` token, same `lastAttachRef`, no
re-upload. The columns land in the round they joined because they *are* in it.

Consequences worth knowing:

- The Round Review picks its entrants by `arenaSessionId`, so an added column is
  in the next review with no extra plumbing. A review that already ran is now
  stale, and the panel says so ("2 columns finished after this review ran").
- `needsInput` rounds refuse when `lastAttachRef` is empty rather than running
  the prompt bare — a column that answered without the frame would sit in the
  comparison looking comparable.

### `roundVersionRef` — the part that is not cosmetic

A round answers one `ChallengeVersion`. A fresh "Run on all" takes whatever is
live and the first column home records which that was; **everything that joins a
round afterwards pins that id explicitly** via `POST /api/runs`'s optional
`challengeVersionId`, and a restored session seeds it from `runs[0]`.

Without it the feature quietly breaks its own premise. The whole point is to run
the same challenge later, and "later" is exactly when the prompt has been edited
— so the two models you added would answer v2.1 while the six on screen answered
v2.0, in one session, under one review, with nothing on any screen saying so.
Retries inherit the same fix for free.

`RestoredSession.challengeVersionId` exists for this and nothing else.

---

## 8t. Recent changes (2026-08-14) — reasoning effort, chosen and recorded

Until this, the app sent **no `reasoning` field at all**, on any path. Every
result ever recorded was therefore produced at *the provider's default effort* —
a different default per vendor, undeclared, and free to change under us when a
provider retunes it. That is a defensible way to run a benchmark ("what you get
when you just use the model") but it was never a decision, and no screen said it.

### The vocabulary — `src/lib/reasoningEffort.ts`

Pure constants, no prisma, so the Arena, the challenge forms and the routes share
one ladder: `none | minimal | low | medium | high | xhigh | max`, plus `null`
meaning **send nothing**. `formatReasoningEffort()` is the only place null is
phrased ("default"), because it is a specific claim and not a blank. It read
"provider default" until 2026-08-17: every use site prefixes the value with the
field name, so the chip said "effort provider default" and the run detail said
"Reasoning Effort: provider default" — two nouns colliding, a phrase the operator
had to parse before they could read the value. Whose default it is now lives in
the hover next to it (`REASONING_EFFORT_DEFAULT_HINT`, on the arena chip and the
run-detail card alike), which is where the rest of the caveat already was.

### The two new columns

`Run.reasoningEffort` records **what went on the wire**, written when the row is
created — before the call, so a failed run still says what it was attempting.
`Challenge.defaultReasoningEffort` is the durable per-challenge setting, seeding
the Arena the way `defaultMaxTokens` does (same "stored session preference loses
to a changed challenge default" stamping in the setup blob).

Both are nullable with **no backfill, deliberately**. Null means "no reasoning
field was sent", which is exactly true of every pre-existing run. There was
nothing to backfill *to*: **the completion never echoes the effort back**, so the
request side is the only record there will ever be — which is the whole argument
for writing it down.

### Resolution — `resolveReasoningEffort()` in `lib/openrouter.ts`

Caller → challenge → null, then **dropped for models that don't take the
parameter** (`supported_parameters` contains `reasoning` or `reasoning_effort`;
282 of 426 available models do). A lineup is one setting across a mixed bag, and
an image generator has no opinion about thinking. Models missing from the catalog
keep the effort — the operator asked explicitly. `runModel`/`runModelStream` send
whatever they are handed, verbatim; the resolver is the single place with the
rule, so what is sent and what is stored cannot drift apart.

`/refine` and `/resubmit` **inherit `run.reasoningEffort` and accept no
override**: turn 3 of a conversation, and sample 12 of a sampler, have to be
thinking as hard as the first, or the run stops being one comparable thing.

### The field note that changed the design: `none` is not universally accepted

Measured against live endpoints on 2026-08-14, same one-line prompt:

| model | `effort: "none"` |
|---|---|
| `openai/gpt-5.6-luna` | ok, 0 reasoning tokens |
| `qwen/qwen3.7-flash` | ok, 0 |
| `anthropic/claude-sonnet-5` | ok, 0 |
| `google/gemini-3.6-flash` | **HTTP 400** "Reasoning is mandatory for this endpoint and cannot be disabled." |
| `x-ai/grok-4.6` | **HTTP 400**, same |

Both rejecting models advertise `reasoning` *and* `reasoning_effort`, so the
catalog cannot predict this and the call is the only way to find out. `minimal`
was accepted by all five — though it is not the same thing, still spending 50
reasoning tokens on Grok and 118 on Qwen.

The app **does not retry such a failure without the field**. A run recorded as
`none` that actually ran at the provider's default would be precisely the silent
mislabelling this whole feature exists to stop. It fails, and `friendlyError()`
maps the message to "this model can't turn thinking off — use minimal".

### On screen

- **Arena Run panel**: an `Effort` select beside Max tokens and Temperature,
  defaulting to `default`. Under it: how much of the *current lineup* the rung
  actually reaches (counted from the catalog), the budget warning on
  `high`/`xhigh`/`max` (thinking is spent from `max_tokens` first — §8q), and the
  `none` warning above.
- **Column footer**: an `effort <rung>` chip **only when one was sent**. A
  "default" chip on eight of nine columns would spend the eye on the thing that
  didn't happen.
- **Large view + run detail page**: stated either way, because that is where an
  answer gets judged and where the record lives.
- **Challenge header**: a chip when the challenge pins a rung.

### The judge gets its own rung

`Challenge.reviewReasoningEffort` and `SessionReview.judgeReasoningEffort` are
the judge-side twins, and they are **deliberately separate fields** rather than a
reuse of the entrants' effort. The two answer different questions: the entrants'
rung is part of what is being *measured* (and leaving them at their own defaults
is the honest baseline), while the judge is the *instrument*, and how hard the
instrument thinks is a property of the measurement rather than of the thing
measured. A round can perfectly well ask nine models to answer at their own
defaults and then have one judge read all nine at `high`.

`POST /api/reviews` takes an optional `reasoningEffort` in its body (same
precedence as its `judgeModel` override: body → challenge → null), validated
*before* the review row is created — a review is the one call with no cheap
retry, since re-running it pays for every answer in the round again.

The Round Review panel's `Effort` select **persists to the challenge** the way
its judge picker does, rather than being a per-firing override: a review re-fired
next week should be readable the same way as the one on screen. It also carries
the `none` warning, and a note that the judge's thinking is spent from
`reviewMaxTokens` first. When a review on file was judged at a different effort
from what the button would use now, the panel says so — the same courtesy the
`judgeChanged` line already extends for the judge's identity.

The deck at `/review/[id]` is deliberately left alone: it is the viewer-facing
artifact, and the effort is an operator's fact.

### The review may not come back in this sitting (2026-09-10)

`POST /api/reviews` now picks its endpoint per firing. **Batch is the default**:
half price, up to 24 hours. It stays synchronous only when the judge is being
shown the entrants' own media (the Batch API is text-only), when the judge has no
`:batch` catalog row, or when it is 10:00–17:00 Eastern *and* the round projects
under $0.10. The rule and its numbers are §14 of
`docs/design/20260808_META_EVALUATION_AND_ROUND_SLIDESHOW.md`.

What that means for this panel:

- POST answers **202** with `status: "queued"` instead of a deck. The panel shows
  a queued banner carrying the reason it batched and the batch's live progress,
  and the run button is disabled while it waits.
- The panel polls `GET /api/reviews` every 30s, and that GET **collects** — it
  checks the batch before answering. Thirty seconds against a 24-hour window is
  deliberately unhurried: each poll is a real call to OpenRouter.
- Closing the tab loses nothing, and the banner says so. The answer is collected
  next time the round is opened, or by `pnpm batch-poll`.
- **Auto-review now usually queues rather than answering.** An armed round that
  finishes at 2 a.m. has no deck at 2:05 a.m. That is the intended trade.

### What this does NOT buy

Pinning every model to one rung does not make a round apples-to-apples. One
vendor's "high" is not another's in tokens, time or money, and OpenRouter's
translation between the rung ladder and a raw token budget is a percentage rule,
not a measurement. It makes a round **declarable** — describable exactly
afterwards instead of "whatever nine vendors felt like that day". Every surface
that offers the control says so.

---

## 8u. Recent changes (2026-08-14) — the same rounds, run unattended

`pnpm batch-run <plan.json>` runs a lineup against a collection of challenges
with nobody watching. Full notes in **`docs/design/20260814_BATCH_RUNS.md`** (repo root);
what matters from the Arena's side:

- **A batch item is an arena round.** Same `Run.arenaSessionId` stamping, so
  batch output appears in the history screen, restores at `?session=<id>`, is
  picked up by the Round Review and publishable from `/publish` with no new
  concepts anywhere. Nothing downstream knows the difference, which is the
  design — and it is also the honest answer to "are the pre-recorded results
  real": they come off the same code path as the live ones.
- **`POST /api/runs` is now a wrapper.** Everything below its body parsing moved
  to `executeRun()` in `lib/runExecution.ts` (challenge + version resolution, the
  run row, input artifacts, OpenRouter / `script/…` dispatch, the turn). The
  route's request and response contracts in §5 are unchanged — verified against
  the success path and the 400/404/500 paths — but if you are chasing run
  behaviour, the code is one file over now. Same rationale as `persistFirstTurn`:
  the batch runner needs the identical sequence with no HTTP near it, and a
  second copy would drift.
- **The three item shapes mirror three Arena buttons.** A fresh round is Run, a
  session re-run is Run on a restored session, and `extendSession` is
  `runAdditional()` (§8s) — same session id, same input off S3, same pinned
  `challengeVersionId`, and for the same reason.
- **The preset lineups are shared.** The runner reads `data/arena-preset.json`
  per bucket (`presetBucketFor`), so "lineup": "preset" in a plan means exactly
  what the **Preset lineup** button means in the Arena. Save a lineup there and
  the batch inherits it.
- **`devLog` can be silenced** (`DEVLOG_QUIET=1`, set by the runner unless
  `--verbose`), read per call rather than captured at module load. The dev
  server is untouched.

---

## 8u. Recent changes (2026-08-16) — the previews that showed nothing

One round, `two-kilobyte-wonder` session `3cffe64d`, eight models. Three columns
showed an empty white rectangle, one column intermittently took the whole page
down with "page unresponsive", and a fourth column's page only appeared after a
refresh. **The three empty ones were correct files.** Everything below comes out
of that.

### 1. The bug: a sandboxed frame does not know how big it is yet

`sandbox="allow-scripts"` without `allow-same-origin` — which every model-HTML
frame in this app uses, for the reason in §8p — gives the frame a **null origin**,
and Chrome runs a null-origin frame out-of-process. A frame that is *navigated in
the same breath as it is inserted* starts parsing before its size has reached
that process. Measured inside such a frame:

```
parse:      innerWidth=0   innerHeight=0   documentElement.clientWidth=0
load:       innerWidth=0   innerHeight=0        ← still zero at load
resize evt: innerWidth=220 innerHeight=256      ← the real size, finally
```

A size-coding challenge rewards exactly `c.width=innerWidth`, so three of the six
answers that returned a page sized their canvas **0 × 0** and painted a complete
scene into no pixels. The three that rendered were the three using a literal
`width=400` or CSS. It was never a fact about the models, and it silently
punished the responsive answers.

The three assignment strategies, measured:

| how the frame is navigated | `innerWidth` at parse |
|---|---|
| `srcDoc` set in markup (what this was) | **0** |
| appended empty, `srcdoc` set in the same task | **0** |
| appended empty, **layout forced**, then `srcdoc` | 220 ✅ |

**The forced reflow is the load-bearing part, not the deferral.** `LivePageFrame`
mounts the iframe empty and assigns `frame.srcdoc` in an effect after reading
`frame.offsetWidth`. Do not "tidy" that back into a `srcDoc` prop.

A `blob:` URL also sizes correctly and is **not** an option: a null-origin frame
cannot read a blob owned by our origin, so the frame never loads — no child
frame, no console error, just white. It was tried against the real app before
being ruled out; a local `file://` test had wrongly suggested it worked.

`openPageInTab` (`lib/pageLaunch.ts`) had the identical bug and got the identical
fix. That one was the most misleading form of it: **Open** produced a blank tab
with no source, which reads as "the model returned an empty file".

### 2. `LivePageFrame` — one page runs at a time

`src/components/LivePageFrame.tsx`, used by `PagePreview` (both arena surfaces)
and `ArtifactViewer`. A page is now a **poster** until you click it, and starting
one stops whichever was running.

Grok 4.6's answer to that round contains `for(i=w/200+2;i--;)`, which terminates
only when the counter hits *exactly* zero — at any window width making it
fractional it counts down through negatives forever. Sandboxed frames from one
parent can share a renderer process, so that single column froze its neighbours:
verified directly, a page holding the candle answer alone renders, and the same
page holding the candle plus Grok renders nothing at all. That is the
"unresponsive" report and the candle that needed a refresh, and the candle was
never the problem.

Eight columns of `requestAnimationFrame` was the other half of the argument, and
code challenges are only going to get heavier.

- The slot is **module state** with `useSyncExternalStore`, not context: the
  previews are spread across `ResultColumn`, `LargeResultModal` and
  `ArtifactViewer`, which share no provider.
- Unmounting releases the slot, so a preview scrolled out of a closed modal
  cannot hold it.
- **There is deliberately no "run all".** A button whose only function is to
  reintroduce the failure mode is not a feature. The cost is real — six pages can
  no longer be compared in one glance — and **Open** is the answer for actually
  watching one, as it always was.
- Verified after the change: starting Grok hangs only its own frame, the parent
  page still answers in 2ms, and starting another page tears Grok's frame down
  and renders normally.

### 3. The idle panel is dark

The poster is `bg-zinc-950`, and `bg-white` now appears **only** behind a frame
that is actually running. Two reasons: a grid of white rectangles is a lot of
light to put in front of someone watching the resulting video at night, and an
idle panel is our furniture, not the model's page. White stays for a live frame
on purpose — a page with no background of its own is white in a real browser, and
showing it on dark chrome would misreport what the model wrote.

The poster carries the model and the answer's **real UTF-8 byte count**, which on
a byte-budget challenge is half the scoring.

---

## 8v. Recent changes (2026-08-18) — the error that was filed as an answer

### The bug: OpenRouter says "aborted", the column says "returned nothing"

A `gemini-3.7-flash` column on `stream-audit-consultant` came back in 10.9s with a
green tick, `0 in / 0 out / 0 total`, `$0.0000`, `saved ✓`, and the sentence
**"Returned nothing at all. No text, no media, 0 output tokens, finish reason
'unknown'."** That reads as a model that produced nothing. It wasn't.

`Turn.rawResponse` for that run held, in its entirety:

```json
{"error":{"message":"The operation was aborted","code":504}}
```

OpenRouter answers **HTTP 200 with an error body** when a generation dies after
the response has been opened — an upstream timeout, a provider aborting
mid-generation, a file the provider could not fetch. There is no `choices` array.
The OpenAI SDK does not throw, because it was a 2xx. `runModel` then read
`choices?.[0]?.message?.content ?? ""` → empty answer, `finish_reason` → null,
`usage` → undefined, and `executeRun` filed the run as **completed**.

Three rows in the local DB were like this. The other two are worth quoting,
because they show what was being thrown away:

- `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free` — *"Failed to load video
  from https://…/clip.mp4: Host 'johanna-benchmarks-assets.s3.amazonaws.com'
  resolves to blocked IP '10.96.5.99'"*. The provider could not reach our S3
  clip. Recorded as a model that said nothing.
- a second `gemini-3.7-flash`, same 504.

This is the same class of bug as the refusal that rendered as a blank column
(§`refusalText`) and the reasoning that rendered as "(no text returned)" (§8q):
**the app had the explanation in hand and dropped it.**

### The fix — `throwIfErrorPayload()` in `lib/openrouter.ts`

Any payload carrying an `error` is raised as the same `OpenRouterHttpError` a
non-2xx raises, which puts it on the failure path that already exists:
`summarizeRunModelError` → `markRunFailed` → an Arena column that prints
`friendlyError` ("Upstream timeout — the provider took too long. Try again.")
above the provider's own words, verbatim. Called from three places:

| Path | What it catches |
|---|---|
| `runModel` (blocking chat) | the 200-with-`{error}` above, **and** a 200 with no `choices` at all |
| `runModelStream` | an error chunk mid-stream, plus a stream that ends having produced no text, no reasoning, no refusal and no finish reason (a dropped connection, not an empty answer) |
| `runImageModel` | the same shape from `POST /api/v1/images` |

The streaming guard throws **even when some text already arrived**, deliberately:
a half-written answer recorded as a finished one is a column that gets read out
on camera and scored as the model's work.

### The rows already on the record — `errorFromRaw()`

Nothing was migrated. `errorFromRaw(turn.rawResponse)` pulls the error back out
of the stored payload, and `page.tsx` restores a `completed` run that carries one
as an **error column** — the same trick `usageFromRaw` / `reasoningFromRaw` /
`refusalFromRaw` already use. Reopen one of those sessions and it now says
"Upstream timeout" with the raw line under it, instead of blaming the model.

### Why you couldn't re-run that column

`retryFailed()` only ever picked columns with `status === "error"`, and this one
was `done`. So the round had a dead column and the only remedies were re-running
the whole lineup (paying for every other model again, and splitting the
comparison across two sessions in the history) or living with the hole.

Two things fix that. The error now *is* an error, so "Retry failed" catches it —
and `rerunOne(model)` gives every column a ⟳ in its header, finished ones
included. An empty answer, a truncated one, a verdict the model fumbled: one
click puts that column back in flight inside the same round. Session restore
already prefers the newest run per model, so the round reloads with the answer
that replaced the old one.

---

## 8w. Recent changes (2026-08-21) — the vision bucket gets its own lineup

`PRESET_BUCKETS.vision` pointed at `PRESET_LINEUP` from the day buckets existed.
That was never a decision, only an absence of one: image input is the *widest*
catalog in the app — the opposite of the clip problem in §8j — so the text
lineup's five names can all answer a still, and nothing ever forced the question.

What forced it was the hand-ticking. The 2026-08-14 car-ID round ran five
columns, and two of them (`x-ai/grok-4.6`, `bytedance-seed/seed-2-1-turbo`) were
selected by hand because the preset did not carry them. A preselected lineup
exists precisely so that the lineup a round is recorded on is a decision made in
advance rather than under a running camera; a bucket where two of five columns
are typed in each time is not getting that.

So `VISION_LINEUP` (in `arenaShared.ts`, beside `PRESET_LINEUP` and
`CLIP_LINEUP`) is the text five plus three:

| Added | Why |
|---|---|
| `x-ai/grok-4.6` | already hand-ticked on car-ID rounds |
| `bytedance-seed/seed-2-1-turbo` | same, and it is already in `CLIP_LINEUP` |
| `deepseek/deepseek-v4-flash-vision-exp` | listed 2026-08-21; DeepSeek's only image-input model in the catalog, and $0.22/M in — the floor of the lineup's price range |

Eight columns rather than five, which the bucket can afford in a way the text
one cannot: a still costs `IMAGE_TOKENS_ESTIMATE` once per column and nothing
else. Price now spans ~23× end to end. That is not a designed axis the way
`CLIP_LINEUP`'s two are — it is a spread worth not collapsing, because "the
$0.22/M answer is nearly the $5/M answer" is only visible if both are in the row.

`text` keeps `PRESET_LINEUP` unchanged. `pnpm check-presets` now covers 13 ids
rather than 11 and reports zero behind the catalog.

---

## 8x. Recent changes (2026-08-27) — the third column that was never there

On a 1576px window the results grid showed **three** columns, and the page had a
horizontal scrollbar. Both were the same bug, and the scrollbar was the tell.

The two tracks of `lg:grid-cols-[420px_1fr]` had no `min-w-0`. A grid item's
automatic minimum size is its *min-content* width, so the `1fr` track cannot
shrink below the widest thing inside it — and on a code challenge the widest
thing inside it is a fenced HTML page in somebody's answer, one line about 3,000
pixels long. `overflow-x-auto` on the `<code>` block does not help: that rule
sizes the item it is written on, not the ancestor whose track is being computed.

So the right-hand track grew to 1353px inside a 1068px space. The page scrolled
sideways by 253px — and the `@container` sitting in that track dutifully
reported 1353px, which clears `@6xl` (1152px), which is `grid-cols-3`. The
container query was not wrong. It was measuring a width the window did not have.

**The fix, in two parts:**

1. `min-w-0` on both tracks (`ArenaView`, either side of the `lg:grid-cols-…`
   grid). The track now takes its 1fr share, the code blocks scroll inside their
   own boxes as they were always meant to, and the page does not scroll
   sideways.
2. The results grid is capped at **two** columns: `grid-cols-1 @3xl:grid-cols-2`,
   and the `resultIds.length >= 3` / `=== 2` branches collapse into one
   `>= 2`.

Two is not a preference, it is the arithmetic. The page is `max-w-[1600px]`; the
rail and the gap take 444px; the results container therefore tops out around
1090px however wide the monitor is. Three columns out of 1090px is three 340px
slivers, each carrying a model badge, a token row and a wrapped answer — which
is unreadable at broadcast resolution, and broadcast is the only place these
columns get read. The `@6xl` tier was unreachable by honest measurement; the
only thing that ever triggered it was the overflow above.

**What this did not fix.** The global `Nav` still overflows below about 1030px
(the links plus the `whitespace-nowrap` clock exceed its `max-w-7xl` row), so a
narrow window still gets a horizontal scrollbar — from the nav, not the arena.
Everything from the arena's own markup fits at every width now.

**How it was measured**, for the next time a layout question comes up: Playwright
at a fixed viewport, walking every element for `getBoundingClientRect().right >
documentElement.clientWidth` and keeping only the ones with no offending
descendant. That names the leaf that is actually too wide instead of the twenty
ancestors stretched by it. Injecting `.grid > * { min-width: 0 }` and
re-measuring confirms the cause before anything is edited.

---

## 9. Runbook — adding a model to rounds that already ran

A model lists on OpenRouter on a Wednesday; four rounds were recorded on the
Tuesday. This is the procedure for getting the newcomer into **those** rounds
rather than into a fifth session that compares against nothing.

The mechanics are §8s (the Arena's button) and `docs/design/20260814_BATCH_RUNS.md` §5 (the
batch runner's `extendSession`). This section is the part neither of those
covers: **what goes wrong, in the order it goes wrong.** Everything below is
from rounds that actually failed.

### 9.1 Which route

| | Arena — "Add N models to this round" | `pnpm batch-run` with `extendSession` |
|---|---|---|
| Best for | one round, in front of you, one or two models | several rounds at once, unattended |
| Version pinning | automatic (`roundVersionRef`) | automatic, and it **refuses** on a mismatch |
| Budget / effort | **the challenge's, not the round's** — see 9.4 | stated in the plan, per item |
| Record of what was asked | none beyond the run rows | the plan file, tracked in git |
| Refuses a model already in the round | button just doesn't offer it | yes, by name, before spending |

For anything more than one round, prefer the plan file. Not for the automation —
for the **provenance**. A round's budget is not recorded anywhere in the database
(9.4), so the plan file is the only durable statement of what the late arrival
was given, and that is exactly the question asked when the column looks odd three
weeks later.

### 9.2 Audit the round before you extend

An extend resolves `models = add − (models that ANSWERED in that session)`, and
"answered" is a test on `Run.status`, **not** on whether there is an answer. The
three states, and only the first is what it looks like:

1. **`completed`, non-empty** — really in the round. Correctly skipped.
2. **`failed`** — fair game, re-attempted. This is a repair, and naming the model
   is how you ask for one.
3. **`completed`, zero characters** — the trap. The round has a blank column, the
   extend sees the model as present and refuses to add it, and the blank stays
   forever.

State 3 is the common outcome of everything in §10 below: a run that spent its
whole ceiling thinking is a *successful call* that returns nothing. It is billed,
it is persisted, and the batch ledger reports it as `1/1 done`.

So run this first — it is the whole pre-flight:

```ts
// scripts/_tmp-audit.ts — npx tsx scripts/_tmp-audit.ts
import { prisma } from "../src/lib/db";

const SESSION = "de3a4cfb-cf8f-4e2e-b5c3-9bef0b1114aa";

const runs = await prisma.run.findMany({
  where: { arenaSessionId: SESSION },
  include: { turns: true, challenge: true, challengeVersion: true },
  orderBy: { createdAt: "asc" },
});
for (const r of runs) {
  const t = r.turns.at(-1);
  console.log(
    r.model.padEnd(34),
    r.status.padEnd(10),
    `v${r.challengeVersion?.majorVersion}.${r.challengeVersion?.minorVersion}`.padEnd(6),
    `eff=${r.reasoningEffort ?? "-"}`.padEnd(12),   // parity: 9.4
    `fin=${r.finishReason ?? "-"}`.padEnd(14),      // "length" = hit the ceiling
    `ans=${t?.response?.length ?? 0}c`.padEnd(10),  // 0 with status completed = state 3
    `out=${r.totalOutputTokens}`                    // == the ceiling, on a "length"
  );
}
```

`fin=length` next to `ans=0c` is the signature. `out=` on such a row *is* the
budget that round gave that column, which is the only place the number survives.

### 9.3 Repairing a state-3 column

Record the run as what it was, then extend. Do **not** delete the row: the failed
attempt is a true fact about the round, and session restore keeps one column per
model and lets the later run supersede the earlier one, so the repaired round
shows the good answer without the history being edited.

```ts
await prisma.run.update({
  where: { id: "<runId>" },
  data: {
    status: "failed",
    errorMessage:
      "Provider default effort spent the whole 40,000-token budget on reasoning " +
      "(40,000/40,000 completion tokens were reasoning_tokens) and returned an " +
      "empty answer at finish_reason length.",
  },
});
```

Write a real message. It is what the next person reads instead of re-deriving
this, and `errorMessage` is what the Arena shows in the column.

> Back the database up first — `[local path]`, timestamped. Changing a recorded
> run's status is a destructive change to results a video may already show.

### 9.4 Parity — give the newcomer what the round gave everyone else

This is the failure that prompted this section, and it is a **gap in the design,
not an operator error.**

`RestoredSession` (in `arenaShared.ts`) carries `challengeVersionId` so that
anything joining a round later answers the same prompt — §8s is emphatic about
why. It does **not** carry the round's `maxTokens` or reasoning effort. So when
you restore a session and click "Add N models to this round", the newcomer is run
with `maxTokens` seeded from `Challenge.defaultMaxTokens` and effort from
`Challenge.defaultReasoningEffort` — *the challenge's* numbers, not the round's.
Nothing on screen says they differ.

**Measured, 2026-08-26.** Session `de3a4cfb` (`turn-two-cards`) was recorded by
`batch-plans/turn-two-cards-2026-08-26-more.json` at `maxTokens: 128000` and
`effort: "medium"` — all sixteen columns. `qwen/qwen3.8-flash` was added live in
the Arena the next day and silently got 40,000 tokens (the challenge default) and
no effort rung. It spent 40,000 of 40,000 completion tokens on reasoning —
145,972 characters of it, still enumerating "potential issue: … no" when the
ceiling cut it off — and returned zero characters at `finish_reason: "length"`.
The round's other sixteen columns had answered comfortably under settings the
newcomer was never given.

So, before adding anything to a round:

- **Effort** is recoverable per run: `Run.reasoningEffort` on the round's
  existing rows (the `eff=` column in 9.2). Match it.
- **The budget is not recorded.** No column on `Run` holds it. Recover it from
  the plan file that produced the round (`batch-plans/`, tracked in git), or from
  `out=` on any column that finished at `length`. If neither exists, the round
  ran at whatever `Challenge.defaultMaxTokens` was **at the time**, which may not
  be what it is now.
- In the Arena, set **Max tokens** and **Effort** by hand to those values before
  clicking Add. In a plan, state both on the item.

An override is still a thumb on the scale when it *diverges* from the round —
`docs/design/20260814_BATCH_RUNS.md` §5 is right about that. But matching the round is not an
override, it is the correction; and the Arena's defaults are what quietly
diverge.

### 9.5 The two refusals, and when `--force` is right

The batch runner stops rather than guessing. Both refusals are real questions.

**"already answered in session …"** — the model already holds a column. Almost
always this should have been a new round, or it is a state-3 column that needs
9.3 first. `--force` skips the named models (never re-runs them).

**"session answered v1.0, but the challenge is live at v1.1"** — added models
would answer the version the round answered, which is correct by the pinning rule
and invisible on every screen. Read the version's `changeNote` and decide:

- *A rewording.* Extend with `--force`. A second session would split the
  comparison for nothing. `turn-two-cards` v1.1 says so outright — "same board,
  same eight animals, … so v1.0 answers are still answering this question."
- *The task changed.* The extend is a quiet error; make it a new round on the
  live prompt instead.
- *Somewhere between* — e.g. `two-kilobyte-wonder` v2.0 added a ban list. If the
  goal is "add this model to **the recorded round**", v1.0 is still right,
  because the round's other columns are v1.0 answers and comparability within the
  round is the point. Say so in the item's label.

`--force` is a global flag, not per item. Check `--dry-run` output for **every**
`note:` line it prints before running with it.

### 9.6 Always `--dry-run` first

```
$ pnpm batch-run batch-plans/coding-2026-08-26-qwen-3-8-flash.json --dry-run --force

   1. two-kilobyte-wonder +qwen3.8-flash           v1.0   1 model    ≤ $0.0603
      note: --force: round answered v1.0, challenge is live at v2.0 — added models answer v1.0
   2. the-queue-that-stopped +qwen3.8-flash        v1.0   1 model    ≤ $0.0604
   3. the-same-soldier +qwen3.8-flash              v2.0   1 model    ≤ $0.0604
   4. drop-the-slinky +qwen3.8-flash               v1.0   1 model    ≤ $0.0603
```

**`1 model` on every line is the thing to check.** Anything higher means the plan
is about to re-run columns the round already holds — twenty times the cost, and
it replaces answers a video has already shown viewers with different ones. The
per-item version (`v1.0`, `v2.0`) is read off the runs, not off the plan, so it
is also a free check that each session id is the round you think it is.

### 9.7 The batch exits; the round is not finished

The ledger says `"status": "done"` for a run that produced nothing, and the
summary prints `1/1 done`. Both are telling the truth about the *call*. Neither
is a claim that there is an answer in it.

Re-run the 9.2 audit afterwards and look at `ans=`. `costUsd` equal to the item's
worst-case estimate is the same tell for free: a column that spent its whole
ceiling is usually a column that never reached the answer.

---

## 10. Max tokens, reasoning tokens, and the empty column

The single most expensive misunderstanding in this repo, restated in one place
because it has now cost four separate rounds.

### 10.1 There is one budget and thinking is spent from it first

`max_tokens` is not the answer's allowance. It is the allowance for
**reasoning + answer**, and reasoning is spent first. A reasoning model given too
small a ceiling returns `finish_reason: "length"` with `content: ""`. It never
reached the answer. Nothing about that is a model failing the task, and on three
separate surfaces it used to look exactly like one (§8q).

The corollary that keeps catching people: **with no effort rung set, `max_tokens`
is not a budget for the answer — it is the length of rope the reasoner gets.**
Raising it hands the model more room to think, not more room to write.

### 10.2 Which is why a bigger number is often not the lever

| Round | Budget | Effort | Outcome |
|---|---|---|---|
| `translate-video-titles`, 2026-08-11 | 8,000 (app default) | provider default | 2 columns empty, 1 stopped mid-JSON, judge truncated (§8q) |
| `two-kilobyte-wonder` +`qwen3.8-27b`, 2026-08-14 | 64,000 | provider default | 64,000/64,000, 0 chars, `length` |
| `the-same-soldier` +`ox-alpha`, 2026-08-20 | 40,000 | provider default (= its `max`) | 0 chars, `length` |
| — same column, repaired | 40,000 | **`medium`** | 25,948 chars, `stop` |
| `turn-two-cards` +`qwen3.8-flash`, 2026-08-26 | 40,000 | provider default | 40,000/40,000 reasoning, 0 chars, `length` |
| — same column, repaired | **128,000** | **`medium`** | 97,517 reasoning + 17,265 chars of answer, `stop` |

Read the pairs. `ox-alpha` was fixed by the **rung alone** — the budget did not
move at all, and 0 characters became 25,948. `qwen3.8-27b` shows the converse:
its budget was already 64,000, four times what the failing round had, and with no
rung it still returned nothing. Neither dial is the answer on its own.

`qwen3.8-flash` needed **both**, and its numbers are the ones to reason from: at
`medium` with 128,000 it spent **97,517 tokens thinking** and 5,896 writing. Its
40,000-token attempt was never going to finish no matter what rung it was given.
So: **the rung is what makes a model stop thinking and start writing; the budget
has to be large enough for it to do both.** Set the rung first — an unbounded
reasoner will take whatever rope you give it — then size the budget from what the
rung actually spends, which you can only find out by running it once.

### 10.3 The three ceilings, in the order they bind

| | Where | Value |
|---|---|---|
| App default | `DEFAULT_MAX_OUTPUT_TOKENS` / `DEFAULT_MAX_TOKENS` | 16,000 |
| App ceiling | `MAX_OUTPUT_TOKENS_CEILING` (`lib/openrouter.ts`), mirrored as `MAX_TOKENS_CEILING` (`lib/tokenBudget.ts`) | 200,000 |
| **The model's own** | `OpenRouterModel.maxCompletionTokens`, from the catalog | per model |

`clampMaxTokens()` silently clamps anything above the app ceiling — a plan asking
for more does not error, it just gets 200,000. Since 2026-09-22 `resolveMaxTokens()`
then clamps to the model's own `maxCompletionTokens`, so a 200,000 challenge
budget sends 128,000 to a model that states 128,000, and the Run's
`maxTokensUsed` records the clamped number.

**The third row is the one people forget, and it is usually the binding one.**
"Give it 200k, it's cheap" is not always a thing that exists:
`qwen/qwen3.8-flash` advertises a 1,000,000-token context and
`maxCompletionTokens: 131,072`. Context length is not output length, and the app
ceiling of 128,000 already sits just under this model's real cap. Check before
promising a number:

```ts
const m = await prisma.openRouterModel.findUnique({ where: { id: "qwen/qwen3.8-flash" } });
console.log(m?.maxCompletionTokens, m?.contextLength, m?.supportedParameters);
```

Raising `MAX_OUTPUT_TOKENS_CEILING` past a model's own cap buys nothing and risks
a 400 from the provider. Raise it only when a model that can actually produce
more needs more.

**A model can sit close enough to that cap that there is no headroom left.** The
five `qwen/qwen3.8-flash` columns run on 2026-08-26, all at `medium` / 128,000,
spent this much of the budget before writing:

| Round | Reasoning | Total out | Answer | Budget used |
|---|---|---|---|---|
| `two-kilobyte-wonder` | 35,541 | 36,070 | 1,598 chars | 28% |
| `the-queue-that-stopped` | 29,888 | 30,848 | 3,967 chars | 24% |
| `drop-the-slinky` | 70,578 | 75,007 | 13,896 chars | 59% |
| `turn-two-cards` | 97,517 | 103,413 | 17,265 chars | 81% |
| `the-same-soldier` | 104,666 | 117,147 | 29,215 chars | **92%** |

Every one finished at `stop`, so all five are real answers. But the spread is
4× on the same model at the same rung, driven entirely by the task — and the
heaviest round came within 11,000 tokens of a ceiling that cannot be raised,
because 128,000 is already just under this model's own 131,072. There was no
second lever available if it had missed. When a model lands above ~80% on any
round, treat the rest of that lineup as at risk rather than proven, and check
`fin=` on every column rather than trusting the batch's `4/4 done`.

### 10.4 How the rung becomes a number

`supportedParameters` tells you which dialect a model speaks:

- **`reasoning_effort`** — the OpenAI-style rung; passed through.
- **`reasoning`** (only) — the model takes a reasoning-token *budget*, not a
  rung, so OpenRouter derives one from the rung. `qwen/qwen3.8-flash` is this
  kind. **Treat the derived number as a ceiling of unknown height, not a
  percentage you can plan against:** on 2026-08-26 `medium` with `max_tokens:
  128000` produced 97,517 reasoning tokens — 76% of the budget, not the 50% a
  clean rung-to-percentage reading would predict. The rung bounds the thinking;
  it does not tell you where.
- **neither** — the model has no opinion. `resolveReasoningEffort()` drops the
  field and the run row honestly records `null` (§8t). The batch runner prints a
  `!` line naming the model when this happens; the Arena says it in advance
  ("reaches 5 of 8").

Two consequences of the percentage rule, both load-bearing:

1. On such a model, raising `max_tokens` raises the *thinking* allowance too.
   The rung is what keeps the ratio; the budget alone does not.
2. `max` is roughly 95% of the output budget spent thinking — so `max` with a
   small budget is the empty-answer failure, armed deliberately. If you pin
   `max`, raise the budget with it. And since even `medium` measured 76% on the
   one model we have numbers for, leave far more headroom than the rung's name
   suggests.

`null` (provider default) is a legitimate and honest baseline — it is what a
viewer reproduces by just using the model, and it is what most recorded rounds
here ran at. It is also **unbounded**, which is what every row in 10.2 has in
common. For a newcomer that has not been characterized, `medium` is the safe
first try.

### 10.5 Reading the diagnosis off a finished run

`Turn.rawResponse` holds the whole completion payload, so this is answerable
after the fact for any run ever made:

```ts
const raw = JSON.parse(turn.rawResponse!);
raw.usage.completion_tokens;                                // what was spent
raw.usage.completion_tokens_details.reasoning_tokens;       // how much was thinking
raw.choices[0].message.content.length;                      // what came back
raw.choices[0].finish_reason;                               // "length" = hit the ceiling
```

`reasoning_tokens === completion_tokens` with an empty `content` is the whole
diagnosis: the model never started writing.

| Symptom | Cause | Fix |
|---|---|---|
| `length`, `content: ""`, reasoning ≈ completion | never reached the answer | set an effort rung (`medium`), *then* raise the budget |
| `length`, answer starts and stops mid-sentence | thinking was fine, answer didn't fit | raise `Challenge.defaultMaxTokens` |
| `stop`, short answer, low reasoning | genuinely the model | nothing to fix |
| `error`, some reasoning tokens, `costUsd` 0 | provider cut the connection | retry; see §8v |
| `content_filter`, ~0 tokens | refusal | not a budget problem |

### 10.6 Where the numbers live

- `Challenge.defaultMaxTokens` / `Challenge.defaultReasoningEffort` — the task's
  own statement. Neither bumps the challenge version: they don't change what was
  asked, only how much room there was to answer it.
- `Challenge.reviewMaxTokens` / `Challenge.reviewReasoningEffort` — the same two
  dials for the Round Review judge, deliberately independent (§8t). A truncated
  judge loses the round, and it is the same failure one layer up.
- Arena **Max tokens** and **Effort** — per session, seeded from the challenge,
  remembered in localStorage only while the challenge's own number still matches
  what was stamped when it was stored.
- A plan item's `maxTokens` / `effort` — per item, and the only durable written
  record of what a round was given (9.4).

Authoring guidance for picking a number in the first place:
`challenge-defs/AUTHORING_CHALLENGES.md`, and `BUDGET_GUIDE` in
`lib/tokenBudget.ts`.

---

## 11. Ideas not yet built

- Keyboard nav between result columns / models in the large view.
- Show the input frame's original vs. downscaled dimensions somewhere (recording
  transparency about `MAX_FRAME_EDGE`).
- Token streaming into the columns (SSE from `/api/runs`) — answers racing in
  word-by-word is far better live TV than spinners flipping to full answers.
  Big change; if built, put it behind a flag.
- Publish controls inline in the arena (mark a finished column public without
  leaving for `/publish`).
- **Carry the round's `maxTokens` and effort on `RestoredSession`** (§9.4).
  `challengeVersionId` is already carried so a late arrival answers the same
  prompt; the budget and the rung are the other two thirds of "the same
  conditions" and are not. Today a model added to a restored session silently
  gets the *challenge's* numbers, which is how `qwen/qwen3.8-flash` joined a
  128,000/`medium` round on 40,000 and no rung and returned nothing. The runs
  hold the effort already (`Run.reasoningEffort`); the budget would need either a
  `Run.maxTokens` column or to be inferred from a `length` finish.

## 8y. Recent changes (2026-09-23) — sampler challenges, and the title as headline

### 1. The challenge title is the page's `<h1>`

The header used to be a small zinc-500 back link carrying the challenge title,
above an `<h1>` that said "Arena". The title is now the `<h1>` (still a link to
the challenge page), and "Arena" is a small uppercase label above it with the
input-mode icon.

### 2. Sampler challenges draw all N takes per column

A `chainMode: "sampler"` challenge asks for `maxTurns` independent generations
of the same prompt. The Arena used to ignore that and record one take per model.

- `page.tsx` passes `samplerTakes` (= `maxTurns` for a sampler, else null).
- `runOne` → when take 1 lands, `fillTakes` calls
  `POST /api/runs/:id/resubmit { count: N-1, temperature, maxTokens }` with the
  Arena's own values. They are passed explicitly because the route falls back to
  0.7 and `Run` has no temperature column, so take 1 and takes 2..N would
  otherwise be drawn at different temperatures. Effort is not passed: the route
  reuses `Run.reasoningEffort`.
- `RunResult.takes { have, total, pending, error? }` drives a chip in the column
  footer ("take 1 of 3 · drawing 2 more…", then "3/3 takes" + "compare takes →").
  Restored sessions fill it from `_count.turns`.
- The cost estimate multiplies each model's ceiling by N.
- The column still shows take 1 only. Takes are read side by side on
  `…/[cSlug]/takes?run=<id>` (one model per page, ←/→ to change model, a
  "draw missing takes" button for runs short of N). That page is admin-only and
  stripped from the public deploy like the Arena.

## 8z. Recent changes (2026-10-06) — video generation

`video` challenges (prompt → clip) run end to end. Research and prices:
`docs/design/20261006_VIDEO_GENERATION_RESEARCH.md` at the repo root.

- **Settings are app-wide**, in `lib/videoGeneration.ts`: `VIDEO_DEFAULTS` = 3 s,
  720p, 16:9, audio off. `resolveVideoSettings(spec)` is strict on duration (a
  model that can't make 3 s is out, never given another length), falls back on
  resolution, sends `aspect_ratio` / `generate_audio` only to models that list
  them. Fourteen models qualify as of 2026-11-05; `VIDEO_LINEUP` (the `video`
  preset bucket) is eleven of them. Left out: HappyHorse 1.0 for 1.1, Gemini Omni
  1.1 for 1.2, and TBC Mischief 1, described as image to video.
- **Model limits and prices** come from `GET /api/v1/videos/models`
  (`lib/videoModels.ts`, 1 h cache + `data/video-models.json`). The main catalog
  says price "0" for every video model. `/api/admin/models?outputModality=video`
  drops models that can't make the clip and attaches `videoSpec` +
  `imageRunHistory` (here: the most one clip has cost).
- **The run** (`executeRun` → `runVideoForRun`): POST /api/v1/videos, write the
  job id to `Run.externalId` and the request to `externalMeta.videoJob`
  immediately, poll every 10 s, download the mp4, store it through
  `persistFirstTurn` as a `video` artifact on the turn. 20-minute cap. A run
  with no stored clip is failed with the reason (same rule as images).
  `markRunFailed` keeps `externalMeta.videoJob`.
- **Recovery:** `pnpm video-poll` finds runs with a `gen-vid-…` externalId and no
  turn (failed, or running for 25+ minutes), re-checks the job, stores the clip.
  A finished job was re-downloadable by id in testing; retention is undocumented.
- **Arena:** input mode `image` (an optional still becomes the first frame, not
  yet exercised), columns render `<video controls loop muted autoPlay>`, the
  large view plays it with sound, a running column says "rendering the clip…",
  the cost line says what every clip is made at and prices it from the SKUs ×
  duration, never below the model's billed history (Wan 2.7 billed 2.5× list).
- **Not done:** the Round Review judge is not sent the clips; video-to-video
  editors (FLUX Video Edit, Runway Aleph) and HeyGen Avatar IV have no path.

## 8aa. Recent changes (2026-11-21) — the public read-only arena

The public site opens rounds in the arena instead of only listing them. Before
this, the arena was admin-only because it started as a tool for running models
ad hoc; reading a finished round side by side is useful to visitors too.

### What `readOnly` turns off (`ArenaView`)
- The five admin fetches on mount: `/api/admin/models` (entrant and judge
  catalogs), `/api/admin/arena-preset`, `/api/admin/latest-clip`.
- The whole left rail: input, model picker, Run, Retry failed, effort and
  max-tokens controls, Round Review panel, Publish panel. Without the rail the
  columns get the page width, so a third column appears at `@7xl` (~420 px each).
- Per column: publish toggle, rerun, regrade (`GradePill` without
  `onRegrade` is view-only), the OpenRouter activity "verify" link, the takes
  link. "saved ✓" reads "run page".
- Large view: rating bar, rating sidebar, the 1–6 and R keys (`canScore` is
  false), publish toggle. The model badge links to `/models/<id>` instead of
  opening the info card, which reads the admin catalog.
- `ModelBrowserModal` is not rendered; the restored-session notice is hidden;
  History becomes "All rounds" (the challenge page's Rounds list).
- `emptyAnswerNote` and the "cut off" tooltip drop the operator's next step
  ("raise Max tokens and run this column again", "worth a retry").
- `SessionPager` hides "All N" (`allowShowAll`).

`CopyButton` and `PagePreview`'s Open/Save/Copy strip already hide themselves
outside admin mode. Reasoning panels stay hidden publicly because the snapshot
slims `rawResponse` and keeps no reasoning text, so `reasoningChars` is 0.

### Load (`page.tsx`)
The page reads the query string, so it cannot be ISR. Public requests read
through `unstable_cache` in three layers: the challenge, the round index
(models, dates, statuses; no payloads), and the columns keyed by the sorted
list of models shown. Any query string therefore maps onto one of a bounded
set of real pages. A public request loads at most 12 columns (`?show=all` pages
instead, a `?models=` pick is cut to 12), which bounds the response (~210 KB for
a coding page) and every cache entry (Vercel does not cache over 2 MB). The keys
include `VERCEL_DEPLOYMENT_ID`, so each deploy starts fresh like the ISR pages.
Admin mode bypasses the cache and reads dev.db on every request, as before. The
loaders return plain JSON (ISO strings, not Dates) because `unstable_cache`
serializes its result.

Measured on a local rehearsal (`db:publish-snapshot --target-file`, production
build, admin off): 60–80 ms warm per arena request, no `/api/*` requests from
the page, missing rounds a real 404 once `loading.tsx` is out.

### Entry points
### History, loaded as needed
`history/page.tsx` used to read up to 500 runs with every first-turn response
(whole HTML pages on coding rounds) to show one 360-character snippet per round,
and dropped rounds past the 500th run. It now reads a payload-free index of every
arena run on the challenge (model, status, visibility, date), pages the rounds
10 at a time (`?page=N`, clamped), and loads the input thumbnail and a snippet
for the rounds on the page only; the snippet is `substr`-cut in SQL from at most
three completed runs per round. Publicly it is "Every round" (no publish counts,
dates by UTC day, noindex), cached like the arena; the public arena's header
links to it as "All rounds".

Recent Arena Lineups on the home, benchmark and model pages (public now; dates
only, newest 12, see `lib/recentArenaLineups.ts` `datesOnly`), a "side by side"
link on each row of the challenge page's Rounds list, and "View side by side" on
the round page. `arenaSessionPath()` in `lib/urls.ts` builds the URL. The page
is `noindex` with the round page as its canonical.
