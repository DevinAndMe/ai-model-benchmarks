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

A **record-the-video / livestream tool.** You grab a single frame (from a local
video or an uploaded still), fan it out to many models **at once**, and watch the
answers stream into side-by-side columns under one shared prompt and one shared
image. Nothing to copy-paste on camera.

Live URL (dev):
`/benchmarks/<benchmarkSlug>/challenges/<challengeSlug>/arena`
e.g. `…/benchmarks/vision-perception/challenges/car-identification/arena`

**Admin-only.** It spends OpenRouter credits and writes `Run` rows, so it is
gated and **404s on the public/prod deploy** (see §6). The public site is
view-only; running benchmarks is a dev-mode/admin activity.

---

## 2. Files

| File | Role |
|------|------|
| `page.tsx` | Server component. Admin-gates (`isAdminMode()` → `notFound()`), loads the challenge from Prisma, passes plain props to `ArenaView`. Also handles **session restore**: `?session=<arenaSessionId>` reloads that fan-out's runs (deduped per model, retries win), maps them to `RunResult`s, finds the input-frame artifact's S3 URL, and passes it all as `initialSession`. `export const dynamic = "force-dynamic"`. |
| `ArenaView.tsx` | **The whole client UI.** All state, frame capture, fan-out, and every sub-component (result columns, modals, lightbox) live here in one `"use client"` file. Exports the `RunResult` / `RestoredSession` types `page.tsx` builds props with. |
| `history/page.tsx` | **Arena history.** Server component listing past fan-outs for this challenge (grouped by `Run.arenaSessionId`, newest first: frame thumbnail, date, model badges, finished/failed + public counts, snippet). Each card links back to `arena?session=<id>`. Admin-gated like the arena. |
| `ModelBrowserModal.tsx` | The large "Browse" model picker (list + detail pane) opened from the Models section. Self-contained; talks to `/api/admin/models`. |
| `ARENA_FEATURE_DOCUMENTATION.md` | This file. |

Shared components/libs the Arena leans on (elsewhere in the tree):

- `@/components/ModelBadge` — colored pill for a model id (`shortName` + hash color).
- `@/components/Markdown` — renders model answers / the locked prompt.
- `@/components/Zoomable` — wraps a panel to make it click-to-enlarge (CSS `zoom`, not transform) for screen recording. Wraps the "exact input" panel.
- `@/lib/uploadMultipart` — browser→S3 multipart upload client (`uploadFileViaMultipart`).

APIs it calls:

- `POST /api/runs` — run one challenge against one model (see §5).
- `GET  /api/admin/models?inputModality=image&outputModality=text&limit=1000` — populate the model pickers.
- `POST /api/uploads/{start,part,complete}` — via `uploadFileViaMultipart`, to push the grabbed frame to S3.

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
       (stashed in lastImageUrlRef so "Retry failed" reuses it, no re-upload)
  └─ Promise.allSettled( runOne(model, imageUrl) for each selected model )
       └─ POST /api/runs { challengeId, model, maxTokens, temperature, inputImageUrls:[imageUrl] }
            └─ patchResult(model, …) as each returns → columns update live
