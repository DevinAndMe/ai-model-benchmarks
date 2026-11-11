"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { ScoreBadge } from "@/components/ScoreBadge";
import {
  SUBJECTIVE_LABELS,
  SUBJECTIVE_SCALE,
  type SubjectiveLabel,
  numericToSubjective,
  scoreBgColor,
  scoreColor,
  AUTO_GRADE_PREFIX as AUTO_PREFIX,
  REPLACED_AUTO_MARKER,
  handGradeNotes,
} from "@/lib/scoring";

// The score pill, clickable: opens a window that says why the run got its grade.
//
// For an auto-grade (`pnpm grade-apply`) that is the "Why <label>" line, the
// per-check findings numbered like the challenge's scoring guide, the guide
// itself, and the screenshots grade-capture took of this run's page. A hand
// grade shows its note, if it has one, and the guide.
//
// With `onRegrade`, the scale in the window is clickable: picking a label
// (the current one included, to keep the grade but make it yours) saves it as a
// hand grade. handGradeNotes drops the AUTO marker, so grade-apply leaves the
// run alone from then on, and keeps the auto-grade's findings under it.
//
// Evidence comes from /api/admin/grading, which reads the local data/grading
// folder and does not exist on the public deploy; there the window shows the
// notes alone.


export type RegradeFn = (payload: {
  finalScore: number;
  scoreLabel: string;
  scoreNotes: string | null;
}) => Promise<void>;

type Check = { n: string; mark: "pass" | "miss" | "unclear" | null; text: string };

type ParsedNotes = {
  auto: boolean;
  /** A hand grade that replaced an auto-grade; its checks are the auto-grade's. */
  replacedAuto: boolean;
  gradedOn: string | null;
  why: string | null;
  checks: Check[];
  other: string[];
};

function parseNotes(raw: string | null | undefined): ParsedNotes {
  const out: ParsedNotes = { auto: false, replacedAuto: false, gradedOn: null, why: null, checks: [], other: [] };
  if (!raw?.trim()) return out;
  let text = raw.trim();
  out.replacedAuto = text.includes(`\n${REPLACED_AUTO_MARKER}:`);
  if (text.startsWith(AUTO_PREFIX)) {
    out.auto = true;
    const firstLine = text.split("\n", 1)[0];
    out.gradedOn = firstLine.slice(AUTO_PREFIX.length).trim() || null;
    text = text.slice(firstLine.length).trim();
  }
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const why = line.match(/^Why [^:]+:\s*(.*)$/i);
    if (why) {
      out.why = why[1];
      continue;
    }
    const check = line.match(/^(\d+)[.)]?\s+(.*)$/);
    if (check) {
      let body = check[2];
      let mark: Check["mark"] = null;
      const lead = body.match(/^(✓|✗|\?)\s*/);
      if (lead) {
        mark = lead[1] === "✓" ? "pass" : lead[1] === "✗" ? "miss" : "unclear";
        body = body.slice(lead[0].length);
      }
      out.checks.push({ n: check[1], mark, text: body });
      continue;
    }
    // A continuation of the previous check, or free text on a hand grade.
    const last = out.checks.at(-1);
    if (last) last.text += ` ${line}`;
    else out.other.push(line);
  }
  return out;
}

type Capture = {
  dir: string;
  capturedAt: string;
  bytes: number | null;
  consoleErrors: number;
  scenarios: {
    name: string;
    fps: number | null;
    /** Mean pixel difference per frame pair, 0–255; under ~0.3 nothing moved. */
    motion: Record<string, number> | null;
    shots: { file: string; atMs: number | null }[];
  }[];
};

type Evidence = {
  challengeSlug: string;
  scoringGuide: string | null;
  version: string | null;
  capture: Capture | null;
};

const MARK_STYLE: Record<NonNullable<Check["mark"]>, { glyph: string; cls: string }> = {
  pass: { glyph: "✓", cls: "text-emerald-400" },
  miss: { glyph: "✗", cls: "text-rose-400" },
  unclear: { glyph: "?", cls: "text-amber-300" },
};

