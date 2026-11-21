"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Film,
  Camera,
  Clapperboard,
  Dice5,
  Download,
  ImageUp,
  Lightbulb,
  MonitorPlay,
  Music,
  Play,
  Volume2,
  Loader2,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Maximize2,
  Minimize2,
  SkipBack,
  SkipForward,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  History,
  X,
  Zap,
  Star,
  Save,
  ChevronDown,
  Info,
  ZoomIn,
  ZoomOut,
  Globe,
  Lock,
  VolumeX,
  NotebookPen,
  Braces,
  Brain,
  Scissors,
  Plus,
} from "lucide-react";
import { ModelBadge } from "@/components/ModelBadge";
import { Markdown } from "@/components/Markdown";
import { CopyButton } from "@/components/CopyButton";
import { PagePreview } from "@/components/PagePreview";
import { modelPath } from "@/lib/urls";
import { DEFAULT_MAX_TOKENS, MAX_TOKENS_CEILING, MIN_MAX_TOKENS } from "@/lib/tokenBudget";
import {
  NONE_WARNING,
  REASONING_EFFORTS,
  REASONING_EFFORT_DEFAULT_HINT,
  formatReasoningEffort,
  isExpensiveEffort,
  isReasoningEffort,
  supportsReasoning,
  type ReasoningEffort,
} from "@/lib/reasoningEffort";
import { formatJsonText, looksLikeJson } from "@/lib/jsonSalvage";
import { RoundReviewPanel, type JudgeOption } from "./RoundReviewPanel";
import { Zoomable } from "@/components/Zoomable";
import { uploadFileViaMultipart } from "@/lib/uploadMultipart";
import { GradePill } from "@/components/GradePill";
import { formatPricePerMillion, audioClaim, type AudioVerdict } from "@/lib/models";
import {
  SUBJECTIVE_LABELS,
  numericToSubjective,
  scoreBgColor,
  scoreColor,
  subjectiveToNumeric,
  type SubjectiveLabel,
  handGradeNotes,
  isAutoGraded,
} from "@/lib/scoring";
import { ModelBrowserModal } from "./ModelBrowserModal";
import { SessionPager, columnDomId } from "./SessionPager";
import {
  arenaCatalogQuery,
  arenaInputMode,
  inputIsOptional,
  applyPickerFilter,
  judgeCatalogQuery,
  friendlyError,
  formatModelAge,
  isScriptModelId,
  mediaFromTurnArtifacts,
  modelAgeDays,
  newSessionId,
  parsePrice,
  defaultPresetFor,
  presetBucketFor,
  splitVerdictSections,
  formatBytes,
  formatClipDuration,
  formatRecencyShort,
  IMAGE_TOKENS_ESTIMATE,
  MAX_FRAME_EDGE,
  VIDEO_TOKENS_PER_SECOND,
  AUDIO_TOKENS_PER_SECOND,
  ASSUMED_CLIP_SECONDS,
  CLIP_WARN_SECONDS,
  CLIP_WARN_BYTES,
  imageRunWorstCaseUsd,
} from "./arenaShared";
import { resolveVideoSettings, videoCostUsd, VIDEO_DEFAULTS, type VideoModelSpec } from "@/lib/videoGeneration";
import { normalizeChallengeType } from "@/lib/types";
import type {
  ClipKind,
  ImageRunHistory,
  PickedModel,
  RunResult,
  RestoredSession,
  Visibility,
} from "./arenaShared";

// Order model ids so the focus model (if set) leads — it owns the first chip
// and the first result column. Stable no-op when focus is unset or not present.
function orderWithFocus(ids: string[], focus: string | null): string[] {
  if (!focus) return ids;
  const i = ids.indexOf(focus);
  if (i <= 0) return ids;
  return [ids[i], ...ids.slice(0, i), ...ids.slice(i + 1)];
}

// What one fan-out attaches to the locked prompt. At most one of these is set:
// the challenge type decides whether the arena collects a still or a clip, and
// each POST /api/runs maps it onto the matching inputUrls field.
type RunAttachment = {
  imageUrl?: string;
  clipUrl?: string;
  clipKind?: ClipKind;
};

// These types (and the helpers imported above) used to be declared here AND in
// arenaShared.ts. The copies drifted — the shared RunResult grew `images`/`audio`
// for media challenges, this one didn't, so generated images had nowhere to land
// and never rendered. Single source is arenaShared now; re-exported because
// page.tsx imports them from this module.
export type { RunResult, RestoredSession } from "./arenaShared";