```

Key point: the **video never leaves the browser** — only the single grabbed,
downscaled frame is uploaded. `MAX_FRAME_EDGE = 1536` trims upload size / latency
/ per-image token cost; vision models tile+cap anyway so there's no real accuracy
loss for "what cars are these".

---

## 4. `ArenaView` internals

### Props (from `page.tsx`)
`benchmarkSlug, challengeId, challengeSlug, challengeTitle, challengeType,
openingPrompt, versionLabel`. `isVision = challengeType === "vision"` gates the
"you must grab a frame first" guard.

### State (top of the component)
| State | Purpose |
|-------|---------|
| `videoUrl` / `frameUrl` | object URLs for the loaded video and the preview of the grabbed frame. Revoked on replace. |
| `frameBlobRef` | the actual JPEG Blob that gets uploaded. |
| `lastImageUrlRef` | S3 URL of the last fanned-out frame, so "Retry failed" reuses it. |
| `models` / `selected` / `modelQuery` | model catalog, the chosen lineup (`Set<string>`), and the inline filter box. Seeded with `PRESET_LINEUP`. |
| `maxTokens` / `temperature` | run params (default 8000 / 0.3). |
| `results` | `Map<modelId, RunResult>` — the live per-column state (`running`/`done`/`error`). |
| `running` / `uploadingFrame` / `error` | run lifecycle + the top error banner. |
| `fps` | used by `stepFrames` (HTML5 video has no native frame step; nudges `currentTime` by `N/fps`). |
| `browserOpen` | ModelBrowserModal visibility. |
| `largeResult` | model id whose answer is open in `LargeResultModal` (TV-readable view). |
| `lightboxUrl` | image URL open in `ImageLightbox` (full-screen single image). |
| `prevBatch` | `{ count, runIds }` of the results that were cleared when a new frame was grabbed — feeds the "previous batch" notice + compare link. Reset on the next `runAll`. |
| `batchRef` | (ref) monotonic fan-out token. `runOne` drops its patch if the token moved on (new frame / new fan-out), so late responses can't repaint cleared columns. |
| `sessionIdRef` | (ref) the current `Run.arenaSessionId`. Regenerated (`newSessionId()`) on every `runAll`; `retryFailed` keeps it so retries join the batch they repair; initialized from `initialSession.id` on restore. |
| `restoredNotice` | shows the "Restored session from …" banner; cleared by `runAll` / a new frame. |
| `setupKey` effects | persist `{selected, maxTokens, temperature, fps}` to `localStorage` (`arena-setup:<challengeSlug>`) and restore them on mount (lineup restore is skipped when a session is being restored — the session dictates the lineup). |

### Session restore (`initialSession` prop)
When set: `results`/`frameUrl`/`selected`/`sessionIdRef` initialize from it, and
`lastImageUrlRef` gets the frame's S3 URL — so **Run re-fans-out on the exact
same frame without re-uploading** (`runAll` falls back to `lastImageUrlRef`
when there's no locally grabbed blob). Restored error columns can "Retry
failed" the same way. Reasoning/cached token counts aren't persisted per turn,
so restored usage pills show plain in/out/total.

### Cost estimate
Under the Run button: worst-case ceiling per fan-out = for each selected model,
`promptPrice × (prompt chars/4 + ~1100 image tokens if vision) + completionPrice × effMaxTokens`.
Prices parsed from the model catalog (`pricing.prompt/completion`, $-per-token
strings); models missing from the catalog are counted as "without pricing
data". `effMaxTokens`/`effTemperature` are the send-time-clamped params (guards
against cleared number inputs, where `Number("") === 0`).

### Layout
Two-column grid `lg:grid-cols-[420px_1fr]`:
- **Left (controls):** `1 · Frame source` (video/image, frame-step, grab/random) → `2 · Models` (chips + inline filter + Browse/Preset/Clear) → `3 · Run` (max tokens, temperature, Run, Retry failed, "open in compare").
- **Right (output):** the `<Zoomable>` "exact input every model receives" panel (Frame | locked Prompt), then the result columns grid (`repeat(min(N,3), 1fr)`).

### Component tree (all defined in `ArenaView.tsx`)
- `ArenaView` (default export)
  - `FrameStepButton` — the ⏮/◀/▶/⏭ frame nudge buttons.
  - `TokenPill` — in/out/reasoning/cached/total token chips.
  - `ResultColumn` — one model's live column. Header (badge + status icon + expand) and body (running/error/`Markdown` answer). Whole answer is a `cursor-zoom-in` button → `onExpand`.
  - `LargeResultModal` — big, TV-readable single answer over everything. **Frame in the left rail is click-to-enlarge in place** (see §7).
  - `ImageLightbox` — full-screen single image (≤90vw/90vh, aspect preserved). Used by the "exact input" Frame thumbnail.
- `ModelBrowserModal` (imported) + inside it `ModelDetail`, `Fact`, `ChipRow`, `priceSummary`.

### Fan-out functions
- `runOne(model, imageUrl, batch)` — POSTs `/api/runs`, then patches the column with either a `done` payload (text, durationMs, costUsd, provider, resolved, openrouterId, finishReason, usage, runId) or an `error` (via `friendlyError(upstreamStatus, raw)`). The patch is dropped if `batch !== batchRef.current` (the run is still persisted server-side; only the stale paint is suppressed).
- `runAll()` — validates (≥1 model; frame required if vision), bumps `batchRef`, uploads the frame once, `Promise.allSettled` over `runOne`. If the frame upload fails the placeholder columns are cleared (no eternal spinners).
- `clearResultsForNewFrame()` — called from the `drawScaledToFrame` blob callback (the single choke point both "grab frame" and "use an image" go through). If results are on screen: bump `batchRef`, stash `{count, runIds}` into `prevBatch`, empty `results`, close `LargeResultModal`. Rationale: results always answer the *previous* frame at that point, which reads as wrong data on stream — and clearing loses nothing because each column is saved as a `Run` the moment it finishes.
- `retryFailed()` — re-runs only the `error` columns, reusing `lastImageUrlRef` (no re-upload). Handy when a free endpoint 429s mid-recording.
- `friendlyError(status, details)` — maps upstream HTTP status → stream-friendly copy (429 overloaded, 404 no endpoints, 402 out of credits, 401/403 auth, 408/504 timeout, ≥500 transient).

### `PRESET_LINEUP`
Default 5-model lineup (3 Western frontier + 2 Chinese challengers). Ids are just
selected; an id not in the synced catalog is still selectable/runnable. See
`20260619_CAR_ID_VISION_MODELS.md` (referenced in code).

---

## 5. `POST /api/runs` contract (what the columns depend on)

**Request:** `{ challengeId, model, maxTokens, temperature, inputImageUrls?: string[], arenaSessionId?: string }`
(each image source is a data URL or an https URL OpenRouter can fetch;
`arenaSessionId` — ≤64 chars — is stamped on the created `Run` to group one
fan-out for history/restore).

**Success (201):** the updated `Run` (with challenge/turns/artifacts/tags) **plus**
`latestUsage: { inputTokens, outputTokens, reasoningTokens, cachedInputTokens, totalTokens }`.
The Arena reads: `turns[0].response`, `durationMs`, `totalCostUsd`, `providerName`,
`resolvedModel`, `openrouterId`, `finishReason`, `latestUsage`, `id`.

**Failure (500):** `{ error, details, upstreamStatus, code }` — `upstreamStatus`
feeds `friendlyError`.

Server-side notes (see `route.ts`): rejects `mode === "manual"` challenges (400);
runs the challenge version matching current `major.minor` unless
`challengeVersionId` given; **persists input images as `Artifact` rows with
`metadata.role = "input"` up front** (frame is kept with the run even if the
completion fails); output images (for image-gen challenges) are stored to S3 and
linked as artifacts. `POST` is guarded by `adminGate()`.

---

## 6. Admin gating / prod behavior

- `page.tsx` calls `isAdminMode()` (`@/lib/adminMode`); non-admin → `notFound()` (404).
- `POST /api/runs` is guarded by `adminGate()` / `adminGuard`.
- Net effect: on the public deploy the Arena route and the run endpoint don't
  exist. The public site only *views* previously recorded results. Keep any new
  "run/spend/write" surface behind the same gates.

---

## 7. UI conventions & patterns worth knowing

- **Dark, zinc-based Tailwind palette.** Borders `border-zinc-800`, panels
  `bg-zinc-900/50`, blue accents for primary actions, emerald for cost/success,
  amber for warnings/truncation, red for errors. Match this when adding UI.
- **`zoom`, not `scale`, when a scaled element sits next to other content.**
  CSS `transform: scale()` does **not** reserve layout width, so a scaled element
  visually overflows onto its neighbor. `Zoomable` and the `LargeResultModal`
  header badge both use `style={{ zoom: … }}` (or Tailwind `zoom` where enlarging
  in place) precisely so layout reflows and nothing overlaps. (This was the fix
  for the model-pill-overlapping-the-timing-text bug in the modal header.)
- **Two distinct "enlarge" affordances — don't confuse them:**
  1. **`Zoomable`** (shared component): a corner Maximize button pops the *same
     panel* up over everything, scaled to fill the screen via CSS `zoom`. Used on
     the "exact input" panel. Esc / backdrop / ✕ closes.
  2. **`ImageLightbox`** (local to `ArenaView`): full-screen view of a *single
     image*, `max-h-[90vh] max-w-[90vw] object-contain` so aspect ratio is kept.
     Opened by clicking the "exact input" **Frame thumbnail** (`cursor-zoom-in`).
     Esc / backdrop / ✕ closes; locks `body` scroll while open; `z-[60]`.
- **In-modal frame enlarge (no modal-in-modal).** Inside `LargeResultModal` the
  left-rail input frame is click-to-enlarge: it toggles `frameZoomed` (local
  state) which renders an `absolute inset-0` takeover *inside the same modal*
  (Back button + `object-contain` image). It is deliberately **not** a nested
  modal — the answer stays mounted underneath so its scroll position is preserved
  when you press Back. `Esc` backs out of the enlarged frame first, then (second
  press) closes the modal. The modal's inner box is `relative overflow-hidden` so
  the overlay is clipped to its rounded corners.
- **Modal dismissal idiom:** backdrop `onClick={onClose}`; inner box
  `onClick={(e) => e.stopPropagation()}`; a `keydown` Esc listener in
  `useEffect`. Reuse this for new modals.
- **`ResultColumn` grid** caps at 3 columns (`repeat(min(N,3),1fr)`); more than 3
  models wrap to new rows.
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
    runs default to **private** until published. See `DEPLOY_DETAILS.md`.

---

## 9. Ideas / natural next steps (not implemented)

- Pan/zoom (not just fit) inside `ImageLightbox` for pixel-peeping fine details.
- Per-column "regenerate this one" (single-model re-run) alongside "Retry failed".
- Keyboard nav between result columns / models in the large view.
- Show the input frame's original vs. downscaled dimensions somewhere (recording
  transparency about `MAX_FRAME_EDGE`).
- Token streaming into the columns (SSE from `/api/runs`) — answers racing in
  word-by-word is far better live TV than spinners flipping to full answers.
  Big change; if built, put it behind a flag.
- Publish controls inline in the arena (mark a finished column public without
  leaving for `/publish`).