export function GradePill({
  score,
  label,
  notes,
  runId,
  model,
  size = "sm",
  onRegrade,
}: {
  score: number | null;
  label?: string | null;
  notes?: string | null;
  runId?: string;
  model: string;
  size?: "sm" | "md" | "lg";
  /** Saves a hand grade; without it the scale in the window is display-only. */
  onRegrade?: RegradeFn;
}) {
  const [open, setOpen] = useState(false);
  const parsed = parseNotes(notes);

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={parsed.auto ? "Auto-graded: click for the reasons" : "Click for the grading notes"}
        className="inline-flex items-center gap-1 rounded-full hover:ring-1 hover:ring-zinc-500"
      >
        <ScoreBadge score={score} label={label} size={size} />
        {parsed.auto && (
          <span className="rounded bg-sky-500/15 px-1 text-[10px] font-semibold text-sky-300">
            AUTO
          </span>
        )}
      </button>
      {open &&
        createPortal(
          <GradeModal
            score={score}
            label={label ?? (score != null ? numericToSubjective(score) : null)}
            parsed={parsed}
            rawNotes={notes ?? null}
            runId={runId}
            model={model}
            onRegrade={onRegrade}
            onClose={() => setOpen(false)}
          />,
          document.body
        )}
    </>
  );
}