export function ArenaView({
  benchmarkSlug,
  challengeId,
  challengeSlug,
  challengeTitle,
  challengeType,
  scoringMethod,
  challengeVisibility,
  challengeKeepPrivate = false,
  openingPrompt,
  versionLabel,
  autoReview,
  judgeModel,
  defaultMaxTokens,
  defaultReasoningEffort,
  reviewReasoningEffort,
  samplerTakes = null,
  initialSession = null,
  readOnly = false,
}: {
  benchmarkSlug: string;
  challengeId: string;
  challengeSlug: string;
  challengeTitle: string;
  challengeType: string;
  /** How this challenge is scored — drives the arena's rating bar. */
  scoringMethod: "numeric" | "subjective";
  /** Challenge.visibility at load — the arena can flip it (see publish controls). */
  challengeVisibility: Visibility;
  /** Challenge.keepPrivate: never published. The publish panel shows it locked. */
  challengeKeepPrivate?: boolean;
  openingPrompt: string;
  versionLabel: string;
  /** Challenge.autoReview at load — the round-review panel can flip it. */
  autoReview: boolean;
  /** Resolved judge for this challenge — who judges if you fire now. */
  judgeModel: string;
  /**
   * Challenge.defaultMaxTokens — how much room this challenge's task needs, or
   * null to use the app default. Seeds the Max tokens field, and wins over a
   * stored setup whenever the challenge's number has since changed (see the
   * setup-restore effect). A challenge that asks for fifty rows of JSON must not
   * be run at 8,000 tokens because that is what the box happened to remember.
   */
  defaultMaxTokens: number | null;
  /**
   * Challenge.defaultReasoningEffort — how hard this challenge asks the models to
   * think, or null for "send nothing and take each provider's own default", which
   * is what every run in this app did before the field existed. Seeds the Effort
   * control on the same terms as defaultMaxTokens above, and for the same reason:
   * the challenge is the durable statement, the control is for this session.
   */
  defaultReasoningEffort: string | null;
  /**
   * Challenge.reviewReasoningEffort — the judge's rung, passed straight through
   * to the Round Review panel. Kept separate from the entrants' effort above
   * because the judge is the instrument, not one of the things being measured.
   */
  reviewReasoningEffort: string | null;
  /**
   * Challenge.maxTurns when the challenge is a sampler ("same prompt, N fresh
   * generations"), else null. A sampler round is still one column per model;
   * each column's run collects all N takes, fired as soon as take 1 lands, and
   * the Takes page lays them side by side.
   */
  samplerTakes?: number | null;
  initialSession?: RestoredSession | null;
  /**
   * The public site's arena: a restored round to read, nothing more. No control
   * rail, no run/rerun/retry, no rating or regrade, no publish toggles, no Round
   * Review, and none of the admin fetches on mount (catalog, judge catalog,
   * saved preset, latest clip). Those endpoints are stripped from the deploy, so
   * a control left on here would be a dead button, not a hole; but each one is
   * still switched off by this flag rather than left to fail.
   */
  readOnly?: boolean;
}) {
  // The judge catalog is loaded separately from the entrant catalog and must
  // stay that way — see judgeCatalogQuery. On an image challenge the entrants
  // are models that *draw* and the judge is a model that *reads drawings*, so
  // one list cannot serve both.
  const [judgeCatalog, setJudgeCatalog] = useState<JudgeOption[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // The Frame-source panel is wrapped in <Zoomable>, which renders a *duplicate*
  // of the panel (a second <video>) while enlarged — so up to two scrub videos can
  // be live at once. This callback ref keeps videoRef pointed at whichever copy is
  // on screen: the enlarged one while it's open (so grab/step act on what the user
  // sees), falling back to the surviving copy when one unmounts so closing the
  // overlay doesn't null the ref. Freshly-mounted copies are seeded to the other's
  // scrub position so enlarging (or restoring) never jumps back to the start.
  const attachVideo = useCallback((el: HTMLVideoElement | null) => {
    const prev = videoRef.current;
    const target = el ?? document.querySelector<HTMLVideoElement>("video[data-arena-video]");
    if (target && prev && target !== prev && prev.currentTime > 0) {
      const t = prev.currentTime;
      const seek = () => {
        try {
          target.currentTime = t;
        } catch {}
      };
      if (target.readyState >= 1) seek();
      else target.addEventListener("loadedmetadata", seek, { once: true });
    }
    videoRef.current = target;
  }, []);

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  // Object URL for the grabbed-frame preview — or, on session restore, the S3
  // URL of the original frame (revokeObjectURL on a non-blob URL is a no-op).
  const [frameUrl, setFrameUrl] = useState<string | null>(initialSession?.frameUrl ?? null);
  const frameBlobRef = useRef<Blob | null>(null);

  // ─── Clip input ("vision-clip") ──────────────────────────────────────────
  //
  // The other vision modes reduce their input to one still before anything
  // leaves the browser. Clip mode is the opposite: the whole file is what the
  // model gets, so it must be uploaded as-is. Video then rides to the provider
  // as a URL; audio is fetched back and base64-inlined server-side, because
  // OpenRouter has no URL form for audio (see lib/mediaInput.ts).
  const [clipFile, setClipFile] = useState<File | null>(null);
  const [clipKind, setClipKind] = useState<ClipKind | null>(initialSession?.clip?.kind ?? null);
  // Object URL for local playback — or the S3 URL on a restored session.
  const [clipUrl, setClipUrl] = useState<string | null>(initialSession?.clip?.url ?? null);
  // Display name / size of the loaded clip. Separate from `clipFile` because a
  // clip grabbed straight off disk by the server (see "Grab latest recording")
  // has no File object here — it is already on S3 — but should still say what
  // it is.
  const [clipLabel, setClipLabel] = useState<string | null>(null);
  const [clipBytes, setClipBytes] = useState<number | null>(null);
  // Read off the media element's metadata once it loads. Drives the cost
  // estimate (clip input is billed by duration) and the too-long warning.
  const [clipSeconds, setClipSeconds] = useState<number | null>(null);
  const [uploadingClip, setUploadingClip] = useState(false);
  const [clipProgress, setClipProgress] = useState(0);
  // "Grab latest recording": what the server sees as the newest file in the
  // watched folder, and whether a grab is in flight. The peek exists so the
  // button can name the take before you commit to it — on camera, "grabbing
  // *which* file?" is a fair question from the audience.
  const [latestPeek, setLatestPeek] = useState<{
    fileName: string;
    sizeBytes: number;
    modifiedAt: string;
    kind: string;
  } | null>(null);
  const [peekDir, setPeekDir] = useState<string | null>(null);
  const [grabbing, setGrabbing] = useState(false);

  // What the most recent fan-out actually attached, so "Retry failed" and a
  // re-run of a restored session re-send the exact same input without
  // re-uploading. One ref rather than one per modality: it's a single fact
  // ("what went out last time"), and splitting it is how the two halves drift
  // out of sync on a challenge that switches input kind.
  const lastAttachRef = useRef<RunAttachment>(
    initialSession?.clip
      ? { clipUrl: initialSession.clip.url, clipKind: initialSession.clip.kind }
      : { imageUrl: initialSession?.frameUrl ?? undefined }
  );
  // Groups the runs of one fan-out (a Run.arenaSessionId). Regenerated on every
  // "Run on all"; retries keep the id of the batch they repair.
  const sessionIdRef = useRef<string | null>(initialSession?.id ?? null);
  // The ChallengeVersion this round is answering, once one is known.
  //
  // A fresh "Run on all" leaves this null and takes whatever version is live;
  // the first column back records which that was. Everything that *joins* an
  // existing round afterwards — "Retry failed", "Run the N added models" — pins
  // that version explicitly, so a prompt edited between the fan-out and the
  // addition cannot leave one column answering a different question from the
  // rest. The restore path seeds it from the runs, which is the case that
  // actually bites: a session pulled up weeks later.
  const roundVersionRef = useRef<string | null>(initialSession?.challengeVersionId ?? null);

  const [models, setModels] = useState<PickedModel[]>([]);
  const [modelQuery, setModelQuery] = useState("");
  // A restored session dictates the lineup; otherwise start from the preset for
  // this challenge's bucket — never the text lineup on an image/tts challenge,
  // where those models can't produce the output at all (defaultPresetFor gives
  // an empty set there). May still be overridden from localStorage in the
  // setup-restore effect below.
  const presetBucket = presetBucketFor(challengeType);
  const [selected, setSelected] = useState<Set<string>>(() =>
    initialSession && initialSession.results.length > 0
      ? new Set(initialSession.results.map(([id]) => id))
      : new Set(defaultPresetFor(challengeType))
  );
  // What the "Preset lineup" button restores. Starts from the built-in fallback
  // for this bucket; overridden by the user-saved preset (data/arena-preset.json
  // via /api/admin/arena-preset) once loaded. "Save" persists the current
  // selection to this bucket only.
  const [preset, setPreset] = useState<string[]>(() => defaultPresetFor(challengeType));
  const [presetSaved, setPresetSaved] = useState(false);
  // "Focus mode": one selected model singled out as the video's protagonist —
  // always the first chip/column, highlighted with a star. Null = plain arena.
  const [focusModel, setFocusModel] = useState<string | null>(null);
  // Focus is only meaningful while its model is in the lineup. Deselecting it
  // anywhere (chip ×, checkbox, browser modal, Clear, Preset) drops back to
  // plain arena mode.
  useEffect(() => {
    if (focusModel && !selected.has(focusModel)) setFocusModel(null);
  }, [selected, focusModel]);

  // The answer budget for this fan-out. Starts from the challenge's own number
  // (DEFAULT_MAX_TOKENS when it has none) and is editable per session.
  const challengeBudget = defaultMaxTokens ?? DEFAULT_MAX_TOKENS;
  const [maxTokens, setMaxTokens] = useState(challengeBudget);
  const [temperature, setTemperature] = useState(0.3);
  // How hard this round asks the models to think. Null — the default — sends no
  // `reasoning` field at all, leaving each provider's own default in force; that
  // is what every round recorded before this control existed did, and it stays
  // the baseline because it is the setting a viewer reproduces by just using the
  // model. Pinning a rung makes the round *declarable*, not fair: see
  // lib/reasoningEffort.ts on why "high" is not a shared unit.
  const challengeEffort: ReasoningEffort | null = isReasoningEffort(defaultReasoningEffort)
    ? defaultReasoningEffort
    : null;
  const [effort, setEffort] = useState<ReasoningEffort | null>(challengeEffort);

  const [results, setResults] = useState<Map<string, RunResult>>(
    () => new Map(initialSession?.results ?? [])
  );
  const [restoredNotice, setRestoredNotice] = useState(Boolean(initialSession));
  // Publish curation, editable without leaving for /publish. Both of these only
  // mark rows — the public site sees nothing until `pnpm db:publish-snapshot`.
  const [challengeVis, setChallengeVis] = useState<Visibility>(challengeVisibility);
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [uploadingFrame, setUploadingFrame] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fps, setFps] = useState(30);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [largeResult, setLargeResult] = useState<string | null>(null);
  // Rating in "big" mode: the full-height rating sidebar in the large view (§8o).
  // Lives here rather than in LargeResultModal because that modal is keyed by
  // model and remounts on every column you open — the mode has to survive that,
  // and a whole recording session, so it rides along in the setup blob below.
  const [bigRating, setBigRating] = useState(false);
  // Ad-hoc full-screen look at a single image (the grabbed frame), for holding it
  // up to the audience mid-recording. Any URL here opens the lightbox.
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  // When a new frame replaces one that already has results on screen, the stale
  // columns are cleared (each finished column is already persisted as a Run) and
  // this remembers the batch so a "view in compare" link can be offered.
  const [prevBatch, setPrevBatch] = useState<{ count: number; runIds: string[] } | null>(null);
  // Monotonic token for the current fan-out. Bumped whenever the on-screen
  // results are invalidated (new fan-out, new frame) so a late response from a
  // superseded batch can't repopulate cleared columns.
  const batchRef = useRef(0);

  // Which input UI this challenge gets ("video" | "image" | "clip" | "none").
  // See arenaInputMode in arenaShared.ts — it owns the challenge-type mapping,
  // retired stored values included.
  const inputMode = arenaInputMode(challengeType);
  // "needsImage" is specifically the still-image paths (canvas, frame grab,
  // lightbox); "needsInput" is the broader "this challenge attaches something".
  const needsImage = inputMode === "video" || inputMode === "image";
  const needsClip = inputMode === "clip";
  const needsInput = needsImage || needsClip;
  // Gets the upload UI (needsInput) but may be run without it — an image
  // challenge's reference picture is optional. See inputIsOptional.
  const inputRequired = needsInput && !inputIsOptional(challengeType);
  const inputNoun = inputMode === "video" ? "frame" : inputMode === "clip" ? "clip" : "image";

  // Load the models that fit this challenge (pricing feeds the cost estimate):
  // image-input models for the vision types, video- or audio-input models for a
  // clip challenge (whichever the loaded clip actually is — hence clipKind in
  // the query), text/media generators otherwise. The description/context/cutoff
  // fields are carried too — they're what the model info panel in the large
  // result view reads.
  const catalogQuery = arenaCatalogQuery(challengeType, clipKind);
  useEffect(() => {
    if (readOnly) return;
    fetch(`/api/admin/models?${catalogQuery}&limit=1000`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(
        (
          data: Array<{
            id: string;
            name: string;
            group: string | null;
            description?: string;
            contextLength?: number | null;
            knowledgeCutoff?: string | null;
            pricing?: Record<string, unknown>;
            openrouterCreatedAt: string;
            inputModalities?: string[];
            outputModalities?: string[];
            imageRunHistory?: ImageRunHistory | null;
            videoSpec?: VideoModelSpec | null;
            supportedParameters?: string[];
            curatorSummary?: string | null;
            curatorNote?: string | null;
            audioInVideo?: AudioVerdict;
            audioStandalone?: AudioVerdict;
            audioProbedAt?: string | null;
          }>
        ) =>
          setModels(
            data.map((m) => ({
              id: m.id,
              name: m.name,
              group: m.group,
              promptPrice: parsePrice(m.pricing?.prompt),
              completionPrice: parsePrice(m.pricing?.completion),
              imageOnly:
                (m.outputModalities ?? []).includes("image") &&
                !(m.outputModalities ?? []).includes("text"),
              imageRunHistory: m.imageRunHistory ?? null,
              videoSpec: m.videoSpec ?? null,
              openrouterCreatedAt: m.openrouterCreatedAt,
              description: m.description ?? "",
              contextLength: m.contextLength ?? null,
              knowledgeCutoff: m.knowledgeCutoff ?? null,
              pricing: m.pricing ?? {},
              inputModalities: m.inputModalities ?? [],
              supportedParameters: m.supportedParameters ?? [],
              curatorSummary: m.curatorSummary ?? null,
              curatorNote: m.curatorNote ?? null,
              audioInVideo: m.audioInVideo ?? null,
              audioStandalone: m.audioStandalone ?? null,
              audioProbedAt: m.audioProbedAt ?? null,
            }))
          )
      )
      .catch(() => {
        /* picker still works by typing ids; preset is preselected */
      });
  }, [catalogQuery, readOnly]);

  // Models that can both take this challenge's input and write back a review.
  // An empty list (fetch failed, or nothing qualifies) makes the panel fall
  // back to showing the configured judge alone rather than claiming it's wrong.
  const judgeQuery = judgeCatalogQuery(challengeType, clipKind);
  useEffect(() => {
    if (readOnly) return;
    fetch(`/api/admin/models?${judgeQuery}&limit=1000`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: Array<{ id: string; name: string }>) =>
        setJudgeCatalog(data.map((m) => ({ id: m.id, name: m.name })))
      )
      .catch(() => setJudgeCatalog([]));
  }, [judgeQuery, readOnly]);

  // Load the user-saved preset for this bucket (if any). On failure the built-in
  // fallback stays in place — the button still works, it just restores defaults.
  useEffect(() => {
    if (readOnly) return;
    fetch(`/api/admin/arena-preset?bucket=${presetBucket}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { lineup?: string[] | null } | null) => {
        if (data && Array.isArray(data.lineup) && data.lineup.length > 0) {
          setPreset(data.lineup);
        }
      })
      .catch(() => {
        /* no saved preset — keep the fallback */
      });
  }, [presetBucket, readOnly]);

  // "Save": the current selection becomes the preset lineup *for this bucket*,
  // persisted on disk so it survives reloads and other browsers (dev-only app).
  // Buckets are kept apart so saving an image lineup can't leak into the text
  // challenges (and vice versa).
  async function savePresetLineup() {
    const lineup = Array.from(selected);
    try {
      const res = await fetch("/api/admin/arena-preset", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bucket: presetBucket, lineup }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setPreset(lineup);
      setPresetSaved(true);
      setTimeout(() => setPresetSaved(false), 2000);
    } catch (err) {
      setError(
        `Couldn't save the preset lineup: ${err instanceof Error ? err.message : "unknown error"}`
      );
    }
  }

  // Restore / persist the recording setup (lineup + params) so a fresh session
  // doesn't start from scratch mid-stream. Runs in effects, not initializers,
  // because localStorage doesn't exist during server render / hydration.
  const setupKey = `arena-setup:${challengeSlug}`;
  const setupLoadedRef = useRef(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(setupKey);
      if (raw) {
        const saved = JSON.parse(raw) as {
          selected?: string[];
          bucket?: string;
          maxTokens?: number;
          /** The challenge budget in force when this setup was saved. */
          maxTokensDefault?: number;
          effort?: string | null;
          /** The challenge's effort in force when this setup was saved. */
          effortDefault?: string | null;
          temperature?: number;
          fps?: number;
          focusModel?: string | null;
          bigRating?: boolean;
        };
        // Entries written before presets were split by bucket have no `bucket`
        // field and may hold the old global text lineup — which is a valid
        // lineup for text/vision but nonsense on an image/tts challenge, where
        // it would restore models that can't produce the output at all. Accept a
        // bucket-less entry only for the buckets where it can't be wrong; those
        // stale image/tts entries fall back to the (empty) default and heal on
        // the next save below.
        const storedBucketOk =
          saved.bucket === undefined
            ? presetBucket === "text" || presetBucket === "vision"
            : saved.bucket === presetBucket;
        // A restored session dictates the lineup; storage fills it otherwise.
        if (
          !initialSession &&
          storedBucketOk &&
          Array.isArray(saved.selected) &&
          saved.selected.length > 0
        ) {
          setSelected(new Set(saved.selected.filter((s) => typeof s === "string")));
        }
        // A remembered budget is a session preference; the challenge's own number
        // is a statement about the task. So the stored value is honoured only
        // while the challenge still says what it said when it was stored — raising
        // Challenge.defaultMaxTokens (the fix for a truncated round) must reach
        // the operator's next run rather than losing to localStorage, which is
        // exactly the trap that would make that fix look like it did nothing.
        if (typeof saved.maxTokens === "number" && saved.maxTokensDefault === challengeBudget) {
          setMaxTokens(saved.maxTokens);
        }
        // Same rule for the effort, and the same reason: the challenge's own
        // setting is a statement about the task and must not lose to a
        // remembered session preference. `null` is a real stored value here
        // ("this session runs at the provider default"), so the guard compares
        // the stamped default rather than testing for presence.
        if (
          (saved.effort === null || isReasoningEffort(saved.effort)) &&
          (saved.effortDefault ?? null) === challengeEffort
        ) {
          setEffort(saved.effort ?? null);
        }
        if (typeof saved.temperature === "number") setTemperature(saved.temperature);
        if (typeof saved.fps === "number") setFps(saved.fps);
        // The lineup-invariant effect clears this if the model isn't selected
        // (e.g. a restored session whose lineup doesn't include it).
        if (typeof saved.focusModel === "string") setFocusModel(saved.focusModel);
        if (typeof saved.bigRating === "boolean") setBigRating(saved.bigRating);
      }
    } catch {
      /* corrupt or blocked localStorage — start from defaults */
    }
    setupLoadedRef.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (!setupLoadedRef.current) return;
    try {
      localStorage.setItem(
        setupKey,
        JSON.stringify({
          selected: Array.from(selected),
          // Stamped so a lineup can never be restored onto a challenge type it
          // wasn't picked for (see the restore effect above).
          bucket: presetBucket,
          maxTokens,
          // Stamped so the restore above can tell "the operator chose 12k" from
          // "12k was the challenge default back then".
          maxTokensDefault: challengeBudget,
          effort,
          effortDefault: challengeEffort,
          temperature,
          fps,
          focusModel,
          bigRating,
        })
      );
    } catch {
      /* storage full/blocked — non-fatal */
    }
  }, [
    setupKey,
    selected,
    presetBucket,
    maxTokens,
    challengeBudget,
    effort,
    challengeEffort,
    temperature,
    fps,
    focusModel,
    bigRating,
  ]);

  // ─── Frame capture ───────────────────────────────────────────────────────

  // A new input invalidates whatever results are on screen — they answered the
  // *previous* frame or clip, which is confusing on stream (a viewer who just
  // tuned in would pair them with the new one). Clear the columns; nothing is
  // lost, because every finished column was already saved as a Run row the
  // moment it returned. Remember the batch so we can link to it in the compare
  // gallery.
  function clearResultsForNewInput() {
    setRestoredNotice(false);
    if (results.size === 0) return;
    batchRef.current++; // drop late patches from the superseded fan-out
    const runIds = Array.from(results.values())
      .filter((r) => r.status === "done" && r.runId)
      .map((r) => r.runId as string);
    setPrevBatch({ count: results.size, runIds });
    setResults(new Map());
    setLargeResult(null);
  }

  // Draw any image source onto the canvas, downscaled so its long edge is at
  // most MAX_FRAME_EDGE, and stash the resulting JPEG as the frame to submit.
  // Re-encoding here means even a huge still or 4K frame is auto-resampled to a
  // sane size before it ever leaves the browser — no server-side ffmpeg needed.
  function drawScaledToFrame(source: CanvasImageSource, w: number, h: number) {
    const c = canvasRef.current;
    if (!c || !w || !h) return;
    const scale = Math.min(1, MAX_FRAME_EDGE / Math.max(w, h));
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(source, 0, 0, c.width, c.height);
    c.toBlob(
      (blob) => {
        if (!blob) return;
        clearResultsForNewInput();
        frameBlobRef.current = blob;
        setFrameUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
      },
      "image/jpeg",
      0.9
    );
  }

  function captureCurrentFrame() {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    drawScaledToFrame(v, v.videoWidth, v.videoHeight);
  }

  function grabRandomFrame() {
    const v = videoRef.current;
    if (!v || !v.duration || Number.isNaN(v.duration)) return;
    const t = Math.random() * v.duration;
    const onSeeked = () => {
      v.removeEventListener("seeked", onSeeked);
      captureCurrentFrame();
    };
    v.addEventListener("seeked", onSeeked);
    v.currentTime = t;
  }

  // Step the paused video by N frames (negative = back), using the user-set fps.
  // HTML5 video has no native frame step, so we nudge currentTime by N/fps.
  function stepFrames(frames: number) {
    const v = videoRef.current;
    if (!v) return;
    v.pause();
    const dur = v.duration || 0;
    v.currentTime = Math.max(0, Math.min(dur, v.currentTime + frames / (fps || 30)));
  }

  function onVideoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setVideoUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  }

  function onImageFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Run the still through the same downscale path so oversized images get
    // resampled rather than uploaded at full resolution.
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      drawScaledToFrame(img, img.naturalWidth, img.naturalHeight);
      URL.revokeObjectURL(url);
    };
    img.src = url;
    e.target.value = "";
  }

  // ─── Clip capture ────────────────────────────────────────────────────────

  // Load a whole video/audio file as the input. Nothing is re-encoded here (a
  // browser can't transcode without shipping a wasm encoder, and re-encoding is
  // exactly what would destroy the audio track the models are being tested on),
  // so what you pick is what gets uploaded — trim and compress before loading.
  function onClipFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    const kind: ClipKind = file.type.startsWith("audio/")
      ? "audio"
      : file.type.startsWith("video/")
        ? "video"
        : // No usable type from the OS — fall back to the extension, then to
          // video, which is the overwhelmingly common case here.
          /\.(mp3|wav|m4a|aac|ogg|opus|flac|aiff?)$/i.test(file.name)
          ? "audio"
          : "video";

    clearResultsForNewInput();
    setError(null);
    setClipFile(file);
    setClipKind(kind);
    setClipLabel(file.name);
    setClipBytes(file.size);
    setClipSeconds(null);
    setClipUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
  }

  // Ask the server what the newest recording in the watched folder is, so the
  // button can name it. Re-run on window focus: the interesting moment is right
  // after you alt-tab back from stopping a recording, and by then a mount-time
  // fetch is already stale.
  const peekLatestClip = useCallback(() => {
    if (readOnly || challengeType !== "vision-clip") return;
    fetch("/api/admin/latest-clip")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { dir?: string; clip?: typeof latestPeek } | null) => {
        if (!data) return;
        setPeekDir(data.dir ?? null);
        setLatestPeek(data.clip ?? null);
      })
      .catch(() => {
        /* folder unreadable — the button still works, it just can't preview */
      });
  }, [challengeType, readOnly]);

  useEffect(() => {
    peekLatestClip();
    window.addEventListener("focus", peekLatestClip);
    return () => window.removeEventListener("focus", peekLatestClip);
  }, [peekLatestClip]);

  // One-click: the server reads the newest file in the recordings folder and
  // pushes it to S3 itself. Skips the file dialog *and* the browser upload —
  // the bytes never round-trip through this tab. What comes back is the same
  // shape a browser upload produces, so everything downstream is identical.
  async function grabLatestClip() {
    setGrabbing(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/latest-clip", { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);

      const kind: ClipKind = data.kind === "audio" ? "audio" : "video";
      clearResultsForNewInput();
      setClipFile(null); // already on S3 — nothing local left to upload
      setClipKind(kind);
      setClipLabel(data.fileName ?? null);
      setClipBytes(typeof data.sizeBytes === "number" ? data.sizeBytes : null);
      setClipSeconds(null);
      setClipUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return data.url;
      });
      // Runs fan out against this without re-uploading (see runAll's fallback).
      lastAttachRef.current = { clipUrl: data.url, clipKind: kind };
      peekLatestClip();
    } catch (err) {
      setError(
        `Couldn't grab the latest recording: ${err instanceof Error ? err.message : "unknown error"}`
      );
    } finally {
      setGrabbing(false);
    }
  }

  // Duration arrives asynchronously from the media element. Infinity/NaN show up
  // for some streamed WebM files — treat those as "unknown" rather than charging
  // an absurd estimate for them.
  function onClipMetadata(e: React.SyntheticEvent<HTMLVideoElement | HTMLAudioElement>) {
    const d = e.currentTarget.duration;
    setClipSeconds(Number.isFinite(d) && d > 0 ? d : null);
  }

  function clearClip() {
    clearResultsForNewInput();
    setClipFile(null);
    setClipKind(null);
    setClipLabel(null);
    setClipBytes(null);
    setClipSeconds(null);
    setClipUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    lastAttachRef.current = {};
  }

  // ─── Model selection ─────────────────────────────────────────────────────

  function toggleModel(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Age-aware filter: sinks stale models when nothing's typed and honours a
  // "> N days" age token (see applyPickerFilter in arenaShared).
  const filteredModels = applyPickerFilter(
    models,
    modelQuery,
    (m, q) => m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q),
    presetBucket
  );

  // ─── Fan-out ─────────────────────────────────────────────────────────────

  function patchResult(id: string, patch: Partial<RunResult>) {
    setResults((prev) => {
      const next = new Map(prev);
      next.set(id, { ...(next.get(id) ?? { status: "running" }), ...patch });
      return next;
    });
  }

  // ─── Rating ──────────────────────────────────────────────────────────────
  //
  // Every finished column is already a persisted Run, so scoring it is just a
  // PATCH — no need to leave the arena for the run detail page mid-recording
  // (which would lose the on-screen batch and any still-running columns).
  // Throws on failure so the caller can show the error where the click was.
  async function scoreResult(
    model: string,
    payload: { finalScore: number | null; scoreLabel: string | null; scoreNotes?: string | null }
  ) {
    const runId = results.get(model)?.runId;
    if (!runId) throw new Error("This column has no saved run yet.");

    const res = await fetch(`/api/runs/${runId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? `Could not save the score (HTTP ${res.status}).`);
    }

    // Only paint the column if it's still the same run — a new fan-out may have
    // replaced it while the request was in flight (the score is saved either way).
    setResults((prev) => {
      const current = prev.get(model);
      if (!current || current.runId !== runId) return prev;
      const next = new Map(prev);
      next.set(model, {
        ...current,
        score: payload.finalScore,
        scoreLabel: payload.scoreLabel,
        ...(payload.scoreNotes !== undefined ? { scoreNotes: payload.scoreNotes } : {}),
      });
      return next;
    });
  }

  // ─── Publish curation ────────────────────────────────────────────────────
  //
  // Same reasoning as rating: every finished column is already a persisted Run,
  // so deciding "this one goes in the video's public gallery" is a flag flip on
  // rows that already exist — and the judgement is freshest while the answers
  // are still side by side on screen. Nothing goes live here regardless: the
  // public site only ever sees what `pnpm db:publish-snapshot` copies, and that
  // copies public rows only.
  //
  // Throws so the caller can show the failure where the click was.
  async function setRunsVisibility(models: string[], visibility: Visibility) {
    const targets = models
      .map((m) => [m, results.get(m)?.runId] as const)
      .filter((pair): pair is [string, string] => Boolean(pair[1]));
    if (targets.length === 0) throw new Error("No saved run to publish yet.");

    const res = await fetch("/api/publish", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runIds: targets.map(([, runId]) => runId), visibility }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? `Could not update visibility (HTTP ${res.status}).`);
    }

    // Same staleness guard as scoreResult: only paint columns still holding the
    // run we just updated (the DB write stands either way).
    setResults((prev) => {
      const next = new Map(prev);
      for (const [model, runId] of targets) {
        const current = next.get(model);
        if (!current || current.runId !== runId) continue;
        next.set(model, { ...current, visibility });
      }
      return next;
    });
  }

  // Bulk version for the sidebar button, with its own busy/error state (the
  // per-column toggles report into themselves instead).
  async function publishAll(visibility: Visibility) {
    setPublishBusy(true);
    setPublishError(null);
    try {
      await setRunsVisibility(
        Array.from(results.entries())
          .filter(([, r]) => r.status === "done" && r.runId)
          .map(([model]) => model),
        visibility
      );
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Could not update visibility.");
    } finally {
      setPublishBusy(false);
    }
  }

  // A run only ships if its challenge ships too (publish-snapshot filters Run by
  // `visibility === "public" && keptChallenges.has(challengeId)`), so publishing
  // columns inside a private challenge is a no-op you'd only notice at snapshot
  // time. The sidebar warns and offers this.
  async function setChallengeVisibility(visibility: Visibility) {
    setPublishBusy(true);
    setPublishError(null);
    try {
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeIds: [challengeId], visibility }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? `Could not update the challenge (HTTP ${res.status}).`);
      }
      setChallengeVis(visibility);
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : "Could not update the challenge.");
    } finally {
      setPublishBusy(false);
    }
  }

  // Guard against cleared/garbage number inputs (Number("") === 0) at send
  // time rather than fighting the controlled inputs while the user types.
  const effMaxTokens =
    Number.isFinite(maxTokens) && maxTokens >= MIN_MAX_TOKENS
      ? Math.min(maxTokens, MAX_TOKENS_CEILING)
      : challengeBudget;
  const effTemperature =
    Number.isFinite(temperature) && temperature >= 0 ? Math.min(temperature, 2) : 0.3;

  // How much of the lineup a chosen effort will actually reach. A lineup is one
  // setting across a mixed bag of models, and the server silently drops the
  // effort for any that don't take the parameter — so the number belongs on
  // screen *before* the round, not as a surprise in the columns afterwards.
  // Models missing from the catalog are counted as reachable: that's what the
  // server does with them (see resolveReasoningEffort).
  const effortReach = useMemo(() => {
    const known = new Map(models.map((m) => [m.id, m]));
    let reached = 0;
    for (const id of selected) {
      const m = known.get(id);
      if (!m || supportsReasoning(m.supportedParameters)) reached++;
    }
    return { reached, total: selected.size };
  }, [models, selected]);

  // Map the attachment onto the request fields POST /api/runs expects. A video
  // clip goes as a URL the provider fetches; an audio clip goes as a URL too,
  // but the server base64-inlines it before the call (OpenRouter takes no URL
  // for audio) — from here they look the same.
  function attachmentBody(attach: RunAttachment): Record<string, string[]> {
    if (attach.imageUrl) return { inputImageUrls: [attach.imageUrl] };
    if (attach.clipUrl && attach.clipKind === "video") return { inputVideoUrls: [attach.clipUrl] };
    if (attach.clipUrl && attach.clipKind === "audio") return { inputAudioUrls: [attach.clipUrl] };
    return {};
  }

  async function runOne(model: string, attach: RunAttachment, batch: number) {
    // The run is persisted server-side regardless; the batch check only stops a
    // late response from painting a column after a new input cleared the board.
    const patch = (p: Partial<RunResult>) => {
      if (batch === batchRef.current) patchResult(model, p);
    };
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challengeId,
          model,
          maxTokens: effMaxTokens,
          temperature: effTemperature,
          // Omitted when null so the request carries no `reasoning` field at all
          // — "provider default" has to reach the wire as an absence, not as a
          // value. The server drops it again for models that can't use it and
          // records what it actually sent on the run.
          ...(effort ? { reasoningEffort: effort } : {}),
          ...attachmentBody(attach),
          ...(sessionIdRef.current ? { arenaSessionId: sessionIdRef.current } : {}),
          // Pinned only once the round has a version — see roundVersionRef.
          // Omitted on a fresh fan-out so the server takes the live one.
          ...(roundVersionRef.current
            ? { challengeVersionId: roundVersionRef.current }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        // `details` is the whole failure: OpenRouter's line plus every upstream
        // provider message behind it (a 429 fallback followed by a 400, say).
        // The headline summarizes; the column prints this verbatim below it.
        const raw = data.details ?? data.error ?? `HTTP ${res.status}`;
        patch({
          status: "error",
          error: friendlyError(data.upstreamStatus, raw),
          errorDetail: raw,
          errorProvider: typeof data.upstreamProvider === "string" ? data.upstreamProvider : null,
          runId: typeof data.runId === "string" ? data.runId : undefined,
          reasoningText: typeof data.latestReasoning === "string" ? data.latestReasoning : "",
        });
        return;
      }
      // First column home decides the round's version, for everything that
      // joins it later. Written unconditionally rather than only when null:
      // the parallel calls of one fan-out all resolve the same live version, so
      // whichever lands first is the right answer and the rest are identical.
      if (!roundVersionRef.current && typeof data.challengeVersionId === "string") {
        roundVersionRef.current = data.challengeVersionId;
      }
      // Image/TTS challenges answer with media, not prose — pull the output
      // artifacts off the first turn (input frames are run-level, so they
      // aren't in here). See mediaFromTurnArtifacts in arenaShared.
      const media = mediaFromTurnArtifacts(data.turns?.[0]?.artifacts);
      const text = data.turns?.[0]?.response ?? "";
      patch({
        status: "done",
        images: media.images,
        videos: media.videos,
        audio: media.audio,
        pages: media.pages,
        // Verbatim, including empty. The column decides what to *say* about an
        // empty answer, and it now has the facts to say something true (the
        // reasoning, the finish reason, the ceiling) rather than the flat
        // "(no text returned)" that used to stand in for all three.
        text,
        reasoningText: typeof data.latestReasoning === "string" ? data.latestReasoning : "",
        refusalText: typeof data.latestRefusal === "string" ? data.latestRefusal : "",
        maxTokensUsed: typeof data.maxTokensUsed === "number" ? data.maxTokensUsed : undefined,
        // Off the created run, not off the control: the server drops an effort a
        // model can't use, and this column must report its own truth.
        reasoningEffort: typeof data.reasoningEffort === "string" ? data.reasoningEffort : null,
        durationMs: data.durationMs,
        costUsd: data.totalCostUsd,
        provider: data.providerName,
        resolved: data.resolvedModel,
        openrouterId: data.openrouterId,
        finishReason: data.finishReason,
        usage: data.latestUsage,
        runId: data.id,
        // Schema default is private; read it back rather than assuming, so the
        // publish toggle can never claim the wrong state.
        visibility: data.visibility === "public" ? "public" : "private",
        ...(samplerTakes && samplerTakes > 1
          ? { takes: { have: 1, total: samplerTakes, pending: true } }
          : {}),
      });
      if (samplerTakes && samplerTakes > 1 && typeof data.id === "string") {
        await fillTakes(data.id, 1, samplerTakes, patch);
      }
    } catch (err) {
      patch({ status: "error", error: err instanceof Error ? err.message : "Request failed" });
    }
  }

  // Sampler challenges: draw takes 2..N for a run whose take 1 just landed.
  // Temperature and budget are passed explicitly because the resubmit route's
  // own fallback (0.7) is not what the Arena sent for take 1, and the whole
  // point of the takes is that they differ only by sampling. Effort needs no
  // passing: the route reuses the run's recorded one.
  async function fillTakes(
    runId: string,
    have: number,
    total: number,
    patch: (p: Partial<RunResult>) => void
  ) {
    try {
      const res = await fetch(`/api/runs/${runId}/resubmit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          count: total - have,
          temperature: effTemperature,
          maxTokens: effMaxTokens,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        patch({
          takes: {
            have,
            total,
            pending: false,
            error: data.details ?? data.error ?? `HTTP ${res.status}`,
          },
        });
        return;
      }
      const now = typeof data.samplesUsed === "number" ? data.samplesUsed : have;
      patch({
        takes: {
          have: now,
          total,
          pending: false,
          ...(Array.isArray(data.failures) && data.failures.length > 0
            ? { error: `${data.failures.length} take(s) failed: ${data.failures[0]}` }
            : {}),
        },
      });
    } catch (err) {
      patch({
        takes: {
          have,
          total,
          pending: false,
          error: err instanceof Error ? err.message : "Request failed",
        },
      });
    }
  }

  async function runAll() {
    setError(null);
    // Focus model first, so its placeholder column leads from the start.
    const ids = orderWithFocus(Array.from(selected), focusModel);
    if (ids.length === 0) {
      setError("Select at least one model.");
      return;
    }
    if (inputRequired && needsImage && !frameBlobRef.current && !lastAttachRef.current.imageUrl) {
      setError(
        inputMode === "video"
          ? "Grab a frame (or upload an image) first — this challenge sends one to every model."
          : "Load an image first — this challenge sends one to every model."
      );
      return;
    }
    if (needsClip && !clipFile && !lastAttachRef.current.clipUrl) {
      setError("Load a clip first — this challenge sends the whole file to every model.");
      return;
    }

    setRunning(true);
    setRestoredNotice(false);
    setPrevBatch(null);
    const batch = ++batchRef.current;
    // Every fan-out is its own arena session (history groups runs by this id).
    sessionIdRef.current = newSessionId();
    // A new round answers whatever prompt is live now, not whatever the last
    // one answered. The first column back records which that was.
    roundVersionRef.current = null;
    setResults(new Map(ids.map((id) => [id, { status: "running" }])));

    // Upload the input once; every model gets the same S3 URL. Prompt-only
    // challenges never attach anything, even if state somehow holds it.
    let attach: RunAttachment = {};
    if (needsImage && frameBlobRef.current) {
      try {
        setUploadingFrame(true);
        const file = new File([frameBlobRef.current], `frame-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        const up = await uploadFileViaMultipart(file, { prefix: "arena-frames" });
        attach = { imageUrl: up.publicUrl };
      } catch (err) {
        setError(`Frame upload failed: ${err instanceof Error ? err.message : "unknown"}`);
        // No runs ever started — clear the placeholder columns rather than
        // leaving them spinning on "thinking…" forever.
        setResults(new Map());
        setRunning(false);
        setUploadingFrame(false);
        return;
      } finally {
        setUploadingFrame(false);
      }
    } else if (needsClip && clipFile && clipKind) {
      // Clips are uploaded whole and can be tens of megabytes, so this is the
      // one upload in the arena worth showing progress for.
      try {
        setUploadingClip(true);
        setClipProgress(0);
        const up = await uploadFileViaMultipart(clipFile, {
          prefix: "arena-clips",
          onProgress: setClipProgress,
        });
        attach = { clipUrl: up.publicUrl, clipKind };
      } catch (err) {
        setError(`Clip upload failed: ${err instanceof Error ? err.message : "unknown"}`);
        setResults(new Map());
        setRunning(false);
        setUploadingClip(false);
        return;
      } finally {
        setUploadingClip(false);
        setClipProgress(0);
      }
      // The file is on S3 now; drop the local handle so a re-run reuses the
      // upload instead of pushing the same bytes again.
      setClipFile(null);
    } else if (needsInput) {
      // Restored session (or a re-run after upload) with nothing loaded
      // locally: the original input is already on S3 — fan out against the
      // exact same file, no re-upload.
      attach = lastAttachRef.current;
    }

    lastAttachRef.current = attach;
    await Promise.allSettled(ids.map((id) => runOne(id, attach, batch)));
    setRunning(false);
  }

  /**
   * Run the models that were added to the lineup *after* the round finished,
   * and put them in the same round.
   *
   * The case this exists for is entirely mundane and used to have no answer: you
   * fan out, read the columns, and realise two more models belonged in the
   * comparison. Before this the only options were re-running every model (paying
   * for six answers to get two, and producing a second session that splits the
   * round in the history) or running them somewhere else and having no screen
   * that compares them.
   *
   * Mechanically it is "Retry failed" pointed at a different set: same session
   * id, same batch token, same already-uploaded input, same pinned challenge
   * version. That last one is what makes it honest — the added columns answer
   * the prompt the round answered, not whatever is live now (see
   * roundVersionRef) — and sharing the session id is what makes the Round Review
   * and the arena history treat them as one round, because they are one.
   */
  async function runAdditional() {
    const ids = orderWithFocus(pendingIds, focusModel);
    if (ids.length === 0) return;

    // The round's input is on S3 already; nothing here re-uploads. If it somehow
    // isn't (a session with no recorded input on an input challenge), stop —
    // running the prompt bare against a lineup that answered it with a frame
    // would produce columns that look comparable and are not.
    if (inputRequired && !lastAttachRef.current.imageUrl && !lastAttachRef.current.clipUrl) {
      setError(
        `This round's ${inputNoun} isn't loaded, so a new model can't be given the same one. Re-run the whole lineup instead.`
      );
      return;
    }

    setError(null);
    setRunning(true);
    const batch = batchRef.current; // additions join the on-screen batch
    setResults((prev) => {
      const next = new Map(prev);
      for (const id of ids) next.set(id, { status: "running" });
      return next;
    });
    await Promise.allSettled(ids.map((id) => runOne(id, lastAttachRef.current, batch)));
    setRunning(false);
  }

  // Re-run only the columns that errored, reusing the already-uploaded input.
  // Handy when a free endpoint 429s mid-recording — no need to redo the others.
  async function retryFailed() {
    const failed = Array.from(results.entries())
      .filter(([, r]) => r.status === "error")
      .map(([id]) => id);
    if (failed.length === 0) return;

    setRunning(true);
    const batch = batchRef.current; // retries belong to the on-screen batch
    setResults((prev) => {
      const next = new Map(prev);
      for (const id of failed) next.set(id, { status: "running" });
      return next;
    });
    await Promise.allSettled(failed.map((id) => runOne(id, lastAttachRef.current, batch)));
    setRunning(false);
  }

  /**
   * Re-run ONE column, in place, into the same round.
   *
   * "Retry failed" only ever picked up columns with `status === "error"`, which
   * left the most annoying case on camera with no way out: a column that came
   * back *finished* and useless — an empty answer, a truncated one, a verdict
   * the model clearly fumbled. Re-running the lineup meant paying for every
   * other column again and splitting the comparison across two sessions in the
   * history; the only alternative was living with the hole.
   *
   * Mechanically this is "Retry failed" narrowed to one model: same session id,
   * same batch token, same already-uploaded input, same pinned challenge version
   * — so the new answer joins the round it replaces instead of starting another
   * one. Session restore already prefers the newest run per model, so the round
   * reloads with this answer and not the one it replaced.
   */
  async function rerunOne(model: string) {
    // Same guard runAdditional uses: a round whose input isn't loaded can't hand
    // the same one to a re-run, and a column that answered the prompt bare is
    // not comparable to the five beside it that got the frame.
    if (inputRequired && !lastAttachRef.current.imageUrl && !lastAttachRef.current.clipUrl) {
      setError(
        `This round's ${inputNoun} isn't loaded, so this column can't be re-run on the same one. Re-run the whole lineup instead.`
      );
      return;
    }

    setError(null);
    setRunning(true);
    const batch = batchRef.current; // the re-run belongs to the on-screen batch
    setResults((prev) => new Map(prev).set(model, { status: "running" }));
    await runOne(model, lastAttachRef.current, batch);
    setRunning(false);
  }

  const anyDone = Array.from(results.values()).some((r) => r.status === "done");
  const failedCount = Array.from(results.values()).filter((r) => r.status === "error").length;
  // Models ticked in the lineup that have no column in this round yet. Empty
  // before the first fan-out (nothing on the board is "already run"), which is
  // what keeps the addition button out of the way until it means something.
  const pendingIds =
    results.size > 0 ? Array.from(selected).filter((id) => !results.has(id)) : [];
  // Sorted at display time (not just at fan-out) so toggling focus reorders
  // columns that are already on screen.
  const resultIds = orderWithFocus(Array.from(results.keys()), focusModel);
  // Run ids of the finished columns — used to deep-link exactly this fan-out
  // into the compare gallery (instead of every run ever recorded here).
  const doneRunIds = Array.from(results.values())
    .filter((r) => r.status === "done" && r.runId)
    .map((r) => r.runId as string);
  // How much of the finished board is already marked for the public site.
  const publicCount = Array.from(results.values()).filter(
    (r) => r.status === "done" && r.runId && r.visibility === "public"
  ).length;
  // Gate for the round review's ranking: every finished column has a score, so
  // reading the judge's prediction can no longer anchor your own call.
  const allScored =
    doneRunIds.length > 0 &&
    Array.from(results.values())
      .filter((r) => r.status === "done" && r.runId)
      .every((r) => r.score != null);

  // Worst-case cost of one fan-out: every model billed for the prompt (plus a
  // ballpark media overhead) and a full effMaxTokens completion. Real cost is
  // usually far lower — answers rarely hit the cap; this is a ceiling.
  //
  // A clip's share is by duration, not file size, and dwarfs everything else:
  // half a minute of video is worth ~9k input tokens per model, so the estimate
  // is the difference between "pennies" and "watch out" on a big lineup.
  const clipTokensEstimate = needsClip
    ? Math.round(
        (clipSeconds ?? ASSUMED_CLIP_SECONDS) *
          (clipKind === "audio" ? AUDIO_TOKENS_PER_SECOND : VIDEO_TOKENS_PER_SECOND)
      )
    : 0;
  const promptTokensEstimate =
    Math.ceil(openingPrompt.length / 4) +
    (needsImage ? IMAGE_TOKENS_ESTIMATE : 0) +
    clipTokensEstimate;
  // A sampler round pays for every take, not just the one the column shows.
  const takesPerModel = samplerTakes && samplerTakes > 1 ? samplerTakes : 1;
  // One model's worst case, or null when it is unpriced. An image challenge is
  // priced per image (imageRunWorstCaseUsd): the token formula alone called
  // Flux and Seedream free.
  const generatesImages = normalizeChallengeType(challengeType) === "image";
  const generatesVideo = normalizeChallengeType(challengeType) === "video";
  const worstCaseFor = (m: PickedModel | undefined): number | null => {
    if (!m) return null;
    // A clip is priced per second off OpenRouter's SKUs, never below what the
    // model has actually been billed for one here (Wan 2.7 billed 2.5× its
    // list price on 2026-10-06).
    if (generatesVideo) {
      const resolved = resolveVideoSettings(m.videoSpec);
      if (!resolved.ok) return null;
      const list = videoCostUsd(m.videoSpec, resolved.settings, { inputImages: frameUrl ? 1 : 0 }).usd;
      if (list == null) return m.imageRunHistory?.maxCostUsd ?? null;
      return Math.max(list, m.imageRunHistory?.maxCostUsd ?? 0);
    }
    if (generatesImages) {
      return imageRunWorstCaseUsd({
        modelId: m.id,
        pricing: m.pricing,
        imageOnly: m.imageOnly,
        promptTokens: promptTokensEstimate,
        maxTokens: effMaxTokens,
        history: m.imageRunHistory,
      }).usd;
    }
    if (m.promptPrice == null || m.completionPrice == null) return null;
    return m.promptPrice * promptTokensEstimate + m.completionPrice * effMaxTokens;
  };
  let costCeiling = 0;
  let unpricedCount = 0;
  for (const id of selected) {
    const usd = worstCaseFor(models.find((x) => x.id === id));
    if (usd == null) {
      unpricedCount++;
      continue;
    }
    costCeiling += takesPerModel * usd;
  }
  const pricedCount = selected.size - unpricedCount;

  // The same ceiling for just the added models. Its own number rather than a
  // fraction of the one above, because that is the decision being made: the
  // whole point of adding models to a finished round is that you pay for two
  // answers instead of eight.
  let addCostCeiling = 0;
  for (const id of pendingIds) {
    const usd = worstCaseFor(models.find((x) => x.id === id));
    if (usd == null) continue;
    addCostCeiling += takesPerModel * usd;
  }

  return (
    <div className="mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          {/* The challenge is what the page is about, so it is the headline;
              "Arena" is only the tool, and rides above it as a small label. */}
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-400">
            {inputMode === "video" ? (
              <Film className="h-3.5 w-3.5" />
            ) : inputMode === "image" ? (
              <ImageUp className="h-3.5 w-3.5" />
            ) : inputMode === "clip" ? (
              <Clapperboard className="h-3.5 w-3.5" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            Arena
          </p>
          <h1 className="mt-1 text-3xl font-bold text-white sm:text-4xl">
            <Link
              href={`/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}`}
              className="hover:text-blue-300"
              title="Open the challenge page"
            >
              {challengeTitle}
            </Link>
          </h1>
          <p className="text-zinc-400 mt-1 text-sm">
            {readOnly
              ? `One round of this challenge: every model got the same prompt${
                  needsInput ? ` and the same ${inputNoun}` : ""
                }, and their answers are side by side. Open an answer to read it large.`
              : inputMode === "clip"
              ? "Send a whole clip — motion, and the soundtrack too if the model can hear — to every selected model at once. Same prompt, same file, side by side."
              : inputMode === "video"
              ? "Grab a frame, fan it out to every selected model at once, watch the answers race in. Same prompt, same image, side by side — nothing to copy-paste on camera."
              : inputMode === "image"
                ? "Load an image, fan it out to every selected model at once, watch the answers race in. Same prompt, same image, side by side — nothing to copy-paste on camera."
                : "Fan the locked prompt out to every selected model at once, watch the answers race in. Same prompt, side by side — nothing to copy-paste on camera."}
          </p>
        </div>
        {readOnly ? (
          // The public stand-in for History: the challenge page lists every
          // published round. (arena/history is admin-only and not deployed.)
          <Link
            href={`/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white"
          >
            <History className="h-4 w-4" /> All rounds
          </Link>
        ) : (
          <Link
            href={`/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}/arena/history`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white"
          >
            <History className="h-4 w-4" /> History
          </Link>
        )}
      </div>

      {/* Paging (page.tsx). Above everything else in the round, so a viewer
          can see that not every column is on screen. Kept outside the
          restored notice, which clears on Run. */}
      {initialSession && (
        <SessionPager
          session={initialSession}
          arenaHref={`/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}/arena`}
          onPage={new Set(resultIds)}
          allowShowAll={!readOnly}
        />
      )}

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4" /> {error}
        </div>
      )}

      {restoredNotice && initialSession && !readOnly && (
        <div className="mb-4 flex flex-wrap items-center gap-2 rounded-md border border-blue-500/30 bg-blue-500/10 p-3 text-sm text-blue-200">
          <History className="h-4 w-4 shrink-0" />
          <span>
            Restored session from{" "}
            {new Date(initialSession.createdAt).toLocaleString(undefined, {
              dateStyle: "medium",
              timeStyle: "short",
            })}{" "}
            ({initialSession.results.length} model
            {initialSession.results.length === 1 ? "" : "s"}).{" "}
            {needsInput
              ? `Press Run to repeat this lineup on the same ${inputNoun}, or load a new one.`
              : "Press Run to repeat this lineup."}
          </span>
        </div>
      )}

      {/* `min-w-0` on both tracks. A grid item's automatic minimum size is its
          min-content width, and a model answer routinely carries a fenced HTML
          page — one 3,000px line that no amount of `overflow-x-auto` further
          down can shrink, because that rule sizes the *item*, not its
          descendants. Without it the right-hand track grew to fit the longest
          line in the round, took the page into horizontal scroll, and told the
          container query below a width the window never had. */}
      <div className={`grid grid-cols-1 gap-6 ${readOnly ? "" : "lg:grid-cols-[420px_1fr]"}`}>
        {/* ─── Left: controls ─────────────────────────────────────────── */}
        {!readOnly && (
        <div className="min-w-0 space-y-4">
          {/* Input source — only for challenges that send an image with the
              prompt. Video-based challenges get the full load/scrub/grab UI;
              image-based ones just load a still. Prompt-only challenges
              (reasoning, code, …) skip the section entirely. */}
          {inputMode === "video" && (
          <Zoomable label="Frame source">
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <h2 className="text-sm font-semibold mb-3 pr-8">1 · Frame source</h2>

            <div className="flex flex-wrap gap-2 mb-3">
              <label className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 cursor-pointer">
                <Film className="h-3.5 w-3.5" /> Load video
                <input type="file" accept="video/*" className="hidden" onChange={onVideoFile} />
              </label>
              <label className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 cursor-pointer">
                <ImageUp className="h-3.5 w-3.5" /> Use an image
                <input type="file" accept="image/*" className="hidden" onChange={onImageFile} />
              </label>
            </div>

            {videoUrl && (
              <div className="space-y-2">
                <video
                  ref={attachVideo}
                  data-arena-video
                  src={videoUrl}
                  controls
                  className="w-full rounded-md border border-zinc-800 bg-black"
                />
                {/* Frame stepping (when paused). Nudges currentTime by N frames. */}
                <div className="flex items-center gap-1">
                  <FrameStepButton onClick={() => stepFrames(-20)} title="Back 20 frames">
                    <SkipBack className="h-3.5 w-3.5" />
                    <span>20</span>
                  </FrameStepButton>
                  <FrameStepButton onClick={() => stepFrames(-1)} title="Back 1 frame">
                    <ChevronLeft className="h-4 w-4" />
                  </FrameStepButton>
                  <FrameStepButton onClick={() => stepFrames(1)} title="Forward 1 frame">
                    <ChevronRight className="h-4 w-4" />
                  </FrameStepButton>
                  <FrameStepButton onClick={() => stepFrames(20)} title="Forward 20 frames">
                    <span>20</span>
                    <SkipForward className="h-3.5 w-3.5" />
                  </FrameStepButton>
                  <label className="ml-auto flex items-center gap-1 text-[11px] text-zinc-500">
                    fps
                    <input
                      type="number"
                      value={fps}
                      min={1}
                      max={120}
                      onChange={(e) => setFps(Number(e.target.value) || 30)}
                      className="w-12 rounded border border-zinc-700 bg-zinc-800 px-1 py-0.5 text-center text-xs text-zinc-200"
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <button
                    onClick={captureCurrentFrame}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-zinc-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-600"
                  >
                    <Camera className="h-3.5 w-3.5" /> Grab current frame
                  </button>
                  <button
                    onClick={grabRandomFrame}
                    className="inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    <Dice5 className="h-3.5 w-3.5" /> Random
                  </button>
                </div>
              </div>
            )}
            {!videoUrl && (
              <p className="text-xs text-zinc-500">
                Load a local video to scrub and grab frames, or drop in a single image.
                The video stays on your machine — only the grabbed frame is uploaded.
              </p>
            )}
          </section>
          </Zoomable>
          )}
          {inputMode === "image" && (
          <Zoomable label="Image source">
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <h2 className="text-sm font-semibold mb-3 pr-8">1 · Image</h2>
            <label className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 cursor-pointer">
              <ImageUp className="h-3.5 w-3.5" /> Load image
              <input type="file" accept="image/*" className="hidden" onChange={onImageFile} />
            </label>
            <p className="text-xs text-zinc-500 mt-3">
              The image is downscaled in the browser, then sent to every model alongside the
              locked prompt. Load a new one to start a fresh batch.
            </p>
          </section>
          </Zoomable>
          )}
          {inputMode === "clip" && (
          <Zoomable label="Clip source">
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <h2 className="text-sm font-semibold mb-3 pr-8">1 · Clip</h2>

            {/* The fast path: stop the recording, alt-tab back, one click. No
                file dialog, and the bytes never pass through this tab — the
                server reads the folder and uploads it directly. */}
            <div className="mb-3 space-y-1.5">
              <button
                onClick={grabLatestClip}
                disabled={grabbing}
                title={
                  peekDir
                    ? `Grab the newest recording in ${peekDir}`
                    : "Grab the newest recording from your recordings folder"
                }
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
              >
                {grabbing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Grabbing…
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" /> Grab latest recording
                  </>
                )}
              </button>
              {latestPeek ? (
                <p className="truncate text-[11px] text-zinc-500" title={latestPeek.fileName}>
                  newest: <span className="text-zinc-400">{latestPeek.fileName}</span> ·{" "}
                  {formatRecencyShort(latestPeek.modifiedAt)} · {formatBytes(latestPeek.sizeBytes)}
                </p>
              ) : (
                <p className="text-[11px] text-zinc-600">
                  {peekDir ? `Nothing in ${peekDir} yet` : "Checking your recordings folder…"}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 mb-3">
              <label className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-700 cursor-pointer">
                <Clapperboard className="h-3.5 w-3.5" /> Pick a file…
                <input
                  type="file"
                  accept="video/*,audio/*"
                  className="hidden"
                  onChange={onClipFile}
                />
              </label>
              {clipUrl && (
                <button
                  onClick={clearClip}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" /> Clear
                </button>
              )}
            </div>

            {clipUrl ? (
              <div className="space-y-2">
                {clipKind === "audio" ? (
                  <div className="rounded-md border border-zinc-800 bg-black/40 p-3">
                    <div className="mb-2 flex items-center gap-1.5 text-xs text-zinc-400">
                      <Music className="h-3.5 w-3.5 text-blue-400" /> Audio clip
                    </div>
                    <audio
                      src={clipUrl}
                      controls
                      onLoadedMetadata={onClipMetadata}
                      className="w-full"
                    />
                  </div>
                ) : (
                  <video
                    src={clipUrl}
                    controls
                    onLoadedMetadata={onClipMetadata}
                    className="w-full rounded-md border border-zinc-800 bg-black"
                  />
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
                  <span className="font-mono uppercase text-zinc-400">{clipKind}</span>
                  <span>
                    {clipSeconds != null ? formatClipDuration(clipSeconds) : "measuring…"}
                  </span>
                  {clipBytes != null && <span>{formatBytes(clipBytes)}</span>}
                  {clipLabel && (
                    <span className="max-w-[15rem] truncate" title={clipLabel}>
                      {clipLabel}
                    </span>
                  )}
                  {!clipFile && <span className="text-emerald-500/80">already uploaded</span>}
                </div>

                {/* Two different warnings, because they have different causes:
                    length drives token cost (and provider limits), size drives
                    upload time (and the hard base64 ceiling on audio). */}
                {clipSeconds != null && clipSeconds > CLIP_WARN_SECONDS && (
                  <p className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                    {formatClipDuration(clipSeconds)} is long for a fan-out — clip input is billed
                    per second, so this is roughly {clipTokensEstimate.toLocaleString()} input
                    tokens <em>per model</em>, and some providers reject clips this long outright.
                  </p>
                )}
                {clipFile && clipFile.size > CLIP_WARN_BYTES && (
                  <p className="rounded border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-300">
                    {formatBytes(clipFile.size)} will take a while to upload. Low resolution is
                    plenty — models sample a few frames per second anyway.
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Grab your latest recording, or pick a file. Unlike the frame-grab challenges, the{" "}
                <em>whole file</em> is uploaded and sent — so keep it short and low-resolution.
                A video carries its own soundtrack: models with audio input (Gemini) hear it,
                video-only ones (Qwen3.x-VL) just watch.
              </p>
            )}
          </section>
          </Zoomable>
          )}

          {/* Hidden canvas both image paths draw through (downscale + JPEG). */}
          {needsImage && <canvas ref={canvasRef} className="hidden" />}

          {/* Models. Zoomable so the lineup (and picking models on camera) can
              be blown up for viewers — same affordance as the exact-input
              panel. The header row keeps pr-8 clear so the hover zoom button
              in the panel corner doesn't cover "Clear". */}
          <Zoomable label="Models">
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <div className="flex items-center justify-between mb-3 pr-8">
              <h2 className="text-sm font-semibold">
                {needsInput ? 2 : 1} · Models <span className="text-zinc-500">({selected.size})</span>
              </h2>
              <div className="flex gap-2">
                <button
                  onClick={() => setBrowserOpen(true)}
                  className="inline-flex items-center gap-1 rounded border border-blue-500/40 bg-blue-500/10 px-2 py-0.5 text-xs text-blue-200 hover:bg-blue-500/20"
                >
                  <Maximize2 className="h-3 w-3" /> Browse
                </button>
                <button
                  onClick={() => setSelected(new Set(preset))}
                  // Nothing saved for this bucket yet — restoring would just
                  // clear the selection, which "Clear" next to it already does.
                  disabled={preset.length === 0}
                  title={
                    preset.length === 0
                      ? `No preset saved for ${presetBucket} challenges yet — pick a lineup and hit Save`
                      : "Restore the saved preset lineup"
                  }
                  className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  Preset lineup
                </button>
                <button
                  onClick={savePresetLineup}
                  disabled={selected.size === 0}
                  title={`Make the current selection the preset lineup for ${presetBucket} challenges (saved to data/arena-preset.json)`}
                  className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-transparent"
                >
                  {presetSaved ? (
                    <>
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Saved
                    </>
                  ) : (
                    <>
                      <Save className="h-3 w-3" /> Save
                    </>
                  )}
                </button>
                <button
                  onClick={() => setSelected(new Set())}
                  className="rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-400 hover:bg-zinc-800"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* Selected chips. The star sets/unsets the focus model (video
                protagonist — first column, highlighted); the id part removes.
                Focus is a star toggle rather than double-click because the
                pill's single click already removes it — the first click of a
                double-click would delete the pill before dblclick fires. */}
            {selected.size > 0 && (
              <div className="flex flex-wrap gap-1.5 mb-3">
                {orderWithFocus(Array.from(selected), focusModel).map((id) => {
                  const isFocus = id === focusModel;
                  return (
                    <span
                      key={id}
                      className={`inline-flex items-center rounded-full border text-[11px] font-mono ${
                        isFocus
                          ? "border-amber-400/60 bg-amber-400/10 text-amber-200"
                          : "border-blue-500/40 bg-blue-500/10 text-blue-200"
                      }`}
                    >
                      <button
                        onClick={() => setFocusModel(isFocus ? null : id)}
                        title={
                          isFocus
                            ? "Unset focus — back to plain arena mode"
                            : "Focus this model — first column, highlighted (the video's protagonist)"
                        }
                        className={`py-0.5 pl-2 pr-1 ${
                          isFocus
                            ? "text-amber-300 hover:text-amber-100"
                            : "text-zinc-500 hover:text-amber-300"
                        }`}
                      >
                        <Star className={`h-3 w-3 ${isFocus ? "fill-current" : ""}`} />
                      </button>
                      <button
                        onClick={() => toggleModel(id)}
                        title="Click to remove"
                        className="py-0.5 pl-0.5 pr-2 hover:text-red-300"
                      >
                        {id} ×
                      </button>
                    </span>
                  );
                })}
              </div>
            )}

            <input
              type="text"
              value={modelQuery}
              onChange={(e) => setModelQuery(e.target.value)}
              placeholder={
                needsClip
                  ? `Filter ${clipKind === "audio" ? "audio" : "video"}-input models… e.g. "chinese", "> 200 days"`
                  : needsImage
                    ? `Filter image-input models… e.g. "chinese", "> 200 days"`
                    : `Filter models… e.g. "chinese", "> 200 days"`
              }
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none mb-2"
            />
            <div className="max-h-56 overflow-y-auto rounded-md border border-zinc-800 divide-y divide-zinc-800/60">
              {filteredModels.length === 0 && (
                <div className="p-3 text-xs text-zinc-500">
                  No models loaded. Run <code className="font-mono">pnpm db:sync-models</code> to
                  populate the catalog, or just keep the preset selected.
                </div>
              )}
              {filteredModels.slice(0, 200).map((m) => (
                <label
                  key={m.id}
                  className="flex items-center gap-2 px-2.5 py-1.5 text-xs hover:bg-zinc-800/50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(m.id)}
                    onChange={() => toggleModel(m.id)}
                    className="accent-blue-500"
                  />
                  <span className="font-mono text-zinc-300 truncate">{m.id}</span>
                  {m.group && <span className="ml-auto text-[10px] text-zinc-600">{m.group}</span>}
                </label>
              ))}
            </div>
          </section>
          </Zoomable>

          {/* Run */}
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-3">
            <h2 className="text-sm font-semibold">{needsInput ? 3 : 2} · Run</h2>
            <div className="flex gap-3">
              <label className="flex-1 text-xs text-zinc-400">
                Max tokens
                <input
                  type="number"
                  value={maxTokens}
                  min={MIN_MAX_TOKENS}
                  max={MAX_TOKENS_CEILING}
                  step={1000}
                  onChange={(e) => setMaxTokens(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-sm text-zinc-100"
                />
              </label>
              <label className="flex-1 text-xs text-zinc-400">
                Temperature
                <input
                  type="number"
                  value={temperature}
                  min={0}
                  max={2}
                  step={0.1}
                  onChange={(e) => setTemperature(Number(e.target.value))}
                  className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-sm text-zinc-100"
                />
              </label>
              <label className="flex-1 text-xs text-zinc-400">
                Effort
                <select
                  value={effort ?? ""}
                  onChange={(e) =>
                    setEffort(isReasoningEffort(e.target.value) ? e.target.value : null)
                  }
                  className="mt-1 w-full rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-sm text-zinc-100"
                >
                  <option value="">default</option>
                  {REASONING_EFFORTS.map((e) => (
                    <option key={e} value={e}>
                      {e}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {/* Where the budget came from, and how to change it for good.
                Reasoning tokens come out of this same allowance and are spent
                first, so a number that is merely "big enough for the answer" is
                not big enough — a truncated column is the most common way this
                screen produces a result that looks like a model failure and
                isn't. Editing the challenge is the durable fix; the field above
                is for this session. */}
            <p className="text-[11px] leading-snug text-zinc-500">
              {defaultMaxTokens != null ? (
                <>
                  This challenge asks for{" "}
                  <span className="text-zinc-300">{defaultMaxTokens.toLocaleString()}</span>.
                </>
              ) : (
                <>
                  No budget set on this challenge — using the{" "}
                  <span className="text-zinc-300">{DEFAULT_MAX_TOKENS.toLocaleString()}</span>{" "}
                  default.
                </>
              )}{" "}
              {effMaxTokens !== challengeBudget && (
                <>
                  Running at{" "}
                  <span className="text-amber-300">{effMaxTokens.toLocaleString()}</span> for
                  this session.{" "}
                  <button
                    type="button"
                    onClick={() => setMaxTokens(challengeBudget)}
                    className="text-blue-400 underline-offset-2 hover:underline"
                  >
                    reset
                  </button>
                  {". "}
                </>
              )}
              <Link
                href={`/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}/edit`}
                className="text-blue-400 hover:text-blue-300"
              >
                Set it on the challenge
              </Link>{" "}
              if answers get cut off — thinking is billed against this ceiling too.
            </p>
            {/* What the effort control is and isn't. Two things have to be true
                on screen before a round is run at a pinned rung: that it does
                not reach every model (a lineup is a mixed bag, and the server
                drops the field for models that don't take it), and that it does
                not make the survivors comparable — one vendor's "high" is not
                another's. Everything this says is checkable from the row above:
                the reach count comes from the catalog, not from a guess. */}
            <p className="text-[11px] leading-snug text-zinc-500">
              {effort === null ? (
                <>
                  Thinking effort:{" "}
                  <span className="text-zinc-300">each provider&apos;s own default</span> — no
                  reasoning field is sent.
                  {challengeEffort !== null && (
                    <>
                      {" "}
                      This challenge asks for{" "}
                      <span className="text-zinc-300">{challengeEffort}</span>;{" "}
                      <button
                        type="button"
                        onClick={() => setEffort(challengeEffort)}
                        className="text-blue-400 underline-offset-2 hover:underline"
                      >
                        restore
                      </button>
                      {"."}
                    </>
                  )}
                </>
              ) : (
                <>
                  Running every model at <span className="text-amber-300">{effort}</span>{" "}
                  {effortReach.reached === effortReach.total ? (
                    <>(all {effortReach.total} take an effort level)</>
                  ) : (
                    <>
                      (reaches {effortReach.reached} of {effortReach.total} — the rest don&apos;t
                      take one and run at their default)
                    </>
                  )}
                  .{" "}
                  {isExpensiveEffort(effort) && (
                    <span className="text-amber-400/90">
                      Thinking is billed against the same {effMaxTokens.toLocaleString()}-token
                      ceiling and spent first.{" "}
                    </span>
                  )}
                  {effort === "none" && (
                    <span className="text-amber-400/90">{NONE_WARNING} </span>
                  )}
                  {effort !== challengeEffort && (
                    <button
                      type="button"
                      onClick={() => setEffort(challengeEffort)}
                      className="text-blue-400 underline-offset-2 hover:underline"
                    >
                      reset
                    </button>
                  )}
                </>
              )}{" "}
              Rungs aren&apos;t a shared unit across vendors — this makes the round
              declarable, not fair.
            </p>
            <button
              onClick={runAll}
              disabled={running}
              className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
            >
              {running ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {uploadingFrame
                    ? "Uploading frame…"
                    : uploadingClip
                      ? `Uploading clip… ${Math.round(clipProgress * 100)}%`
                      : "Running…"}
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" /> Run on all {selected.size} model{selected.size === 1 ? "" : "s"}
                </>
              )}
            </button>
            {selected.size > 0 && (
              <p className="text-center text-[11px] text-zinc-500">
                {pricedCount > 0 ? (
                  <>
                    ≈ ${costCeiling < 0.1 ? costCeiling.toFixed(3) : costCeiling.toFixed(2)}{" "}
                    worst-case per fan-out (
                    {generatesVideo
                      ? `${VIDEO_DEFAULTS.duration} s clips at ${VIDEO_DEFAULTS.resolution}, ${VIDEO_DEFAULTS.aspectRatio}, audio ${VIDEO_DEFAULTS.generateAudio ? "on" : "off"} where it can be switched`
                      : `full ${effMaxTokens.toLocaleString()}-token answers`}
                    {takesPerModel > 1 && `, ${takesPerModel} takes per model`}
                    {unpricedCount > 0 &&
                      `; ${unpricedCount} model${unpricedCount === 1 ? "" : "s"} without pricing data`}
                    )
                  </>
                ) : (
                  <>
                    No pricing data for the selected models — run{" "}
                    <code className="font-mono">pnpm db:sync-models</code> for a cost estimate.
                  </>
                )}
              </p>
            )}
            {/* Models ticked after the round finished. Runs only those, into the
                same session, on the same input and the same challenge version —
                so the Round Review, the history screen and the compare gallery
                all treat them as part of the round they joined. See
                runAdditional() for why that matters more than it looks. */}
            {pendingIds.length > 0 && (
              <div className="space-y-1">
                <button
                  onClick={runAdditional}
                  disabled={running}
                  title="Run only the newly ticked models and add their columns to this round"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-sm font-medium text-emerald-200 hover:bg-emerald-500/20 disabled:opacity-50 transition-colors"
                >
                  <Plus className="h-4 w-4" /> Add {pendingIds.length} model
                  {pendingIds.length === 1 ? "" : "s"} to this round
                </button>
                <p className="text-center text-[11px] text-zinc-500">
                  Joins the round on screen — same {needsInput ? `${inputNoun}, same ` : ""}prompt,
                  one review over all of them.
                  {addCostCeiling > 0 && (
                    <>
                      {" "}
                      ≈ $
                      {addCostCeiling < 0.1
                        ? addCostCeiling.toFixed(3)
                        : addCostCeiling.toFixed(2)}{" "}
                      worst case.
                    </>
                  )}
                </p>
              </div>
            )}
            {failedCount > 0 && (
              <button
                onClick={retryFailed}
                disabled={running}
                className="w-full inline-flex items-center justify-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm font-medium text-amber-200 hover:bg-amber-500/20 disabled:opacity-50 transition-colors"
              >
                <RotateCcw className="h-4 w-4" /> Retry {failedCount} failed
              </button>
            )}
            {anyDone && (
              <Link
                href={
                  doneRunIds.length > 0
                    ? `/benchmarks/${benchmarkSlug}/compare?runs=${doneRunIds.join(",")}`
                    : `/benchmarks/${benchmarkSlug}/compare?challenge=${challengeSlug}`
                }
                className="block text-center text-xs text-blue-400 hover:text-blue-300"
              >
                Open these in the compare gallery →
              </Link>
            )}
          </section>

          {/* The round review — one strong model reads the whole board and says
              where to look. Sits above Publish deliberately: on stream you read
              it while deciding what's worth keeping.

              Reading sessionIdRef during render is safe *here* specifically: the
              panel only exists once a column has finished, and runAll assigns
              the session id before any run can complete. A fresh fan-out clears
              `results`, which unmounts this and remounts it against the new id —
              which is also what resets its one-auto-review-per-session guard. */}
          {doneRunIds.length > 0 && (
            <RoundReviewPanel
              challengeSlug={challengeSlug}
              challengeTitle={challengeTitle}
              arenaSessionId={sessionIdRef.current}
              doneCount={doneRunIds.length}
              allScored={allScored}
              running={running}
              autoReview={autoReview}
              judgeModel={judgeModel}
              judgeEffort={reviewReasoningEffort}
              judgeOptions={judgeCatalog}
              inputNoun={inputNoun}
            />
          )}

          {/* Publish curation for this fan-out. Only appears once something has
              finished — before that there's nothing to decide about. */}
          {doneRunIds.length > 0 && challengeKeepPrivate && (
            <section className="rounded-lg border border-amber-500/30 bg-zinc-900/50 p-4 space-y-1">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-amber-300">
                <Lock className="h-3.5 w-3.5" /> Kept private permanently
              </h2>
              <p className="text-[11px] text-zinc-500">
                Nothing in this challenge publishes, whatever a column is marked. The lock is on{" "}
                <code className="font-mono">/publish</code>.
              </p>
            </section>
          )}
          {doneRunIds.length > 0 && !challengeKeepPrivate && (
            <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Publish</h2>
                <span className="text-[11px] text-zinc-500">
                  {publicCount}/{doneRunIds.length} public
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => publishAll("public")}
                  disabled={publishBusy || publicCount === doneRunIds.length}
                  title="Mark every finished column for the public site"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
                >
                  <Globe className="h-3.5 w-3.5" /> Publish all
                </button>
                <button
                  onClick={() => publishAll("private")}
                  disabled={publishBusy || publicCount === 0}
                  title="Withhold every finished column from the public site"
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
                >
                  <Lock className="h-3.5 w-3.5" /> All private
                </button>
              </div>
              {/* The trap this whole panel exists to prevent: publishing runs
                  under a challenge the snapshot drops entirely. */}
              {challengeVis === "private" && (
                <p className="text-[11px] text-amber-400/90">
                  This challenge is private — its runs stay off the public site whatever they&apos;re
                  marked.{" "}
                  <button
                    onClick={() => setChallengeVisibility("public")}
                    disabled={publishBusy}
                    className="font-medium underline hover:text-amber-300 disabled:opacity-40"
                  >
                    Publish the challenge too
                  </button>
                </p>
              )}
              {publishError ? (
                <p className="text-[11px] text-red-400">{publishError}</p>
              ) : (
                <p className="text-[11px] text-zinc-600">
                  Marks rows only — nothing ships until{" "}
                  <code className="font-mono">pnpm db:publish-snapshot</code>. Per-column toggles
                  are in each header and the large view.
                </p>
              )}
            </section>
          )}
        </div>
        )}

        {/* ─── Right: frame + prompt + columns ─────────────────────────── */}
        <div className="min-w-0 space-y-4">
          {/* The exact input, shown once */}
          <Zoomable label="The exact input every model receives">
          <section className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-4">
            <h2 className="text-sm font-semibold mb-3">
              The exact input every model receives{" "}
              <span className="font-mono text-xs text-zinc-500">v{versionLabel}</span>
            </h2>
            <div className={needsInput ? "grid grid-cols-1 md:grid-cols-2 gap-4" : ""}>
              {/* Prompt-only challenges have no media cell — the locked prompt
                  takes the full panel width. */}
              {needsClip && (
              <div>
                <div className="text-xs uppercase text-zinc-500 mb-1">
                  Clip{clipSeconds != null && ` · ${formatClipDuration(clipSeconds)}`}
                </div>
                {clipUrl ? (
                  clipKind === "audio" ? (
                    <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-md border border-zinc-800 bg-black/40 p-4">
                      <Music className="h-8 w-8 text-blue-400" />
                      <audio src={clipUrl} controls className="w-full" />
                    </div>
                  ) : (
                    <video
                      src={clipUrl}
                      controls
                      className="w-full rounded-md border border-zinc-800 bg-black"
                    />
                  )
                ) : (
                  <div className="flex aspect-video items-center justify-center rounded-md border border-dashed border-zinc-700 text-xs text-zinc-600">
                    No clip loaded yet
                  </div>
                )}
              </div>
              )}
              {needsImage && (
              <div>
                <div className="text-xs uppercase text-zinc-500 mb-1">
                  {inputMode === "video" ? "Frame" : "Image"}
                </div>
                {frameUrl ? (
                  <button
                    type="button"
                    onClick={() => setLightboxUrl(frameUrl)}
                    title={`Click to enlarge the ${inputNoun}`}
                    className="block w-full cursor-zoom-in"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={frameUrl}
                      alt={`Input ${inputNoun}`}
                      className="w-full rounded-md border border-zinc-800 transition hover:border-zinc-600"
                    />
                  </button>
                ) : (
                  <div className="flex aspect-video items-center justify-center rounded-md border border-dashed border-zinc-700 text-xs text-zinc-600">
                    No {inputNoun} {inputMode === "video" ? "grabbed" : "loaded"} yet
                  </div>
                )}
              </div>
              )}
              <div>
                <div className="text-xs uppercase text-zinc-500 mb-1">Prompt (locked)</div>
                <div className="rounded-md border border-zinc-800 bg-zinc-950/50 p-3 text-sm text-zinc-300 max-h-72 overflow-y-auto">
                  {openingPrompt ? (
                    <Markdown>{openingPrompt}</Markdown>
                  ) : (
                    <span className="text-zinc-600">
                      This challenge has no opening prompt — add one on the challenge edit page.
                    </span>
                  )}
                </div>
              </div>
            </div>
          </section>
          </Zoomable>

          {/* Result columns */}
          {resultIds.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
              {prevBatch ? (
                <div className="space-y-2 text-sm">
                  <p>
                    New {inputNoun} — cleared {prevBatch.count} result
                    {prevBatch.count === 1 ? "" : "s"} from the previous {inputNoun}
                    {prevBatch.runIds.length > 0 &&
                      " (every finished column was already saved as a run)"}
                    .
                  </p>
                  {prevBatch.runIds.length > 0 && (
                    <Link
                      href={`/benchmarks/${benchmarkSlug}/compare?runs=${prevBatch.runIds.join(",")}`}
                      className="inline-block text-blue-400 hover:text-blue-300"
                    >
                      Open the previous batch in the compare gallery →
                    </Link>
                  )}
                </div>
              ) : readOnly ? (
                // Only reachable by a `?models=` pick that names no model in
                // this round; the pager above lists the ones that are.
                <>None of the picked models answered in this round. Pick from the models listed above.</>
              ) : (
                <>Results will stream in here, one column per model.</>
              )}
            </div>
          ) : (
            // Column count follows the *container's* width, not the viewport's.
            // A viewport breakpoint lies here: the 420px config rail is present
            // above `lg` and gone below it, so the same 1100px window gives the
            // results either ~640px or the lot. Hard-coding three columns meant
            // three 200px slivers on a narrow window — which is what this looked
            // like on stream. Capped at the result count so one model never
            // renders as half a row.
            //
            // Two is the ceiling, and the arithmetic is why: the page is
            // `max-w-[1600px]`, the rail and the gap take 444px of it, so this
            // container never exceeds ~1090px. Three columns out of that is
            // three 340px slivers, each holding a model name, a token row and a
            // wrapped answer — unreadable on camera, which is the only place
            // these get read. Three did appear before, on a 1576px window: an
            // answer with a fenced page in it blew the right-hand track past its
            // 1fr share, and the container query faithfully measured the wrong
            // width. That track is `min-w-0` now, so the measurement is honest.
            <div className="@container">
              <div
                className={`grid gap-4 ${
                  resultIds.length >= 2 ? "grid-cols-1 @3xl:grid-cols-2" : "grid-cols-1"
                } ${
                  // Read-only has no rail, so the container is the whole page
                  // width and a third column is ~420px, not the 340px sliver
                  // described above.
                  readOnly && resultIds.length >= 3 ? "@7xl:grid-cols-3" : ""
                }`}
              >
                {resultIds.map((id) => (
                  // The wrapper carries the id the pager's "Jump to" scrolls to;
                  // scroll-mt clears the sticky nav and pager.
                  <div key={id} id={columnDomId(id)} className="min-w-0 scroll-mt-48 rounded-xl">
                    <ResultColumn
                      model={id}
                      challengeSlug={challengeSlug}
                      result={results.get(id)!}
                      runningNote={generatesVideo ? "rendering the clip — 30 s to a few minutes…" : undefined}
                      isFocus={id === focusModel}
                      onToggleFocus={() => setFocusModel((prev) => (prev === id ? null : id))}
                      runHref={
                        results.get(id)!.runId
                          ? `/benchmarks/${benchmarkSlug}/runs/${results.get(id)!.runId}`
                          : undefined
                      }
                      onExpand={() => setLargeResult(id)}
                      onOpenImage={setLightboxUrl}
                      onSetVisibility={(v) => setRunsVisibility([id], v)}
                      onRerun={() => rerunOne(id)}
                      onScore={(payload) => scoreResult(id, payload)}
                      readOnly={readOnly}
                      takesHref={
                        !readOnly && results.get(id)!.runId && samplerTakes && samplerTakes > 1
                          ? `/benchmarks/${benchmarkSlug}/challenges/${challengeSlug}/takes?run=${results.get(id)!.runId}`
                          : undefined
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {!readOnly && (
      <ModelBrowserModal
        open={browserOpen}
        onClose={() => setBrowserOpen(false)}
        catalogQuery={catalogQuery}
        bucket={presetBucket}
        selected={selected}
        onToggle={toggleModel}
        onSetSelected={(ids) => setSelected(new Set(ids))}
        presetLineup={preset}
      />
      )}

      {largeResult && results.get(largeResult) && (
        <LargeResultModal
          // Remount per model so the rating bar / info card never carry another
          // column's draft note or slider position.
          key={largeResult}
          model={largeResult}
          challengeSlug={challengeSlug}
          result={results.get(largeResult)!}
          isFocus={largeResult === focusModel}
          frameUrl={frameUrl}
          // The clip the fan-out actually sent — pinned in the modal so a claim
          // about the video can be checked against the video without closing it.
          clip={
            needsClip && clipUrl
              ? { url: clipUrl, kind: clipKind ?? "video", seconds: clipSeconds }
              : null
          }
          // Null when the model isn't in this challenge's catalog (retired, or a
          // restored session run on a model the picker no longer offers).
          modelInfo={models.find((m) => m.id === largeResult) ?? null}
          scoringMethod={scoringMethod}
          bigRating={bigRating}
          onToggleBigRating={() => setBigRating((v) => !v)}
          onScore={(payload) => scoreResult(largeResult, payload)}
          onSetVisibility={(v) => setRunsVisibility([largeResult], v)}
          onClose={() => setLargeResult(null)}
          readOnly={readOnly}
        />
      )}

      {lightboxUrl && (
        // Keyed by url so a different image always opens fitted, never inheriting
        // the previous one's pan/zoom.
        <ImageLightbox key={lightboxUrl} src={lightboxUrl} onClose={() => setLightboxUrl(null)} />
      )}
    </div>
  );
}

// Lightbox zoom limits. `scale` is measured against the *fit* size the image
// opens at, not its own pixels — 1 is always "the whole image on screen". The
// ceiling is generous on purpose: the point is pixel-peeping a generated image
// (hands, text, badges) well past its native resolution.
const LIGHTBOX_MAX_SCALE = 16;
const LIGHTBOX_ZOOM_STEP = 1.4; // per button press / keyboard nudge

type LightboxView = { scale: number; x: number; y: number };
const FIT_VIEW: LightboxView = { scale: 1, x: 0, y: 0 };

const clampNum = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

// Full-screen look at a single image, with pan/zoom. Opens fitted (up to 90% of
// the viewport in each axis, aspect preserved); from there scroll zooms at the
// cursor, dragging pans, and double-click toggles between fit and 1:1. Backdrop
// click, the ✕, or Esc dismiss it. Used both to hold the grabbed frame up to the
// audience and to inspect a generated image without leaving the arena.
function ImageLightbox({ src, onClose }: { src: string; onClose: () => void }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [view, setView] = useState<LightboxView>(FIT_VIEW);
  // Rendered (fit) size and intrinsic size of the image. Both matter: the fit
  // size bounds panning, and the ratio between them turns `scale` into the
  // honest "% of the image's own pixels" readout.
  const [fitSize, setFitSize] = useState({ w: 0, h: 0 });
  const [natural, setNatural] = useState({ w: 0, h: 0 });
  const dragRef = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  // Set once a drag actually moves, so releasing a pan over the backdrop isn't
  // mistaken for the "click outside to close" click.
  const draggedRef = useRef(false);

  // Panning is bounded by how much of the image hangs off-screen: at fit there
  // is nothing to pan, and the image can never be dragged out of the viewport.
  const clampView = useCallback(
    (v: LightboxView): LightboxView => {
      const scale = clampNum(v.scale, 1, LIGHTBOX_MAX_SCALE);
      const box = wrapRef.current?.getBoundingClientRect();
      if (!box || !fitSize.w) return { scale, x: 0, y: 0 };
      const maxX = Math.max(0, (fitSize.w * scale - box.width) / 2);
      const maxY = Math.max(0, (fitSize.h * scale - box.height) / 2);
      return { scale, x: clampNum(v.x, -maxX, maxX), y: clampNum(v.y, -maxY, maxY) };
    },
    [fitSize]
  );

  // Zoom while keeping the point under the cursor pinned. With a centred
  // transform-origin, a point p of the image sits at m = t + s·p (m measured
  // from the container centre), so holding p fixed as s changes gives
  // t' = m − (s'/s)·(m − t). Without a point it zooms about the centre.
  const zoom = useCallback(
    (next: (s: number) => number, at?: { x: number; y: number }) => {
      setView((v) => {
        const scale = clampNum(next(v.scale), 1, LIGHTBOX_MAX_SCALE);
        const box = wrapRef.current?.getBoundingClientRect();
        const mx = at && box ? at.x - (box.left + box.width / 2) : 0;
        const my = at && box ? at.y - (box.top + box.height / 2) : 0;
        const k = scale / v.scale;
        return clampView({ scale, x: mx - k * (mx - v.x), y: my - k * (my - v.y) });
      });
    },
    [clampView]
  );

  // Esc closes, +/− zoom, 0 refits. Digits other than 0 are deliberately left
  // alone: the large result view binds 1–6 to score labels.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoom((s) => s * LIGHTBOX_ZOOM_STEP);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoom((s) => s / LIGHTBOX_ZOOM_STEP);
      } else if (e.key === "0") {
        e.preventDefault();
        setView(FIT_VIEW);
      }
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, zoom]);

  // Wheel zooms at the cursor. Registered natively rather than via onWheel
  // because React's wheel listener is passive, and preventDefault is what stops
  // ctrl+wheel from zooming the whole browser window mid-recording.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Exponential so every notch is the same proportional step and trackpad
      // deltas stay smooth.
      zoom((s) => s * Math.exp(-e.deltaY * 0.002), { x: e.clientX, y: e.clientY });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoom]);

  // (A different image never reuses this state: the call site keys the lightbox
  // on the url, so switching images remounts it at fit.)

  // Resizing changes the fit size, which every clamp is derived from; remeasure
  // and drop back to fit rather than trying to preserve a now-wrong offset.
  useEffect(() => {
    const onResize = () => {
      const el = imgRef.current;
      if (el) setFitSize({ w: el.offsetWidth, h: el.offsetHeight });
      setView(FIT_VIEW);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Scale at which one image pixel covers one screen pixel. >1 means the fit
  // view is already downscaling — i.e. there is detail to go and find.
  const nativeScale = fitSize.w > 0 && natural.w > 0 ? natural.w / fitSize.w : 1;
  const zoomed = view.scale > 1.001;
  const canPeep = nativeScale > 1.001;

  function onPointerDown(e: React.PointerEvent) {
    draggedRef.current = false;
    // Never start a pan on the controls: capturing the pointer here would
    // retarget the click away from the button that was pressed.
    if ((e.target as HTMLElement).closest("button")) return;
    if (!zoomed) return;
    dragRef.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
    setDragging(true);
    wrapRef.current?.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.px;
    const dy = e.clientY - d.py;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) draggedRef.current = true;
    setView((v) => clampView({ ...v, x: d.x + dx, y: d.y + dy }));
  }

  function endDrag(e: React.PointerEvent) {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    wrapRef.current?.releasePointerCapture(e.pointerId);
  }

  return (
    <div
      ref={wrapRef}
      className={`fixed inset-0 z-[60] flex touch-none select-none items-center justify-center overflow-hidden bg-black/90 p-4 ${
        zoomed ? (dragging ? "cursor-grabbing" : "cursor-grab") : ""
      }`}
      onClick={() => {
        if (!draggedRef.current) onClose();
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {/* Zoom controls. Everything here is also on the mouse/keyboard, but on
          camera a visible control tells the audience what's happening. */}
      <div
        className="absolute left-4 top-4 z-10 flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900/80 p-1 text-zinc-300 backdrop-blur"
        onClick={(e) => e.stopPropagation()}
      >
        <LightboxButton
          onClick={() => zoom((s) => s / LIGHTBOX_ZOOM_STEP)}
          disabled={!zoomed}
          title="Zoom out  (−)"
        >
          <ZoomOut className="h-4 w-4" />
        </LightboxButton>
        <span
          className="w-14 text-center font-mono text-xs text-zinc-400"
          title="Size relative to the image's own pixels (100% = one image pixel per screen pixel)"
        >
          {Math.round((view.scale / nativeScale) * 100)}%
        </span>
        <LightboxButton onClick={() => zoom((s) => s * LIGHTBOX_ZOOM_STEP)} title="Zoom in  (+)">
          <ZoomIn className="h-4 w-4" />
        </LightboxButton>
        <LightboxButton
          onClick={() => zoom(() => nativeScale)}
          disabled={!canPeep}
          title={
            canPeep
              ? "Actual pixels (double-click the image)"
              : "The fit view already shows every pixel — this image is smaller than the screen"
          }
        >
          <span className="px-0.5 text-xs font-semibold">1:1</span>
        </LightboxButton>
        <LightboxButton onClick={() => setView(FIT_VIEW)} disabled={!zoomed} title="Fit to screen  (0)">
          <span className="px-0.5 text-xs font-semibold">Fit</span>
        </LightboxButton>
      </div>

      <button
        onClick={onClose}
        className="absolute right-4 top-4 z-10 rounded-md border border-zinc-700 bg-zinc-900/80 p-2 text-zinc-300 hover:bg-zinc-800 hover:text-white"
        aria-label="Close"
      >
        <X className="h-6 w-6" />
      </button>

      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        ref={imgRef}
        src={src}
        alt="Enlarged image"
        draggable={false}
        onLoad={(e) => {
          const el = e.currentTarget;
          setNatural({ w: el.naturalWidth, h: el.naturalHeight });
          setFitSize({ w: el.offsetWidth, h: el.offsetHeight });
          setView(FIT_VIEW);
        }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => {
          e.stopPropagation();
          // Fit ⇄ actual pixels. On an image smaller than the screen there are
          // no extra pixels to reveal, so fall back to a plain 2× look.
          zoom((s) => (s > 1.001 ? 1 : Math.max(nativeScale, 2)), { x: e.clientX, y: e.clientY });
        }}
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
          // Past ~1.5× native, smoothing invents detail that isn't in the file —
          // show the real pixels instead, which is the whole point of peeping.
          imageRendering: view.scale > nativeScale * 1.5 ? "pixelated" : "auto",
        }}
        // The rounded corner is scaled by the transform too, so it turns into a
        // huge bite out of the image once zoomed in.
        className={`max-h-[90vh] max-w-[90vw] object-contain shadow-2xl will-change-transform ${
          zoomed ? "" : "rounded-lg"
        }`}
      />

      <div className="pointer-events-none absolute bottom-4 left-0 right-0 text-center text-[11px] text-zinc-500">
        scroll to zoom · drag to pan · double-click for {canPeep ? "1:1" : "2×"} · Esc to close
        {natural.w > 0 && (
          <span className="ml-2 font-mono text-zinc-600">
            {natural.w} × {natural.h}
          </span>
        )}
      </div>
    </div>
  );
}

function LightboxButton({
  onClick,
  title,
  disabled = false,
  children,
}: {
  onClick: () => void;
  title: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="inline-flex h-7 min-w-7 items-center justify-center rounded px-1 text-zinc-300 hover:bg-zinc-800 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function FrameStepButton({
  onClick,
  title,
  children,
}: {
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="inline-flex items-center gap-0.5 rounded-md border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
    >
      {children}
    </button>
  );
}

function TokenPill({
  label,
  value,
  accent = "zinc",
}: {
  label: string;
  value: number;
  accent?: "zinc" | "violet" | "sky";
}) {
  const colors = {
    zinc: "border-zinc-700 bg-zinc-800/60 text-zinc-400",
    violet: "border-violet-500/40 bg-violet-500/10 text-violet-300",
    sky: "border-sky-500/40 bg-sky-500/10 text-sky-300",
  }[accent];
  return (
    <span className={`rounded border px-1.5 py-0.5 font-mono ${colors}`}>
      {value.toLocaleString()} {label}
    </span>
  );
}

// Mark one column for the public site (or take it back) in place. Owns its
// busy/error state so a failure surfaces on the control that was clicked; the
// parent just supplies the async setter. `sm` is the icon-only form for a
// column header, `md` the labelled pill for the large view's header.
function PublishToggle({
  visibility,
  onSet,
  size = "sm",
}: {
  visibility: Visibility;
  onSet: (v: Visibility) => Promise<void>;
  size?: "sm" | "md";
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isPublic = visibility === "public";

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await onSet(isPublic ? "private" : "public");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setBusy(false);
    }
  }

  const title =
    error ??
    (isPublic
      ? "Marked for the public site — click to withhold it. (Nothing ships until the next pnpm db:publish-snapshot.)"
      : "Private — click to mark it for the public site. (Nothing ships until the next pnpm db:publish-snapshot.)");
  const icon = busy ? (
    <Loader2 className="h-4 w-4 animate-spin" />
  ) : isPublic ? (
    <Globe className="h-4 w-4" />
  ) : (
    <Lock className="h-4 w-4" />
  );

  if (size === "sm") {
    return (
      <button
        onClick={toggle}
        disabled={busy}
        title={title}
        aria-label={isPublic ? "Make this run private" : "Publish this run"}
        className={`rounded p-1 disabled:opacity-50 ${
          error
            ? "text-red-400 hover:bg-red-500/10"
            : isPublic
              ? "text-emerald-400 hover:bg-emerald-500/10"
              : "text-zinc-600 hover:bg-zinc-800 hover:text-zinc-300"
        }`}
      >
        {icon}
      </button>
    );
  }

  return (
    <button
      onClick={toggle}
      disabled={busy}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium disabled:opacity-50 ${
        error
          ? "border-red-500/40 bg-red-500/10 text-red-300"
          : isPublic
            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
            : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {icon}
      {error ? "couldn’t save" : isPublic ? "public" : "private"}
    </button>
  );
}

function ResultColumn({
  model,
  challengeSlug,
  result,
  runningNote,
  isFocus,
  onToggleFocus,
  runHref,
  onExpand,
  onOpenImage,
  onSetVisibility,
  onRerun,
  takesHref,
  onScore,
  readOnly = false,
}: {
  model: string;
  /** Names saved pages, so a folder of them says which challenge they answered. */
  challengeSlug: string;
  result: RunResult;
  /** What a running column says instead of "thinking…" (a video is rendering, not thinking). */
  runningNote?: string;
  isFocus: boolean;
  onToggleFocus: () => void;
  runHref?: string;
  onExpand: () => void;
  onOpenImage: (url: string) => void;
  onSetVisibility: (v: Visibility) => Promise<void>;
  /** Run this one model again into the same round — see rerunOne. */
  onRerun: () => void;
  /** Sampler challenges: this run's side-by-side Takes page. */
  takesHref?: string;
  /** Saves a grade picked in the grade window (a hand grade). */
  onScore: (payload: { finalScore: number | null; scoreLabel: string | null; scoreNotes?: string | null }) => Promise<void>;
  /** Public view: no publish toggle, rerun, regrade or OpenRouter activity link. */
  readOnly?: boolean;
}) {
  const canExpand = result.status === "done";
  // Memoized because every column re-renders whenever any other column patches
  // (they share one `results` Map), and this parses the whole answer.
  const textSections = useMemo(() => splitVerdictSections(result.text ?? ""), [result.text]);
  const json = useJsonView(result.text);
  const empty = result.status === "done" ? emptyAnswerNote(result, readOnly) : null;

  // Long answers are cut off at ANSWER_CLAMP with a "More" that opens the large
  // view, rather than given their own scrollbar.
  //
  // The scrollbar was the actual problem on stream: six columns of it, inside a
  // page that also scrolls, means nothing on screen tells you how much answer
  // is left, and a viewer watching a compressed video feed cannot see a 6px
  // thumb anyway. A hard cut with a fade says "there is more" in a way that
  // reads at broadcast resolution — and the more is one click away in a view
  // built to be read out loud. Short answers are never clamped, so a one-line
  // verdict still shows whole with no furniture around it.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [clipped, setClipped] = useState(false);
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    // +8px of slack: sub-pixel line heights make scrollHeight exceed
    // clientHeight by a hair on answers that actually fit, which would put a
    // "More" button under a paragraph with nothing behind it.
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 8);
    measure();
    // Re-measure on width changes — the column is now responsive, so the same
    // answer wraps to a different number of lines at different container sizes.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
    // json.on is a dependency because switching to formatted JSON changes the
    // rendered height by a lot — a one-line answer becomes fifty.
  }, [result.text, result.status, textSections, json.on]);

  return (
    <div
      className={`rounded-lg border bg-zinc-900/50 overflow-hidden flex flex-col ${
        isFocus ? "border-amber-400/60 ring-1 ring-amber-400/25" : "border-zinc-800"
      }`}
    >
      {/* Double-click the header to focus/unfocus this model (chip star does
          the same). Clicks that land on the header's buttons/links are ignored
          so double-clicking "expand" or "saved ✓" doesn't also toggle focus. */}
      <div
        className="border-b border-zinc-800 bg-zinc-900 p-3"
        title="Double-click to focus/unfocus this model"
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("button, a")) return;
          onToggleFocus();
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-1">
          <div className="flex min-w-0 items-center gap-2">
            <ModelBadge model={model} />
            {isFocus && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                <Star className="h-3 w-3 fill-current" /> focus
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {result.status === "running" && (
              <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
            )}
            {result.status === "done" && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
            {result.status === "error" && <AlertTriangle className="h-4 w-4 text-red-500" />}
            {/* Only when the answer is JSON — a formatting control on a prose
                answer would be furniture on every other challenge. */}
            <JsonToggle view={json} />
            {/* The whole answer, verbatim, on one click — reaching for it by
                hand means dragging a selection across a masked, clamped box.
                Deliberately the raw text and not what the pane happens to be
                showing: the formatted-JSON view is a reading aid, the answer as
                sent is the evidence. Admin-only (see CopyButton). */}
            {result.status === "done" && result.text && <CopyButton text={result.text} />}
            {/* Publish toggle. A single icon button beside "expand" — unlike
                rating (six labels + a note field, which is why that stayed in
                the large view), this is one glanceable bit of state, and the
                header's double-click-to-focus gesture already ignores clicks
                that land on a button. */}
            {!readOnly && result.runId && result.status === "done" && (
              <PublishToggle visibility={result.visibility ?? "private"} onSet={onSetVisibility} />
            )}
            {/* Re-run just this model. Offered on finished columns too, not only
                failed ones: an empty or fumbled answer is exactly the column you
                want back, and before this the only remedy was re-running the
                whole lineup. */}
            {!readOnly && result.status !== "running" && (
              <button
                onClick={onRerun}
                title="Run this model again — replaces this column in the same round"
                className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            {canExpand && (
              <button
                onClick={onExpand}
                title="View large"
                className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
        {result.status === "done" && (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-zinc-500">
              {/* Rated in the large view (Maximize2 → rating bar). Shown here so
                  you can see at a glance which columns still need a verdict. */}
              {result.score != null && (
                <GradePill
                  score={result.score}
                  label={result.scoreLabel}
                  notes={result.scoreNotes}
                  runId={result.runId}
                  model={model}
                  size="sm"
                  onRegrade={readOnly ? undefined : onScore}
                />
              )}
              {result.durationMs != null && <span>{(result.durationMs / 1000).toFixed(1)}s</span>}
              {typeof result.costUsd === "number" && (
                <span className="text-emerald-400/90">${result.costUsd.toFixed(4)}</span>
              )}
              {result.provider && <span>via {result.provider}</span>}
              {/* Only shown when an effort was actually sent. The absence is not
                  a missing fact — it is the ordinary case (the provider's own
                  default), and a "default" chip on eight of nine columns would
                  spend the eye's attention on the thing that didn't happen. The
                  run detail page states it either way, where there is room. */}
              {isReasoningEffort(result.reasoningEffort) && (
                <span
                  className="text-violet-300/90"
                  title={`Sent reasoning.effort = "${result.reasoningEffort}". Effort rungs are not comparable across vendors.`}
                >
                  effort {result.reasoningEffort}
                </span>
              )}
              {/* Names the ceiling it hit, because the fix is a number: without
                  it "truncated" leaves the operator guessing which of the places
                  that set the budget was in force. */}
              {result.finishReason === "length" && (
                <span
                  className="text-amber-400"
                  title={
                    readOnly
                      ? result.maxTokensUsed
                        ? `Stopped at the ${result.maxTokensUsed.toLocaleString()}-token output ceiling`
                        : "Stopped at the output ceiling"
                      : result.maxTokensUsed
                        ? `Stopped at the ${result.maxTokensUsed.toLocaleString()}-token ceiling — raise Max tokens (or the challenge's budget) and run again`
                        : "Stopped at the output ceiling — raise Max tokens and run again"
                  }
                >
                  ⚠ cut off{result.maxTokensUsed ? ` at ${result.maxTokensUsed.toLocaleString()}` : ""}
                </span>
              )}
              {runHref && (
                <Link
                  href={runHref}
                  title={
                    readOnly
                      ? "Open the run page: the full answer, its tokens and its cost"
                      : "This result is already persisted — opens the run detail page"
                  }
                  className="text-emerald-500/90 hover:text-emerald-400"
                >
                  {readOnly ? "run page" : "saved ✓"}
                </Link>
              )}
              {result.takes && (
                <span
                  className={result.takes.error ? "text-amber-400" : "text-sky-300"}
                  title={
                    result.takes.error ??
                    "Independent takes of the same prompt. This column shows take 1."
                  }
                >
                  {result.takes.pending
                    ? `take 1 of ${result.takes.total} · drawing ${result.takes.total - result.takes.have} more…`
                    : `${result.takes.have}/${result.takes.total} takes${result.takes.error ? " ⚠" : ""}`}
                </span>
              )}
              {takesHref && result.takes && !result.takes.pending && (
                <Link href={takesHref} className="text-sky-400 hover:text-sky-300">
                  compare takes →
                </Link>
              )}
              {/* Opens the operator's own OpenRouter activity log; nothing a
                  visitor can follow. */}
              {!readOnly && result.openrouterId && (
                <a
                  href="https://openrouter.ai/activity"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-blue-400 hover:text-blue-300"
                  title={`generation ${result.openrouterId}`}
                >
                  verify <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>
            {result.usage && (
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                <TokenPill label="in" value={result.usage.inputTokens} />
                <TokenPill label="out" value={result.usage.outputTokens} />
                {result.usage.reasoningTokens > 0 && (
                  <TokenPill label="reasoning" value={result.usage.reasoningTokens} accent="violet" />
                )}
                {result.usage.cachedInputTokens > 0 && (
                  <TokenPill label="cached" value={result.usage.cachedInputTokens} accent="sky" />
                )}
                <TokenPill label="total" value={result.usage.totalTokens} accent="zinc" />
              </div>
            )}
          </>
        )}
        {result.resolved && result.resolved !== model && (
          <div className="text-[10px] text-zinc-600 font-mono mt-0.5">→ {result.resolved}</div>
        )}
      </div>

      <div className="p-3 flex-1 min-h-[120px]">
        {result.status === "running" && (
          <div className="flex h-full items-center justify-center px-3 text-center text-xs text-zinc-600">
            {result.queuedNote ?? runningNote ?? "thinking…"}
          </div>
        )}
        {result.status === "error" && (
          <div className="space-y-1.5">
            <div className="text-xs text-red-300 whitespace-pre-wrap">{result.error}</div>
            {result.errorProvider && (
              <div className="text-[10px] text-zinc-500">rejected by {result.errorProvider}</div>
            )}
            {/* The raw upstream text, in full and unedited — including the
                attempts OpenRouter made before this one, which is often where
                the real story is (rate-limited on one endpoint, then rejected
                by the fallback for a different reason entirely). Scrolls rather
                than truncates: a message this app decided to shorten is a
                message someone has to go find in the server log. */}
            {result.errorDetail && result.errorDetail !== result.error && (
              <div className="relative rounded bg-zinc-950/60 border border-zinc-800">
                <div className="absolute right-1 top-1">
                  <CopyButton text={result.errorDetail} title="Copy the full error" />
                </div>
                <div className="max-h-64 overflow-auto p-1.5 pr-7 font-mono text-[10px] text-zinc-400 whitespace-pre-wrap break-words select-text">
                  {result.errorDetail}
                </div>
              </div>
            )}
            {/* A failure can still have thinking on record: an image run that
                stopped at its ceiling before drawing anything. */}
            <ReasoningPanel
              text={result.reasoningText}
              chars={result.reasoningChars}
              runId={result.runId}
              size="sm"
              tone="survived"
            />
          </div>
        )}
        {result.status === "done" && (
          <div className="space-y-2">
            {/* Generated media first — for an image challenge it IS the answer,
                and it should be the thing on screen when reading to camera.
                Clicking an image opens the full-screen lightbox rather than the
                large-answer modal, which would only shrink it again. */}
            {result.images?.map((url, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={url}
                src={url}
                alt={`${model} — generated image ${i + 1}`}
                onClick={() => onOpenImage(url)}
                className="w-full cursor-zoom-in rounded border border-zinc-800 bg-zinc-950"
              />
            ))}
            {/* Muted autoplay loop, so a row of clips plays side by side on
                camera; controls bring the sound back for the ones that have it. */}
            {result.videos?.map((url, i) => (
              <video
                key={url}
                src={url}
                controls
                loop
                muted
                autoPlay
                playsInline
                aria-label={`${model} — video ${i + 1}`}
                className="w-full rounded border border-zinc-800 bg-zinc-950"
              />
            ))}
            {result.audio?.map((url, i) => (
              <audio key={url} src={url} controls className="w-full" aria-label={`${model} — audio ${i + 1}`} />
            ))}
            {/* A returned page renders live, above its own write-up — on a code
                challenge the file IS the answer, the same way an image is on an
                image challenge. PagePreview keeps the same sandbox and adds the
                Open / Save / Copy strip: a 16rem frame is for comparing six of
                them, not for watching one run. */}
            {result.pages?.map((html, i) => (
              <PagePreview
                key={i}
                html={html}
                title={`${model} — page ${i + 1}`}
                challengeSlug={challengeSlug}
                model={model}
                index={i + 1}
              />
            ))}
            {/* No answer text: say which of the four possible reasons it was,
                and show the thinking if any survived. This replaced a flat
                "(no text returned)" that made a budget we set look like three
                models producing nothing. */}
            {empty && (
              <div className="space-y-2">
                <div className="rounded border border-amber-900/50 bg-amber-950/20 p-2">
                  <p className="text-[11px] font-medium leading-snug text-amber-300">
                    {empty.headline}
                  </p>
                  <p className="mt-1 text-[10px] leading-snug text-amber-400/70">{empty.detail}</p>
                </div>
                <ReasoningPanel
                  text={result.reasoningText}
                  chars={result.reasoningChars}
                  runId={result.runId}
                  size="sm"
                  tone="survived"
                />
              </div>
            )}
            {result.text && (
              <div>
                <div
                  ref={bodyRef}
                  onClick={onExpand}
                  title="Click to view large"
                  // `overflow-hidden`, never `overflow-y-auto` — the whole
                  // point is that this box does not scroll. The cap stays on
                  // whether or not it bites, because it is what `clipped`
                  // measures against. The mask fades the text itself rather
                  // than laying a gradient over it, so it works regardless of
                  // what colour the card is sitting on.
                  className={`w-full max-h-[22rem] cursor-zoom-in overflow-hidden text-left text-[15px] leading-relaxed text-zinc-200 ${
                    clipped
                      ? "[mask-image:linear-gradient(to_bottom,black_calc(100%-3.5rem),transparent)]"
                      : ""
                  }`}
                >
                  {/* A prompt that asked for headed sections ("## Visuals" /
                      "## Audio") renders as labelled panes, so the same heading
                      lines up across columns and can be compared at a glance.
                      JSON gets the formatter. Everything else renders as before,
                      and all three are clamped by the same box — see `clipped`. */}
                  {json.on ? (
                    <JsonBlock view={json} size="sm" />
                  ) : textSections ? (
                    <VerdictPanes sections={textSections} size="sm" />
                  ) : (
                    <Markdown>{result.text}</Markdown>
                  )}
                </div>
                {clipped && (
                  <button
                    onClick={onExpand}
                    className="mt-1 flex w-full items-center justify-center gap-1.5 rounded border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    More <Maximize2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
            {/* A column that answered can still show its working. Collapsed,
                and the text is not in the page until you open it — see
                ReasoningPanel. `empty` has its own copy above with the
                "survived" framing, so this is the other branch, not a second
                panel on the same column. */}
            {!empty && (
              <ReasoningPanel
                text={result.reasoningText}
                chars={result.reasoningChars}
                runId={result.runId}
                size="sm"
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── JSON answers ───────────────────────────────────────────────────────────
//
// A challenge whose output contract is JSON (translate-video-titles and everything like it)
// comes back as one enormous line. Read off a stream that is unusable: you cannot
// count rows, you cannot see the shape, and "is row 26 there?" takes a text
// editor. So an answer that *is* JSON is pretty-printed by default, with the
// verbatim text one click away — because the verbatim form is the evidence, and on
// these challenges the envelope is scored (a fence, or a line of prose before the
// brace, is a failure of the instruction).
//
// The repair path matters as much as the formatting: a truncated answer still
// parses after bracket-closing, so a column cut off at row 43 can still be read,
// row-counted and scored. It says so when that happened — see jsonSalvage.

/** Shared state for "show this answer as formatted JSON?". */
function useJsonView(text: string | undefined) {
  const parsed = useMemo(() => (text ? formatJsonText(text) : null), [text]);
  // Null means "nobody has chosen" — the default is then derived from the answer
  // on every render, which it has to be: a live column mounts empty and its text
  // arrives later, so a default frozen in a useState initialiser would be
  // computed against no answer and every fresh fan-out would show raw JSON.
  const [choice, setChoice] = useState<boolean | null>(null);
  // Default on when the whole answer is JSON; off when JSON is embedded in prose,
  // where switching would hide the prose — which is itself a scored failure.
  const preferred = choice ?? Boolean(text && looksLikeJson(text));
  return {
    available: parsed !== null,
    parsed,
    on: preferred && parsed !== null,
    setOn: setChoice as (v: boolean) => void,
  };
}

/** Two-state control for the JSON/verbatim switch. Nothing when there's no JSON. */
function JsonToggle({
  view,
  size = "sm",
}: {
  view: ReturnType<typeof useJsonView>;
  size?: "sm" | "md";
}) {
  if (!view.available) return null;
  const small = size === "sm";
  return (
    <button
      type="button"
      onClick={() => view.setOn(!view.on)}
      title={view.on ? "Show the answer exactly as returned" : "Pretty-print the JSON"}
      className={`inline-flex shrink-0 items-center gap-1 rounded border font-mono transition-colors ${
        small ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-1 text-xs"
      } ${
        view.on
          ? "border-blue-500/40 bg-blue-500/10 text-blue-300"
          : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-zinc-200"
      }`}
    >
      <Braces className={small ? "h-3 w-3" : "h-3.5 w-3.5"} />
      {view.on ? "JSON" : "raw"}
    </button>
  );
}

// Minimal JSON syntax colouring. Hand-rolled on purpose: a highlighter dependency
// for one view is not worth the bundle, and the whole grammar here is four token
// classes. Operates on JSON.stringify output, so it never meets a malformed token.
function highlightJson(formatted: string) {
  const parts: React.ReactNode[] = [];
  const pattern = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  while ((match = pattern.exec(formatted)) !== null) {
    if (match.index > last) parts.push(formatted.slice(last, match.index));
    const [whole, str, colon, literal, num] = match;
    if (str && colon) {
      parts.push(
        <span key={key++} className="text-sky-300">
          {str}
        </span>,
        <span key={key++} className="text-zinc-500">
          {colon}
        </span>
      );
    } else if (str) {
      parts.push(
        <span key={key++} className="text-emerald-300">
          {str}
        </span>
      );
    } else if (literal) {
      parts.push(
        <span key={key++} className="text-violet-300">
          {literal}
        </span>
      );
    } else if (num) {
      parts.push(
        <span key={key++} className="text-amber-300">
          {num}
        </span>
      );
    } else {
      parts.push(whole);
    }
    last = match.index + whole.length;
  }
  if (last < formatted.length) parts.push(formatted.slice(last));
  return parts;
}

function JsonBlock({
  view,
  size,
}: {
  view: ReturnType<typeof useJsonView>;
  size: "sm" | "lg";
}) {
  const parsed = view.parsed;
  if (!parsed) return null;
  const large = size === "lg";
  return (
    <div className="space-y-1.5">
      {/* Both of these are findings, not footnotes. "Rebuilt" means the model ran
          out of room mid-answer; "prose after the JSON" means it broke the output
          contract. Either one changes how the column should be scored. */}
      {parsed.repaired && (
        <p className={`flex items-start gap-1.5 text-amber-400/90 ${large ? "text-sm" : "text-[10px]"}`}>
          <Scissors className={large ? "mt-0.5 h-4 w-4 shrink-0" : "mt-px h-3 w-3 shrink-0"} />
          Cut off mid-answer — shown rebuilt, with the last{" "}
          {parsed.droppedChars.toLocaleString()} unfinished characters dropped.
        </p>
      )}
      {!parsed.repaired && parsed.trailingChars > 0 && (
        <p className={`flex items-start gap-1.5 text-amber-400/90 ${large ? "text-sm" : "text-[10px]"}`}>
          <AlertTriangle className={large ? "mt-0.5 h-4 w-4 shrink-0" : "mt-px h-3 w-3 shrink-0"} />
          {parsed.trailingChars.toLocaleString()} characters of prose after the JSON — see
          &ldquo;raw&rdquo;.
        </p>
      )}
      {/* Wrapped, not horizontally scrolled. A column is a sixth of the screen
          and a title row is long: with `whitespace-pre` the ends of lines would
          sit off the right edge of a box that is deliberately unscrollable, so the
          text a viewer needs would be invisible rather than merely awkward. */}
      <pre
        className={`whitespace-pre-wrap break-words rounded border border-zinc-800 bg-zinc-950/60 font-mono text-zinc-300 ${
          large ? "p-4 text-[13px] leading-relaxed" : "p-2 text-[11px] leading-snug"
        }`}
      >
        {highlightJson(parsed.formatted)}
      </pre>
    </div>
  );
}

/**
 * What to say about a completed run that returned no answer text.
 *
 * The old answer was "(no text returned)" for every cause, which on the first
 * translate-video-titles round labelled two reasoning models as having said nothing when
 * both had used their entire 8,000-token ceiling thinking — a number this app
 * chose. The distinction is the whole point: one of these is a model failing, and
 * three of them are the harness needing a bigger budget.
 */
/**
 * `readOnly` (the public arena) drops the operator's next step ("raise Max
 * tokens and run this column again", "worth a retry"): a visitor cannot do
 * either, and the facts before it say what happened.
 */
function emptyAnswerNote(
  result: RunResult,
  readOnly = false
): { headline: string; detail: string } | null {
  const hasMedia = Boolean(
    result.images?.length || result.videos?.length || result.audio?.length || result.pages?.length
  );
  if (result.text?.trim() || hasMedia) return null;

  const ceiling = result.maxTokensUsed;
  const spent = result.usage?.outputTokens ?? 0;
  const reasoned = result.usage?.reasoningTokens ?? 0;
  const budget = ceiling ? `${ceiling.toLocaleString()}-token` : "whole";

  // Checked first, and deliberately so. A refusal is not a budget problem, not a
  // provider fault and not "returned nothing at all" — it is a decision, and the
  // model wrote down why. Reporting it as an empty answer, which is what every
  // branch below would do, throws away the most interesting thing in the column.
  if (result.refusalText?.trim()) {
    return {
      headline: "Declined to answer.",
      detail: result.refusalText.trim(),
    };
  }
  if (result.finishReason === "content_filter") {
    return {
      headline: "Blocked by a content filter.",
      detail: `The provider returned finish reason "content_filter" with no answer and no explanation to quote. ${spent.toLocaleString()} output tokens.`,
    };
  }

  if (result.finishReason === "length") {
    return {
      headline: `Ran out of room before it answered — the ${budget} ceiling went on thinking.`,
      detail: reasoned
        ? readOnly
          ? `${reasoned.toLocaleString()} reasoning tokens, no answer. Nothing here is the model's verdict.`
          : `${reasoned.toLocaleString()} reasoning tokens, no answer. Raise Max tokens and run this column again; nothing here is the model's verdict.`
        : readOnly
          ? `${spent.toLocaleString()} output tokens, none of them answer text.`
          : `${spent.toLocaleString()} output tokens, none of them answer text. Raise Max tokens and run this column again.`,
    };
  }
  if (reasoned > 0) {
    return {
      headline: "Thought, then returned an empty answer.",
      detail: `${reasoned.toLocaleString()} reasoning tokens and no text, with finish reason "${result.finishReason ?? "unknown"}" — a provider fault rather than a budget one.${readOnly ? "" : " Worth a retry."}`,
    };
  }
  return {
    headline: "Returned nothing at all.",
    detail: `No text, no media, ${spent.toLocaleString()} output tokens, finish reason "${result.finishReason ?? "unknown"}".`,
  };
}

/**
 * The thinking, when there is no answer to show.
 *
 * Collapsed by default and labelled twice, because it is not the answer: it is
 * what the model was doing when the budget ran out. On camera it is genuinely
 * useful — you can see whether it understood the task at all — but scoring it as
 * output would be scoring something the model never chose to say.
 */
/**
 * The model's thinking, on demand.
 *
 * Two ways a column can have reasoning:
 *
 *   - `text` — it is already here. A live column gets this with its answer, and
 *     so does a restored column that returned NOTHING but thinking, where the
 *     thinking is the whole story and is worth carrying inline.
 *   - `chars` + `runId` — it exists and we know how much, but the text was left
 *     on the server. Opening the panel fetches it from
 *     /api/runs/:id/reasoning. This is the normal case for a restored column
 *     that answered: 664KB of a 24-column round is reasoning, and almost none
 *     of it gets read on any given visit.
 *
 * Collapsed either way, so the fetch only happens if you actually want it.
 */
function ReasoningPanel({
  text,
  size,
  chars,
  runId,
  /** "survived" is the empty-answer framing: there is no answer, this is all
      that came back. "aside" is a column that answered and is offering its
      working as an extra. */
  tone = "aside",
}: {
  text?: string;
  size: "sm" | "lg";
  chars?: number;
  runId?: string;
  tone?: "survived" | "aside";
}) {
  const [open, setOpen] = useState(false);
  const [fetched, setFetched] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const large = size === "lg";

  const body = text || fetched;
  // What the header claims before anything is fetched. `chars` is the server's
  // count of the very text the fetch will return, so the number never changes
  // under the reader.
  const total = text ? text.length : (chars ?? 0);
  if (!total) return null;

  const load = async () => {
    const next = !open;
    setOpen(next);
    if (!next || body || loading || !runId) return;
    setLoading(true);
    setFailed(false);
    try {
      const res = await fetch(`/api/runs/${runId}/reasoning`);
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      setFetched(typeof data.reasoning === "string" ? data.reasoning : "");
    } catch {
      // Nothing here is worth a thrown error on a livestream — the column keeps
      // working, the panel says it could not load, and clicking again retries.
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded border border-violet-900/50 bg-violet-950/20 p-2">
      <button
        type="button"
        onClick={load}
        className={`flex w-full items-center gap-1.5 text-left font-medium text-violet-300 ${
          large ? "text-sm" : "text-[11px]"
        }`}
      >
        <Brain className={large ? "h-4 w-4 shrink-0" : "h-3.5 w-3.5 shrink-0"} />
        {tone === "survived"
          ? `Its thinking survived — ${total.toLocaleString()} characters`
          : `Thinking — ${total.toLocaleString()} characters`}
        <ChevronDown
          className={`ml-auto h-3.5 w-3.5 shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && (
        <>
          <p className={`mt-1.5 text-violet-400/70 ${large ? "text-sm" : "text-[10px]"}`}>
            Reasoning, not the answer. Do not score it.
          </p>
          {loading && (
            <p className={`mt-1.5 animate-pulse text-violet-400/70 ${large ? "text-sm" : "text-[10px]"}`}>
              Loading the thinking…
            </p>
          )}
          {failed && !loading && (
            <p className={`mt-1.5 text-amber-400/80 ${large ? "text-sm" : "text-[10px]"}`}>
              Could not load it — click the header to try again.
            </p>
          )}
          {body && (
            <div
              className={`mt-1.5 max-h-96 overflow-y-auto whitespace-pre-wrap font-mono text-zinc-400 ${
                large ? "text-[13px] leading-relaxed" : "text-[10px] leading-snug"
              }`}
            >
              {body}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Icon for a section heading, matched on what the heading is *about* rather
// than an exact string, so "Audio", "🔊 Audio", "On the audio" and "Sound" all
// land on the same icon. Unknown headings get no icon — a wrong one is worse
// than none.
function sectionIcon(heading: string) {
  const h = heading.toLowerCase();
  if (/\b(audio|sound|voice|mic|music)\b/.test(h)) return Volume2;
  if (/\b(visual|video|picture|image|look|framing)\b/.test(h)) return MonitorPlay;
  if (/\b(tip|advice|action|recommend|next step)\b/.test(h)) return Lightbulb;
  return null;
}

// A sectioned answer rendered as stacked labelled panes (see
// splitVerdictSections). `size` matches the two places answers are shown: the
// live column and the TV-readable large view.
function VerdictPanes({
  sections,
  size,
}: {
  sections: ReturnType<typeof splitVerdictSections>;
  size: "sm" | "lg";
}) {
  if (!sections) return null;
  const large = size === "lg";
  return (
    <div className={large ? "space-y-5" : "space-y-2.5"}>
      {sections.map((section, i) => {
        const Icon = section.heading ? sectionIcon(section.heading) : null;
        // Preamble (no heading) is rendered bare — it's the model talking
        // before it got to the sections, not a section of its own.
        if (!section.heading) {
          return (
            <div key={i} className={large ? "text-zinc-300" : "text-zinc-400"}>
              <Markdown>{section.body}</Markdown>
            </div>
          );
        }
        return (
          <div
            key={i}
            className={`rounded-md border border-zinc-800 bg-zinc-950/40 ${large ? "p-4" : "p-2.5"}`}
          >
            <div
              className={`mb-1.5 flex items-center gap-1.5 font-semibold uppercase tracking-wide text-blue-300/90 ${
                large ? "text-sm" : "text-[11px]"
              }`}
            >
              {Icon && <Icon className={large ? "h-4 w-4" : "h-3 w-3"} />}
              {section.heading}
            </div>
            <div className={large ? "text-zinc-100" : "text-zinc-200"}>
              <Markdown>{section.body}</Markdown>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Big, TV-readable view of a single model's answer. Opens over everything.
// Also where a result gets rated and where you can pull up "who is this model
// again?" without leaving the arena — both things you want mid-recording, while
// the other columns may still be running.
function LargeResultModal({
  model,
  challengeSlug,
  result,
  isFocus,
  frameUrl,
  clip,
  modelInfo,
  scoringMethod,
  bigRating,
  onToggleBigRating,
  onScore,
  onSetVisibility,
  onClose,
  readOnly = false,
}: {
  model: string;
  /** Names saved pages — see ResultColumn. */
  challengeSlug: string;
  result: RunResult;
  isFocus: boolean;
  frameUrl: string | null;
  // The whole-clip counterpart to `frameUrl` — at most one is ever set (the
  // challenge type decides which input the arena collected).
  clip: { url: string; kind: ClipKind; seconds: number | null } | null;
  modelInfo: PickedModel | null;
  scoringMethod: "numeric" | "subjective";
  bigRating: boolean;
  onToggleBigRating: () => void;
  onScore: (payload: {
    finalScore: number | null;
    scoreLabel: string | null;
    scoreNotes?: string | null;
  }) => Promise<void>;
  onSetVisibility: (v: Visibility) => Promise<void>;
  onClose: () => void;
  /** Public view: no rating, regrade or publish; the badge links to the model page. */
  readOnly?: boolean;
}) {
  // When true, the input frame temporarily takes over the whole modal (Back
  // returns to the answer). Not a nested modal — just a swapped-in view, so the
  // answer's scroll position is preserved underneath.
  const [frameZoomed, setFrameZoomed] = useState(false);
  // Clip band: 40vh normally, ~72vh when you want to show the clip itself off.
  // Deliberately a *class swap on the same <video>*, not a takeover view like
  // frameZoomed — moving the element in the tree would remount it and throw away
  // playback position, and mid-recording that means re-scrubbing on camera.
  const [clipBig, setClipBig] = useState(false);
  // Model detail card, expanded under the header by clicking the model badge.
  const [infoOpen, setInfoOpen] = useState(false);
  // Same opportunistic split as the column, at TV size (see VerdictPanes).
  const textSections = useMemo(() => splitVerdictSections(result.text ?? ""), [result.text]);
  const json = useJsonView(result.text);
  const empty = result.status === "done" ? emptyAnswerNote(result, readOnly) : null;
  // One rating state for both surfaces (bottom bar + rating sidebar).
  const rating = useRatingControls({ result, scoringMethod, onScore, readOnly });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Esc unwinds one layer at a time: enlarged frame → info card → close.
        // The rating mode is not a layer — it's a persisted preference, so it
        // deliberately doesn't eat an Esc press on the way out.
        if (frameZoomed) setFrameZoomed(false);
        else if (infoOpen) setInfoOpen(false);
        else onClose();
        return;
      }
      // R toggles the big rating sidebar — the one control you reach for with the
      // mouse off-camera. Ignored while typing a note (same guard as keys 1–6).
      if (!readOnly && (e.key === "r" || e.key === "R")) {
        const el = e.target as HTMLElement | null;
        if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        onToggleBigRating();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, frameZoomed, infoOpen, onToggleBigRating, readOnly]);

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black/85 p-4 sm:p-8"
      onClick={onClose}
    >
      <div
        className="relative mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-zinc-800 px-6 py-4">
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            {/* The badge is the handle for the model info card — on stream you
                rarely have the release date / price / blurb memorised, and
                leaving for the models page would drop the whole board. */}
            {/* The info card reads the admin catalog, which the public site
                does not have; there the badge goes to the model's own page. */}
            {readOnly ? (
              <Link
                href={modelPath(model.replace(/:free$/, ""))}
                title="Open this model's page"
                className="inline-flex items-center rounded-md px-1 py-0.5 hover:bg-zinc-900"
              >
                <div className="origin-left" style={{ zoom: 1.25 }}>
                  <ModelBadge model={model} />
                </div>
              </Link>
            ) : (
            <button
              type="button"
              onClick={() => setInfoOpen((v) => !v)}
              title="Model details (release date, pricing, description)"
              aria-expanded={infoOpen}
              className="group inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 hover:bg-zinc-900"
            >
              {/* zoom (not scale) so the enlarged badge reserves real layout width
                  and doesn't overlap the timing/cost text beside it. */}
              <div className="origin-left" style={{ zoom: 1.25 }}>
                <ModelBadge model={model} />
              </div>
              <ChevronDown
                className={`h-4 w-4 text-zinc-500 transition-transform group-hover:text-zinc-300 ${
                  infoOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            )}
            {result.score != null && (
              <GradePill
                score={result.score}
                label={result.scoreLabel}
                notes={result.scoreNotes}
                runId={result.runId}
                model={model}
                size="sm"
                onRegrade={readOnly ? undefined : onScore}
              />
            )}
            {/* Publish state lives with the other verdict chips: rating and
                "does this go in the video" are the same pass over the board. */}
            {!readOnly && result.runId && result.status === "done" && (
              <PublishToggle
                visibility={result.visibility ?? "private"}
                onSet={onSetVisibility}
                size="md"
              />
            )}
            {isFocus && (
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/10 px-2 py-0.5 text-xs font-medium text-amber-300">
                <Star className="h-3.5 w-3.5 fill-current" /> focus
              </span>
            )}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-sm text-zinc-400">
              {result.durationMs != null && <span>{(result.durationMs / 1000).toFixed(1)}s</span>}
              {typeof result.costUsd === "number" && (
                <span className="text-emerald-400">${result.costUsd.toFixed(4)}</span>
              )}
              {result.usage && (
                <span>
                  {result.usage.totalTokens.toLocaleString()} tokens
                  {result.usage.reasoningTokens > 0 &&
                    ` · ${result.usage.reasoningTokens.toLocaleString()} reasoning`}
                </span>
              )}
              {result.provider && <span>via {result.provider}</span>}
              {/* The reading view is where an answer gets judged, so the terms it
                  was produced under belong next to it — including, here, the
                  ordinary case. A column read on camera should never leave the
                  question "was this one told to think harder?" unanswered. */}
              <span
                className="text-violet-300/90"
                title={
                  isReasoningEffort(result.reasoningEffort)
                    ? `Sent reasoning.effort = "${result.reasoningEffort}". Effort rungs are not comparable across vendors.`
                    : REASONING_EFFORT_DEFAULT_HINT
                }
              >
                effort {formatReasoningEffort(result.reasoningEffort)}
              </span>
            </div>
            {/* Beside the metrics rather than off in a corner: on a JSON challenge
                this is the control you reach for immediately, every column. */}
            <JsonToggle view={json} size="md" />
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {/* Same control as the column header, at modal size: this is the
                view you read an answer in, so it is where you decide you want
                it in a file. */}
            {result.text && <CopyButton text={result.text} size="md" />}
            <button
              onClick={onClose}
              className="rounded-md p-2 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              aria-label="Close"
            >
              <X className="h-6 w-6" />
            </button>
          </div>
        </div>

        {/* Model card — expands in place under the header, above the answer.
            Deliberately not a nested modal: it's a glance-at-it aid while you
            keep talking over the result. */}
        {infoOpen && <ModelInfoPanel model={model} info={modelInfo} />}

        {/* Answer and, in big mode, the rating sidebar beside it — the rating
            stays on screen at full height while you read the answer, instead of
            living on the croppable bottom edge. */}
        <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
          {/* Input clip pinned on top, same idea as the frame below: on a
              vision-clip challenge the answer is a claim *about the clip*
              ("there's a beep at 0:02"), so the thing you verify it against has
              to stay in reach while the answer scrolls under it — and playable,
              since half the point is whether the model heard the audio. */}
          {clip && (
            <div className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 px-6 py-3">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-xs uppercase tracking-wide text-zinc-500">
                  {clip.kind === "audio" ? (
                    <Music className="h-3.5 w-3.5 text-blue-400" />
                  ) : (
                    <Film className="h-3.5 w-3.5 text-blue-400" />
                  )}
                  Input clip
                  {clip.seconds != null && (
                    <span className="text-zinc-600">· {formatClipDuration(clip.seconds)}</span>
                  )}
                </span>
                {clip.kind === "video" && (
                  <button
                    type="button"
                    onClick={() => setClipBig((v) => !v)}
                    title={clipBig ? "Shrink the clip" : "Enlarge the clip"}
                    className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1 text-xs text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    {clipBig ? (
                      <>
                        <Minimize2 className="h-3.5 w-3.5" /> Smaller
                      </>
                    ) : (
                      <>
                        <Maximize2 className="h-3.5 w-3.5" /> Bigger
                      </>
                    )}
                  </button>
                )}
              </div>
              {clip.kind === "audio" ? (
                <div className="rounded-md border border-zinc-800 bg-black/40 p-3">
                  <audio src={clip.url} controls className="w-full" />
                </div>
              ) : (
                <video
                  src={clip.url}
                  controls
                  playsInline
                  className={`w-full rounded-md border border-zinc-800 bg-black object-contain ${
                    clipBig ? "max-h-[72vh]" : "max-h-[40vh]"
                  }`}
                />
              )}
            </div>
          )}
          {/* Input frame pinned on top (≤40vh): sticks to the top of the scroll
              area so you and the audience can keep eyeballing the image while
              the answer scrolls beneath it. Only when the run had an input frame
              — prompt-only runs render just the text. Click to enlarge full. */}
          {!clip && frameUrl && (
            <div className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-950 px-6 py-3">
              <button
                type="button"
                onClick={() => setFrameZoomed(true)}
                title="Click to enlarge the frame"
                className="mx-auto block cursor-zoom-in"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={frameUrl}
                  alt="Input frame"
                  className="mx-auto max-h-[40vh] w-auto rounded-md border border-zinc-800 object-contain transition hover:border-zinc-600"
                />
              </button>
            </div>
          )}
          {/* Generated media, big. On an image challenge this is the whole
              answer, so it leads — text (if any) reads underneath it. The same
              goes for a returned page on a code challenge.

              Boolean(): these are lengths, and `0 && <jsx/>` renders a literal
              "0" on screen. `images` is always an array once a run completes,
              so without the coercion every text-only answer opened with a
              stray zero above it. */}
          {Boolean(
            result.images?.length || result.videos?.length || result.audio?.length || result.pages?.length
          ) && (
            <div className="min-w-0 space-y-4 px-6 pt-6">
              {result.videos?.map((url, i) => (
                <video
                  key={url}
                  src={url}
                  controls
                  loop
                  autoPlay
                  playsInline
                  aria-label={`Generated video ${i + 1}`}
                  className="mx-auto max-h-[70vh] w-auto rounded-lg border border-zinc-800"
                />
              ))}
              {result.images?.map((url, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={url}
                  src={url}
                  alt={`Generated image ${i + 1}`}
                  className="mx-auto max-h-[70vh] w-auto rounded-lg border border-zinc-800 object-contain"
                />
              ))}
              {result.audio?.map((url, i) => (
                <audio key={url} src={url} controls className="w-full" aria-label={`Generated audio ${i + 1}`} />
              ))}
              {result.pages?.map((html, i) => (
                <PagePreview
                  key={i}
                  html={html}
                  title={`${model} — page ${i + 1}`}
                  challengeSlug={challengeSlug}
                  model={model}
                  index={i + 1}
                  height="h-[70vh]"
                />
              ))}
            </div>
          )}
          {/* No answer, at reading size: which of the four reasons, and the
              thinking if it survived. See emptyAnswerNote. */}
          {empty && (
            <div className="min-w-0 space-y-4 px-6 py-6">
              <div className="rounded-lg border border-amber-900/50 bg-amber-950/25 px-5 py-4">
                <p className="text-xl font-medium leading-snug text-amber-200">{empty.headline}</p>
                <p className="mt-2 text-base leading-relaxed text-amber-300/80">{empty.detail}</p>
              </div>
              <ReasoningPanel
                text={result.reasoningText}
                chars={result.reasoningChars}
                runId={result.runId}
                size="lg"
                tone="survived"
              />
            </div>
          )}
          {/* Large, high-contrast text so it's legible from across the room. */}
          {result.text && (
            <div className="min-w-0 flex-1 px-6 py-6 text-lg leading-relaxed text-zinc-100 [&_h3]:text-2xl [&_h2]:text-2xl [&_strong]:text-white">
              {json.on ? (
                <JsonBlock view={json} size="lg" />
              ) : textSections ? (
                <VerdictPanes sections={textSections} size="lg" />
              ) : (
                <Markdown>{result.text}</Markdown>
              )}
            </div>
          )}
          {/* Same offer at reading size. OUTSIDE the `result.text` block on
              purpose: an image or audio column has no answer text and is not
              `empty` either (it produced media), and it is as entitled to show
              its working as any other. */}
          {!empty && (
            <div className="min-w-0 px-6 pb-6">
              <ReasoningPanel
                text={result.reasoningText}
                chars={result.reasoningChars}
                runId={result.runId}
                size="lg"
              />
            </div>
          )}
        </div>
          {bigRating && rating.canScore && (
            <RatingSidebar
              rating={rating}
              scoringMethod={scoringMethod}
              onClose={onToggleBigRating}
            />
          )}
        </div>

        {/* Rating bar, pinned to the bottom. Scoring one column is independent
            of the rest of the fan-out — the run is already persisted, so you can
            rate this image while the other models are still thinking. */}
        <RatingBar
          rating={rating}
          scoringMethod={scoringMethod}
          big={bigRating}
          onToggleBig={onToggleBigRating}
        />

        {/* Ad-hoc enlarged frame — fills the modal so it's verifiable against the
            model's read-out. Not a nested modal; Back (or Esc) returns to the
            answer with its scroll intact. */}
        {frameZoomed && frameUrl && (
          <div className="absolute inset-0 z-10 flex flex-col bg-zinc-950 p-4">
            <div className="mb-3 flex shrink-0 items-center justify-between gap-4">
              <span className="text-sm font-medium text-zinc-300">Input frame</span>
              <button
                onClick={() => setFrameZoomed(false)}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-200 hover:bg-zinc-800 hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={frameUrl}
                alt="Input frame (enlarged)"
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// The "who is this model again?" card, expanded from the badge in the large
// result view. Everything here comes from the already-loaded catalog (the same
// fetch that feeds the picker), so opening it costs nothing.
function ModelInfoPanel({ model, info }: { model: string; info: PickedModel | null }) {
  if (!info) {
    return (
      <div className="border-b border-zinc-800 bg-zinc-900/60 px-6 py-3 text-sm text-zinc-500">
        <span className="font-mono text-zinc-400">{model}</span> isn&apos;t in this challenge&apos;s
        catalog — it may have been retired from OpenRouter, or the catalog needs a{" "}
        <code className="font-mono text-zinc-400">pnpm db:sync-models</code>.
      </div>
    );
  }

  const listed = info.openrouterCreatedAt.slice(0, 10);
  const age = formatModelAge(modelAgeDays(info.openrouterCreatedAt));

  return (
    <div className="max-h-[45vh] shrink-0 overflow-y-auto border-b border-zinc-800 bg-zinc-900/60 px-6 py-4">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <Info className="h-4 w-4 shrink-0 text-zinc-500" />
        <span className="text-lg font-semibold text-zinc-100">{info.name}</span>
        <span className="font-mono text-xs text-zinc-500">{info.id}</span>
      </div>

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <InfoFact label="Listed on OpenRouter" value={listed} sub={age} />
        <InfoFact label="Knowledge cutoff" value={info.knowledgeCutoff ?? "—"} />
        <InfoFact
          label="Context"
          value={info.contextLength ? `${(info.contextLength / 1000).toFixed(0)}k tokens` : "—"}
        />
        <InfoFact label="Family" value={info.group ?? "—"} />
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {priceFacts(info).map((f) => (
          <span
            key={f.label}
            className="rounded-md border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-1 text-xs text-zinc-300"
          >
            <span className="text-zinc-500">{f.label}</span>{" "}
            <span className="font-medium text-emerald-300">{f.value}</span>
          </span>
        ))}
      </div>

      <AudioCapabilityRow info={info} />

      {/* Ours first, deliberately. OpenRouter truncates its own blurb
          mid-sentence for most models (342 of 395 at last sync), so the curator
          note is usually the only substantive thing on this card — and it's the
          part worth reading out. The official text stays below it, attributed,
          so it's clear which words are whose. */}
      {(info.curatorSummary || info.curatorNote) && (
        <div className="mb-3 rounded-md border border-amber-500/25 bg-amber-500/5 px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-amber-400/80">
            <NotebookPen className="h-3 w-3" />
            Our notes
          </div>
          {info.curatorSummary && (
            <p className="text-sm font-medium leading-relaxed text-zinc-100">
              {info.curatorSummary}
            </p>
          )}
          {info.curatorNote && (
            <div className="mt-1 text-sm leading-relaxed text-zinc-300">
              <Markdown>{info.curatorNote}</Markdown>
            </div>
          )}
        </div>
      )}

      {info.description && (
        <>
          <div className="mb-1 text-[10px] uppercase tracking-wide text-zinc-600">
            OpenRouter description
          </div>
          <p className="whitespace-pre-line text-sm leading-relaxed text-zinc-400">
            {info.description}
          </p>
        </>
      )}
    </div>
  );
}

// Whether this model can hear a clip's soundtrack — the one fact that decides,
// live, whether its commentary on audio is reporting or invention. Loud on
// purpose: it has to be readable on a compressed video feed at a glance.
function AudioCapabilityRow({ info }: { info: PickedModel }) {
  // Only meaningful for models that take video at all. For everything else the
  // question never arises and the row would be noise.
  if (!info.inputModalities.includes("video")) return null;

  const claim = audioClaim(info);
  const tone =
    claim.state === "hears"
      ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-300"
      : claim.state === "deaf"
        ? "border-red-500/30 bg-red-500/5 text-red-300"
        : "border-zinc-700 bg-zinc-800/40 text-zinc-400";
  const Icon = claim.state === "hears" ? Volume2 : VolumeX;

  return (
    <div className={`mb-3 rounded-md border px-3 py-2 ${tone}`}>
      <div className="flex items-center gap-2">
        <Icon className="h-4 w-4 shrink-0" />
        <span className="text-sm font-semibold">{claim.label}</span>
        {info.audioProbedAt && (
          <span className="text-[10px] uppercase tracking-wide opacity-60">
            probed {info.audioProbedAt.slice(0, 10)}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs leading-relaxed text-zinc-400">{claim.detail}</p>
    </div>
  );
}

function InfoFact({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5">
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="text-sm font-medium text-zinc-100">{value}</div>
      {sub && <div className="text-[11px] text-zinc-500">{sub}</div>}
    </div>
  );
}

// Pricing, with the units spelled out — the raw catalog map mixes them.
// `prompt`/`completion`/`image` are $-per-token; `image_output` is $-per-image-
// token on OpenRouter but $-per-image on the hand-registered script/… rows (see
// isScriptModelId). Getting that wrong reads as a 1000× error on camera.
function priceFacts(info: PickedModel): Array<{ label: string; value: string }> {
  const facts: Array<{ label: string; value: string }> = [];
  const prompt = formatPricePerMillion(info.pricing.prompt);
  const completion = formatPricePerMillion(info.pricing.completion);
  if (prompt) facts.push({ label: "in", value: `${prompt} / 1M` });
  if (completion) facts.push({ label: "out", value: `${completion} / 1M` });

  const imageIn = formatPricePerMillion(info.pricing.image);
  if (imageIn) facts.push({ label: "image in", value: `${imageIn} / 1M` });

  const imageOut = parsePrice(info.pricing.image_output);
  if (imageOut) {
    facts.push(
      isScriptModelId(info.id)
        ? { label: "per image", value: `~$${imageOut.toFixed(3)}` }
        : { label: "image out", value: `${formatPricePerMillion(imageOut)} / 1M` }
    );
  }

  if (facts.length === 0) facts.push({ label: "pricing", value: "free / not reported" });
  return facts;
}

// Everything needed to score one result, in one place. Both rating surfaces in
// the large view — the compact bottom bar and the big rating sidebar (§8o) —
// render from this, so a verdict picked on either shows on the other and there
// is exactly one save path, one keyboard binding and one draft note.
type RatingControls = ReturnType<typeof useRatingControls>;

function useRatingControls({
  result,
  scoringMethod,
  onScore,
  readOnly = false,
}: {
  result: RunResult;
  /** Public view: canScore is false, so no bar, no sidebar and no 1–6 keys. */
  readOnly?: boolean;
  scoringMethod: "numeric" | "subjective";
  onScore: (payload: {
    finalScore: number | null;
    scoreLabel: string | null;
    scoreNotes?: string | null;
  }) => Promise<void>;
}) {
  const [slider, setSlider] = useState(result.score ?? 50);
  const [notes, setNotes] = useState(result.scoreNotes ?? "");
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canScore = !readOnly && Boolean(result.runId) && result.status === "done";
  // The label currently on the run — either stored, or derived from a numeric
  // score set elsewhere (the run detail page writes both).
  const currentLabel: string | null =
    result.scoreLabel ?? (result.score != null ? numericToSubjective(result.score) : null);

  const save = useCallback(
    async (payload: { finalScore: number | null; scoreLabel: string | null }) => {
      setSaving(true);
      setError(null);
      try {
        // On an auto-graded run, keeping the note verbatim kept the AUTO marker,
        // so the pick still read as an auto-grade and grade-apply replaced it.
        const scoreNotes =
          payload.scoreLabel && isAutoGraded(notes)
            ? handGradeNotes(notes, payload.scoreLabel)
            : notes.trim() || null;
        await onScore({ ...payload, scoreNotes });
        if (scoreNotes !== (notes.trim() || null)) setNotes(scoreNotes ?? "");
        setJustSaved(true);
        window.setTimeout(() => setJustSaved(false), 2000);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not save the score.");
      } finally {
        setSaving(false);
      }
    },
    [onScore, notes]
  );

  // Clicking (or keying) the verdict that's already set clears it — a misclick
  // on camera otherwise leaves a wrong verdict on the run with no way back
  // except the run detail page. PATCH takes explicit nulls, so this really does
  // unset both columns rather than writing a 0.
  const pickLabel = useCallback(
    (label: SubjectiveLabel) =>
      currentLabel === label
        ? save({ finalScore: null, scoreLabel: null })
        : save({ finalScore: subjectiveToNumeric(label), scoreLabel: label }),
    [save, currentLabel]
  );

  // 1–6 pick a subjective label (in the order they're rendered, best first) so a
  // verdict is one keystroke while the image is still on screen. Ignored while
  // typing a note.
  useEffect(() => {
    if (scoringMethod !== "subjective" || !canScore) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const i = Number(e.key) - 1;
      if (Number.isInteger(i) && i >= 0 && i < SUBJECTIVE_LABELS.length) {
        e.preventDefault();
        void pickLabel(SUBJECTIVE_LABELS[i]);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scoringMethod, canScore, pickLabel]);

  // Notes-only save: re-send the score already on the run so the PATCH can't
  // clear it.
  const saveNotesOnly = useCallback(
    () => save({ finalScore: result.score ?? null, scoreLabel: result.scoreLabel ?? null }),
    [save, result.score, result.scoreLabel]
  );

  return {
    canScore,
    currentLabel,
    slider,
    setSlider,
    sliderDirty: result.score == null || Math.round(slider) !== Math.round(result.score),
    hasScore: result.score != null,
    notes,
    setNotes,
    saving,
    justSaved,
    error,
    save,
    pickLabel,
    saveNotesOnly,
  };
}

// Score this one result without leaving the arena. Subjective challenges rate in
// one click (labels are also bound to keys 1–6); numeric ones drag a slider and
// hit Save. Either way it's a PATCH on the Run that was persisted the moment the
// column finished — no dependency on the rest of the fan-out.
//
// In big mode the picking moves to the sidebar and this keeps only the
// note field and the way back — the two surfaces never both offer the verdict.
function RatingBar({
  rating,
  scoringMethod,
  big,
  onToggleBig,
}: {
  rating: RatingControls;
  scoringMethod: "numeric" | "subjective";
  big: boolean;
  onToggleBig: () => void;
}) {
  const { currentLabel, slider, setSlider, notes, setNotes, saving, justSaved, error } = rating;
  if (!rating.canScore) return null;

  return (
    <div className="shrink-0 border-t border-zinc-800 bg-zinc-900/70 px-6 py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Rate</span>

        {big ? (
          <span className="text-sm text-zinc-400">
            Verdict is in the sidebar <ChevronRight className="inline h-4 w-4" />
          </span>
        ) : scoringMethod === "subjective" ? (
          <div className="flex flex-wrap gap-1.5">
            {SUBJECTIVE_LABELS.map((l, i) => {
              const active = currentLabel === l;
              return (
                <button
                  key={l}
                  onClick={() => rating.pickLabel(l)}
                  disabled={saving}
                  title={`${l} (key ${i + 1})`}
                  className={`rounded-md border px-3 py-1.5 text-sm font-medium capitalize transition-colors disabled:opacity-50 ${
                    active
                      ? `${scoreBgColor(subjectiveToNumeric(l))} ${scoreColor(subjectiveToNumeric(l))}`
                      : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200"
                  }`}
                >
                  {l}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex min-w-[16rem] flex-1 items-center gap-3">
            <input
              type="range"
              min={0}
              max={100}
              value={slider}
              onChange={(e) => setSlider(Number(e.target.value))}
              className="min-w-0 flex-1 accent-blue-500"
              aria-label="Score (0-100)"
            />
            <span className={`w-10 text-right text-lg font-bold ${scoreColor(slider)}`}>
              {Math.round(slider)}
            </span>
            <button
              onClick={() => rating.save({ finalScore: Math.round(slider), scoreLabel: null })}
              disabled={saving || !rating.sliderDirty}
              className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              {rating.hasScore ? "Update" : "Save"}
            </button>
          </div>
        )}

        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void rating.saveNotesOnly();
          }}
          placeholder="Note (optional) — Enter to save"
          className="min-w-[10rem] flex-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
        />

        <span className="min-w-[5rem] text-xs">
          {saving && <span className="text-zinc-400">Saving…</span>}
          {!saving && justSaved && <span className="text-emerald-400">Saved ✓</span>}
          {!saving && !justSaved && error && <span className="text-red-400">{error}</span>}
        </span>

        {/* The bar is at the bottom edge of the screen, which is exactly where
            stream overlays and cropped viewports eat it. This promotes rating
            to a full-height rail the audience can actually read. */}
        <button
          type="button"
          onClick={onToggleBig}
          title={big ? "Back to the compact bar (R)" : "Big rating sidebar for stream (R)"}
          className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
        >
          {big ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          {big ? "Small" : "Big"}
        </button>
      </div>
    </div>
  );
}

// The six subjective labels as a ramp: red at the bottom, green at the top, one
// distinct hue per step. Deliberately *not* scoreColor() — that buckets 0–100
// into five colors, so "excellent" and "very good" would come out the same
// green, and stacked in a column the audience reads two identical blocks as one.
// Dark ink on every fill: white on lime/amber is unreadable at stream bitrates.
const VERDICT_COLORS: Record<SubjectiveLabel, { fill: string; edge: string; glow: string }> = {
  excellent: {
    fill: "bg-emerald-400",
    edge: "border-emerald-200",
    glow: "shadow-[0_0_30px_-2px_rgba(52,211,153,0.85)]",
  },
  "very good": {
    fill: "bg-green-500",
    edge: "border-green-200",
    glow: "shadow-[0_0_30px_-2px_rgba(34,197,94,0.85)]",
  },
  good: {
    fill: "bg-lime-500",
    edge: "border-lime-200",
    glow: "shadow-[0_0_30px_-2px_rgba(132,204,22,0.85)]",
  },
  mediocre: {
    fill: "bg-amber-500",
    edge: "border-amber-200",
    glow: "shadow-[0_0_30px_-2px_rgba(245,158,11,0.85)]",
  },
  bad: {
    fill: "bg-orange-600",
    edge: "border-orange-200",
    glow: "shadow-[0_0_30px_-2px_rgba(234,88,12,0.85)]",
  },
  "very bad": {
    fill: "bg-red-600",
    edge: "border-red-200",
    glow: "shadow-[0_0_30px_-2px_rgba(220,38,38,0.85)]",
  },
};

// The big, stream-readable rating control: a full-height sidebar down the right
// side of the large view. Full modal height on purpose — the compact bar it
// replaces sits on the bottom edge, the first thing a cropped viewport or a
// stream overlay covers, and at 13px nobody reads it on a phone anyway.
//
// Everything comes from useRatingControls, so this is presentation plus click
// targets: picking here is the same PATCH as pressing 1–6.
function RatingSidebar({
  rating,
  scoringMethod,
  onClose,
}: {
  rating: RatingControls;
  scoringMethod: "numeric" | "subjective";
  onClose: () => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const { saving, justSaved, error } = rating;

  // Numeric mode: pointer position on the track → 0–100, inverted because the
  // track fills upward. Pointer capture so a drag that leaves the rail keeps
  // steering the value instead of dropping it.
  const setFromPointer = useCallback(
    (clientY: number) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.height === 0) return;
      const pct = (1 - (clientY - rect.top) / rect.height) * 100;
      rating.setSlider(Math.round(Math.min(100, Math.max(0, pct))));
    },
    [rating]
  );

  return (
    <aside className="relative flex w-56 shrink-0 flex-col border-l border-zinc-800 bg-zinc-950 p-4">
      <div className="mb-3 flex shrink-0 items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-zinc-500">
          Verdict
        </span>
        <button
          type="button"
          onClick={onClose}
          title="Back to the compact bar (R)"
          className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
          aria-label="Hide the rating sidebar"
        >
          <Minimize2 className="h-4 w-4" />
        </button>
      </div>

      {scoringMethod === "subjective" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-1.5">
          {SUBJECTIVE_LABELS.map((l, i) => {
            // Exactly one verdict lights up — the one you picked. An earlier
            // version filled every step at or below it (thermometer-style),
            // which on camera read as five verdicts at once.
            const active = rating.currentLabel === l;
            const stop = VERDICT_COLORS[l];
            return (
              <button
                key={l}
                type="button"
                onClick={() => rating.pickLabel(l)}
                disabled={saving}
                title={
                  active
                    ? `${l} — click again to clear the verdict (key ${i + 1})`
                    : `${l} (key ${i + 1})`
                }
                className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border-2 px-3 transition-all duration-200 disabled:cursor-wait ${
                  active
                    ? `${stop.fill} ${stop.edge} text-zinc-950 ${stop.glow}`
                    : "border-zinc-800 bg-zinc-900/40 text-zinc-300 hover:border-zinc-600 hover:bg-zinc-800/60 hover:text-white"
                }`}
              >
                {/* The scale has to be readable *before* anyone votes, so each
                    row always wears its own colour as a muted edge stripe. */}
                {!active && (
                  <span className={`absolute inset-y-0 left-0 w-2.5 ${stop.fill} opacity-60`} />
                )}
                <span
                  className={`text-center uppercase leading-tight tracking-wide ${
                    active ? "text-lg font-black" : "text-sm font-bold"
                  }`}
                >
                  {l}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div
            className={`shrink-0 text-center text-5xl font-black tabular-nums ${scoreColor(
              rating.slider
            )}`}
          >
            {Math.round(rating.slider)}
          </div>
          {/* The ramp is always full height and the unfilled part is masked from
              the top, so the mercury's color at any level matches the ramp at
              that level (a fill that just stretched a gradient would show green
              at 20). */}
          <div
            ref={trackRef}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              setFromPointer(e.clientY);
            }}
            onPointerMove={(e) => {
              if (e.buttons !== 0) setFromPointer(e.clientY);
            }}
            className="relative min-h-0 w-full flex-1 cursor-ns-resize overflow-hidden rounded-xl border-2 border-zinc-700 bg-zinc-900"
            role="slider"
            aria-label="Score (0-100)"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(rating.slider)}
            tabIndex={0}
          >
            <div className="absolute inset-0 bg-gradient-to-t from-red-600 via-amber-500 to-emerald-400" />
            <div
              className="absolute inset-x-0 top-0 bg-zinc-950/90 transition-[height] duration-150"
              style={{ height: `${100 - rating.slider}%` }}
            />
            <div
              className="absolute inset-x-0 h-1 bg-white shadow-[0_0_10px_rgba(255,255,255,0.8)] transition-[bottom] duration-150"
              style={{ bottom: `calc(${rating.slider}% - 2px)` }}
            />
            {[25, 50, 75].map((t) => (
              <div
                key={t}
                className="absolute inset-x-0 h-px bg-white/15"
                style={{ bottom: `${t}%` }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => rating.save({ finalScore: Math.round(rating.slider), scoreLabel: null })}
            disabled={saving || !rating.sliderDirty}
            className="shrink-0 rounded-lg bg-blue-600 py-2.5 text-base font-bold text-white hover:bg-blue-500 disabled:opacity-40"
          >
            {rating.hasScore ? "Update" : "Save"}
          </button>
        </div>
      )}

      <div className="mt-3 h-9 shrink-0 text-center">
        {saving ? (
          <span className="text-sm text-zinc-400">Saving…</span>
        ) : error ? (
          <span className="text-xs text-red-400">{error}</span>
        ) : rating.currentLabel ? (
          <>
            <div className="text-sm font-semibold capitalize text-zinc-300">
              {rating.currentLabel}
            </div>
            <div className="text-[10px] text-zinc-600">click it again to clear</div>
          </>
        ) : (
          <span className="text-sm text-zinc-600">Not rated yet</span>
        )}
      </div>

      {/* Submit feedback has to survive a glance: the whole rail flashes a badge
          rather than flipping a 12px "Saved ✓" nobody watching the stream sees. */}
      {justSaved && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="animate-score-pop flex items-center gap-2 rounded-full border-2 border-white/80 bg-zinc-950/95 px-5 py-3 text-lg font-black uppercase tracking-wider text-white shadow-2xl">
            <CheckCircle2 className="h-6 w-6 text-emerald-400" /> Saved
          </div>
        </div>
      )}
    </aside>
  );
}