function GradeModal({
  score,
  label,
  parsed,
  rawNotes,
  runId,
  model,
  onRegrade,
  onClose,
}: {
  score: number | null;
  label: string | null;
  parsed: ParsedNotes;
  rawNotes: string | null;
  runId?: string;
  model: string;
  onRegrade?: RegradeFn;
  onClose: () => void;
}) {
  // The label picked on the scale and waiting for Save, with an optional reason.
  const [pick, setPick] = useState<SubjectiveLabel | null>(null);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  async function saveHandGrade() {
    if (!onRegrade || !pick) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onRegrade({
        finalScore: SUBJECTIVE_SCALE[pick],
        scoreLabel: pick,
        scoreNotes: handGradeNotes(rawNotes, pick, reason),
      });
      setPick(null);
      setReason("");
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : "Could not save the grade.");
    } finally {
      setSaving(false);
    }
  }

  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);
  const [zoomed, setZoomed] = useState<string | null>(null);

  useEffect(() => {
    if (!runId) return;
    let cancelled = false;
    fetch(`/api/admin/grading?runId=${encodeURIComponent(runId)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 404 ? "not available here" : `HTTP ${res.status}`);
        return (await res.json()) as Evidence;
      })
      .then((data) => !cancelled && setEvidence(data))
      .catch((err) => !cancelled && setEvidenceError(err instanceof Error ? err.message : String(err)));
    return () => {
      cancelled = true;
    };
  }, [runId]);

  // Capture phase on window, and stopped there: the large view underneath
  // closes on Escape too, and one keypress should close one window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      if (zoomed) setZoomed(null);
      else if (pick) setPick(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, zoomed, pick]);

  const shotUrl = (file: string) =>
    evidence?.capture
      ? `/api/admin/grading/file?challenge=${encodeURIComponent(evidence.challengeSlug)}&dir=${encodeURIComponent(
          evidence.capture.dir
        )}&file=${encodeURIComponent(file)}`
      : "";

  const passes = parsed.checks.filter((c) => c.mark === "pass").length;
  const untested = parsed.checks.filter((c) => c.mark === "unclear").length;
  const marked = parsed.checks.some((c) => c.mark);

  return (
    <div
      className="fixed inset-0 z-[130] flex items-start justify-center overflow-y-auto bg-black/75 p-4 sm:p-8"
      // React events bubble through portals to the component tree, so a click
      // in here would otherwise reach the large view's own backdrop handler.
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        className="w-full max-w-4xl rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-zinc-800 px-5 py-4">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold text-zinc-100">Why this grade</h2>
            <p className="mt-0.5 truncate text-sm text-zinc-400">
              {model}
              {" · "}
              {parsed.auto
                ? `auto-graded by Claude Code from screenshots${parsed.gradedOn ? `, ${parsed.gradedOn}` : ""}`
                : parsed.replacedAuto
                  ? "graded by hand, replacing an auto-grade"
                  : rawNotes
                    ? "graded by hand"
                    : "graded by hand, no note"}
              {evidence?.version ? ` · challenge v${evidence.version}` : ""}
            </p>
          </div>
          <ScoreBadge score={score} label={label} size="lg" />
          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 px-5 py-5">
          {/* The scale, so 50 vs 85 reads as two steps on a six-step ladder.
              With onRegrade each step is a button that sets a hand grade. */}
          <div>
            <div className="flex flex-wrap gap-1.5">
              {SUBJECTIVE_LABELS.map((l) => {
                const value = SUBJECTIVE_SCALE[l];
                const current = l === label;
                const picked = l === pick;
                const cls = `rounded-full border px-2.5 py-0.5 text-xs capitalize ${
                  current || picked ? `${scoreBgColor(value)} font-semibold` : "border-zinc-800 text-zinc-500"
                } ${picked ? "ring-2 ring-sky-400" : ""}`;
                const body = (
                  <>
                    <span className={current || picked ? scoreColor(value) : ""}>{value}</span> {l}
                  </>
                );
                return onRegrade ? (
                  <button
                    key={l}
                    type="button"
                    onClick={() => {
                      setPick(l);
                      setSaveError(null);
                    }}
                    title={
                      current && parsed.auto
                        ? "Keep this grade as your own"
                        : current
                          ? "Your current grade"
                          : `Grade this ${l} yourself`
                    }
                    className={`${cls} hover:border-zinc-500 hover:text-zinc-200`}
                  >
                    {body}
                  </button>
                ) : (
                  <span key={l} className={cls}>
                    {body}
                  </span>
                );
              })}
            </div>
            {onRegrade && !pick && (
              <p className="mt-1.5 text-xs text-zinc-500">
                {parsed.auto
                  ? "Click a step to replace this auto-grade with your own grade (the current step keeps it, as yours)."
                  : "Click a step to change the grade."}
              </p>
            )}
            {onRegrade && pick && (
              <div className="mt-3 rounded-lg border border-sky-500/30 bg-sky-500/5 p-3">
                <p className="text-sm text-zinc-200">
                  Your grade: <span className="font-semibold capitalize">{pick}</span> ({SUBJECTIVE_SCALE[pick]})
                  {parsed.auto && label && (
                    <span className="text-zinc-400">, replacing the auto-grade ({label}). Its findings stay below.</span>
                  )}
                </p>
                <textarea
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void saveHandGrade();
                  }}
                  rows={2}
                  autoFocus
                  placeholder="Why, in a line (optional): e.g. the figure is too small to see in a normal window"
                  className="mt-2 w-full rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void saveHandGrade()}
                    disabled={saving}
                    className="rounded bg-sky-600 px-3 py-1 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
                  >
                    {saving ? "Saving…" : "Save as my grade"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPick(null)}
                    className="rounded px-3 py-1 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    Cancel
                  </button>
                  <span className="text-xs text-zinc-500">Ctrl+Enter saves</span>
                  {saveError && <span className="text-xs text-rose-400">{saveError}</span>}
                </div>
              </div>
            )}
          </div>

          <section>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Reason for {label ?? "this score"}
            </h3>
            {parsed.why ? (
              <p className="text-[15px] leading-relaxed text-zinc-100">{parsed.why}</p>
            ) : (
              <p className="text-sm text-zinc-400">
                {parsed.auto
                  ? "This grade has no reason line (graded before reasons were required). The findings per check are below."
                  : rawNotes
                    ? "See the note below."
                    : "No note was saved with this grade."}
              </p>
            )}
          </section>

          {parsed.checks.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                {parsed.replacedAuto ? "The replaced auto-grade's checks" : "Checks from the scoring guide"}
                {marked && (
                  <span className="ml-2 normal-case tracking-normal text-zinc-400">
                    {passes} of {parsed.checks.length} passed
                    {untested > 0 && `, ${untested} not tested`}
                  </span>
                )}
              </h3>
              <ol className="space-y-2">
                {parsed.checks.map((c) => (
                  <li key={c.n} className="flex gap-3 text-sm leading-relaxed text-zinc-200">
                    <span className="w-5 shrink-0 text-right font-mono text-zinc-500">{c.n}</span>
                    {c.mark && (
                      <span className={`w-4 shrink-0 font-bold ${MARK_STYLE[c.mark].cls}`}>
                        {MARK_STYLE[c.mark].glyph}
                      </span>
                    )}
                    <span className="min-w-0">{c.text}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {parsed.other.length > 0 && (
            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Note
              </h3>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-zinc-200">
                {parsed.other.join("\n")}
              </p>
            </section>
          )}

          {evidence?.capture && (
            <section>
              <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Screenshots from the capture
                <span className="ml-2 normal-case tracking-normal text-zinc-400">
                  {new Date(evidence.capture.capturedAt).toLocaleString("en-US")}
                  {evidence.capture.bytes != null && ` · page ${evidence.capture.bytes.toLocaleString("en-US")} bytes`}
                  {` · ${evidence.capture.consoleErrors} console error${evidence.capture.consoleErrors === 1 ? "" : "s"}`}
                </span>
              </h3>
              <div className="space-y-3">
                {evidence.capture.scenarios.map((s) => (
                  <div key={s.name}>
                    <p className="mb-1 text-xs text-zinc-400">
                      <span className="font-medium text-zinc-300">{s.name}</span>
                      {s.fps != null && ` · ${Math.round(s.fps)} fps`}
                      {s.motion &&
                        Object.keys(s.motion).length > 0 &&
                        ` · motion ${Object.entries(s.motion)
                          .map(([k, v]) => `${k} ${Number(v).toFixed(2)}`)
                          .join(", ")}`}
                    </p>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {s.shots.map((shot) => (
                        <button
                          key={shot.file}
                          type="button"
                          onClick={() => setZoomed(shot.file)}
                          className="group overflow-hidden rounded border border-zinc-800 bg-black text-left hover:border-zinc-500"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={shotUrl(shot.file)} alt={shot.file} className="aspect-video w-full object-contain" />
                          <span className="block truncate px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 group-hover:text-zinc-300">
                            {shot.file}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          {runId && !evidence && !evidenceError && (
            <p className="text-xs text-zinc-500">Loading screenshots and scoring guide…</p>
          )}
          {evidence && !evidence.capture && parsed.auto && (
            <p className="text-xs text-zinc-500">
              No capture of this run is left in data/grading (re-run grade-capture to see it).
            </p>
          )}
          {evidenceError && (
            <p className="text-xs text-zinc-500">Screenshots and scoring guide: {evidenceError}.</p>
          )}

          {evidence?.scoringGuide && (
            <details className="rounded border border-zinc-800 bg-zinc-900/40">
              <summary className="cursor-pointer px-3 py-2 text-xs font-semibold uppercase tracking-wide text-zinc-400 hover:text-zinc-200">
                Scoring guide (the numbered checks above refer to this)
              </summary>
              <p className="whitespace-pre-wrap px-3 pb-3 text-sm leading-relaxed text-zinc-300">
                {evidence.scoringGuide}
              </p>
            </details>
          )}
        </div>
      </div>

      {zoomed && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/90 p-4 cursor-zoom-out"
          onClick={(e) => {
            e.stopPropagation();
            setZoomed(null);
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={shotUrl(zoomed)} alt={zoomed} className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </div>
  );
}
