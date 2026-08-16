"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { MediaPicker, toArtifact, type MediaItem } from "@/components/MediaPicker";
import { TokenBudgetFields } from "@/components/TokenBudgetFields";
import { isAdminMode } from "@/lib/adminMode";
import { Trash2 } from "lucide-react";
import { CHALLENGE_TYPES, challengeTypeLabel, challengeTypeHint } from "@/lib/types";

type VersionBump = "major" | "minor";

const SCORING = ["numeric", "subjective"];
const MODES = [
  { value: "automatic", label: "Automatic", hint: "Runs via OpenRouter only" },
  { value: "manual", label: "Manual", hint: "Upload results (screenshots, videos, YouTube)" },
  { value: "both", label: "Both", hint: "Supports OpenRouter runs and manual uploads" },
] as const;

const CHAIN_MODES = [
  { value: "single", label: "Single", hint: "One submission, one response." },
  { value: "chat", label: "Chat", hint: "Multi-turn refinement; follow-ups carry history." },
  {
    value: "sampler",
    label: "Sampler",
    hint: "Resubmit same prompt fresh; observe distribution / bias.",
  },
] as const;

type Mode = (typeof MODES)[number]["value"];
type ChainMode = (typeof CHAIN_MODES)[number]["value"];

type ExistingArtifact = {
  id: string;
  type: string;
  label: string | null;
  url: string | null;
};

type ChallengeData = {
  id: string;
  slug: string;
  title: string;
  description: string;
  details: string | null;
  judgeNotes: string | null;
  type: string;
  category: string | null;
  mode: Mode;
  chainMode: ChainMode;
  openingPrompt: string | null;
  scoringMethod: string;
  maxScore: number;
  maxTurns: number;
  defaultMaxTokens: number | null;
  reviewMaxTokens: number | null;
  defaultReasoningEffort: string | null;
  reviewReasoningEffort: string | null;
  majorVersion: number;
  minorVersion: number;
  tags: { tag: { name: string } }[];
  artifacts: ExistingArtifact[];
};

export default function EditChallengePage() {
  const router = useRouter();
  const params = useParams<{ slug: string; cSlug: string }>();
  const benchmarkSlug = params.slug;
  const cSlug = params.cSlug;

  const [challenge, setChallenge] = useState<ChallengeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("automatic");
  const [chainMode, setChainMode] = useState<ChainMode>("single");
  const [type, setType] = useState<string>("text");
  const [scoringMethod, setScoringMethod] = useState<string>("numeric");
  const [existing, setExisting] = useState<ExistingArtifact[]>([]);
  const [newMedia, setNewMedia] = useState<MediaItem[]>([]);
  // Tracked separately so we can detect prompt edits and surface the
  // version-bump + changeNote inputs only when needed.
  const [openingPrompt, setOpeningPrompt] = useState<string>("");
  const [originalOpeningPrompt, setOriginalOpeningPrompt] = useState<string>("");
  const [versionBump, setVersionBump] = useState<VersionBump>("minor");
  const [changeNote, setChangeNote] = useState<string>("");

  useEffect(() => {
    fetch(`/api/challenges/${cSlug}`)
      .then((r) => r.json())
      .then((data: ChallengeData) => {
        setChallenge(data);
        setMode((data.mode as Mode) ?? "automatic");
        setChainMode((data.chainMode as ChainMode) ?? "single");
        setType(data.type ?? "text");
        setScoringMethod(data.scoringMethod ?? "numeric");
        setExisting(data.artifacts ?? []);
        setOpeningPrompt(data.openingPrompt ?? "");
        setOriginalOpeningPrompt(data.openingPrompt ?? "");
        setLoading(false);
      })
      .catch(() => {
        setError("Failed to load challenge");
        setLoading(false);
      });
  }, [cSlug]);

  if (!isAdminMode()) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-8">
        <p className="text-zinc-400">Not available in production.</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-8">
        <p className="text-zinc-400">Loading…</p>
      </div>
    );
  }

  if (!challenge) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-8">
        <p className="text-red-400">{error ?? "Challenge not found"}</p>
      </div>
    );
  }

  async function removeExisting(artifactId: string) {
    const res = await fetch(`/api/artifacts/${artifactId}`, { method: "DELETE" });
    if (res.ok) {
      setExisting((prev) => prev.filter((a) => a.id !== artifactId));
    } else {
      setError("Failed to remove media");
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!challenge) return;

    const form = new FormData(e.currentTarget);
    const tags = (form.get("tags") as string)
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const submittedPrompt = mode === "manual" ? null : openingPrompt;
    const promptChanged = mode !== "manual" && openingPrompt !== originalOpeningPrompt;

    if (promptChanged && !changeNote.trim()) {
      setError("Opening prompt changed — please describe what changed before saving.");
      return;
    }

    setSaving(true);
    setError(null);

    const defaultMaxTurns = chainMode === "single" ? 1 : chainMode === "chat" ? 5 : 50;
    const submittedMaxTurns =
      chainMode === "single" ? 1 : Number(form.get("maxTurns")) || defaultMaxTurns;

    const body: Record<string, unknown> = {
      title: form.get("title"),
      description: form.get("description"),
      details: form.get("details") || null,
      judgeNotes: form.get("judgeNotes") || null,
      mode,
      chainMode,
      type,
      category: form.get("category") || null,
      openingPrompt: submittedPrompt,
      scoringMethod,
      maxScore: Number(form.get("maxScore")) || 100,
      maxTurns: submittedMaxTurns,
      // Empty means "clear it, use the app default" — the route reads null and ""
      // the same way, so a blanked field is a deliberate reset rather than a 400.
      defaultMaxTokens: (form.get("defaultMaxTokens") as string) || null,
      reviewMaxTokens: (form.get("reviewMaxTokens") as string) || null,
      // Same reset semantics: blank clears it back to the provider default.
      defaultReasoningEffort: (form.get("defaultReasoningEffort") as string) || null,
      reviewReasoningEffort: (form.get("reviewReasoningEffort") as string) || null,
      tags,
    };

    if (promptChanged) {
      body.versionBump = versionBump;
      body.changeNote = changeNote.trim();
    }

    try {
      const res = await fetch(`/api/challenges/${challenge.slug}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Failed to update challenge");
      }

      if (newMedia.length > 0) {
        const artRes = await fetch(`/api/challenges/${challenge.slug}/artifacts`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ artifacts: newMedia.map(toArtifact) }),
        });
        if (!artRes.ok) {
          const data = await artRes.json();
          throw new Error(data.error ?? "Failed to upload new media");
        }
      }

      router.push(`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}`);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setSaving(false);
    }
  }

  const defaultTags = challenge.tags.map((t) => t.tag.name).join(", ");

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-3xl font-bold mb-1">Edit Challenge</h1>
      <p className="text-sm text-zinc-500 mb-8">{challenge.title}</p>

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="rounded-md bg-red-500/10 border border-red-500/30 p-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <Field
          label="Title"
          name="title"
          required
          placeholder="E.g., Creative Short Story"
          defaultValue={challenge.title}
        />

        <Field
          label="Description (short, for lists)"
          name="description"
          required
          multiline
          rows={4}
          placeholder="Supports Markdown."
          defaultValue={challenge.description}
        />

        <Field
          label="Details (scoring criteria)"
          name="details"
          multiline
          rows={8}
          placeholder="Supports Markdown. Long-form notes on what makes a good, mediocre, or bad response."
          defaultValue={challenge.details ?? ""}
        />

        <Field
          label="Judge notes / answer key (never published)"
          name="judgeNotes"
          multiline
          rows={8}
          placeholder="Supports Markdown. Ground truth for the Round Review judge — the actual answers, and anything it must not conclude on its own. Stripped from db:publish-snapshot, so unlike Details it never reaches the public site."
          defaultValue={challenge.judgeNotes ?? ""}
        />

        <div>
          <label className="block text-sm font-medium text-zinc-300 mb-2">Mode</label>
          <div className="grid grid-cols-3 gap-2">
            {MODES.map((m) => (
              <button
                type="button"
                key={m.value}
                onClick={() => setMode(m.value)}
                className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  mode === m.value
                    ? "border-blue-500 bg-blue-500/10 text-zinc-100"
                    : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                }`}
              >
                <div className="font-medium">{m.label}</div>
                <div className="text-xs text-zinc-500 mt-0.5">{m.hint}</div>
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-zinc-300 mb-2">Chain</label>
          <div className="grid grid-cols-3 gap-2">
            {CHAIN_MODES.map((c) => (
              <button
                type="button"
                key={c.value}
                onClick={() => setChainMode(c.value)}
                className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  chainMode === c.value
                    ? "border-blue-500 bg-blue-500/10 text-zinc-100"
                    : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                }`}
              >
                <div className="font-medium">{c.label}</div>
                <div className="text-xs text-zinc-500 mt-0.5">{c.hint}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <SelectField
            label="Type"
            value={type}
            onChange={setType}
            options={CHALLENGE_TYPES}
            optionLabel={challengeTypeLabel}
            optionTitle={challengeTypeHint}
          />
          <SelectField
            label="Scoring Method"
            value={scoringMethod}
            onChange={setScoringMethod}
            options={SCORING}
          />
        </div>

        <Field
          label="Category"
          name="category"
          placeholder="E.g., creative-writing, logic, visual"
          defaultValue={challenge.category ?? ""}
        />

        {mode !== "manual" && (
          <div>
            <div className="flex items-center justify-between mb-1">
              <label htmlFor="openingPrompt" className="block text-sm font-medium text-zinc-300">
                Opening prompt
              </label>
              <span className="text-xs text-zinc-500">
                Current: <span className="font-mono">v{challenge.majorVersion}.{challenge.minorVersion}</span>
              </span>
            </div>
            <textarea
              id="openingPrompt"
              name="openingPrompt"
              required
              rows={8}
              placeholder="Supports Markdown. The first user message sent to the model."
              value={openingPrompt}
              onChange={(e) => setOpeningPrompt(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono"
            />
            {openingPrompt !== originalOpeningPrompt && (
              <PromptChangeBlock
                challenge={challenge}
                versionBump={versionBump}
                onBumpChange={setVersionBump}
                changeNote={changeNote}
                onNoteChange={setChangeNote}
              />
            )}
          </div>
        )}

        <div
          className={`grid gap-4 ${
            chainMode === "single"
              ? "grid-cols-1"
              : "grid-cols-2"
          }`}
        >
          <Field
            label="Max score"
            name="maxScore"
            type="number"
            defaultValue={String(challenge.maxScore)}
          />
          {chainMode === "chat" && (
            <Field
              label="Max turns"
              name="maxTurns"
              type="number"
              placeholder="Conversation length cap"
              defaultValue={String(challenge.maxTurns)}
            />
          )}
          {chainMode === "sampler" && (
            <Field
              label="Max samples"
              name="maxTurns"
              type="number"
              placeholder="Safety cap on resubmissions"
              defaultValue={String(challenge.maxTurns)}
            />
          )}
        </div>

        <TokenBudgetFields
          defaultMaxTokens={challenge.defaultMaxTokens}
          reviewMaxTokens={challenge.reviewMaxTokens}
          defaultReasoningEffort={challenge.defaultReasoningEffort}
          reviewReasoningEffort={challenge.reviewReasoningEffort}
        />

        <Field
          label="Tags"
          name="tags"
          placeholder="Comma-separated: creative, writing, gpt"
          defaultValue={defaultTags}
        />

        {existing.length > 0 && (
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-2">
            <div className="text-sm font-medium text-zinc-200">Existing media</div>
            <ul className="space-y-1.5">
              {existing.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs"
                >
                  <span className="flex items-center gap-2 min-w-0 truncate">
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono uppercase text-zinc-400">
                      {a.type}
                    </span>
                    <span className="truncate text-zinc-300">{a.label ?? a.url ?? a.id}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => removeExisting(a.id)}
                    className="text-zinc-500 hover:text-red-400"
                    aria-label="Remove"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-zinc-500">Removals happen immediately.</p>
          </div>
        )}

        <MediaPicker
          items={newMedia}
          onChange={setNewMedia}
          uploadPrefix="challenges"
          title="Add new media"
          hint="Uploaded on save."
        />

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
          <button
            type="button"
            onClick={() => router.push(`/benchmarks/${benchmarkSlug}/challenges/${cSlug}`)}
            className="rounded-md border border-zinc-700 bg-zinc-800 px-4 py-2.5 text-sm font-medium text-zinc-300 hover:bg-zinc-700 transition-colors"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({
  label,
  name,
  required,
  multiline,
  rows,
  type = "text",
  placeholder,
  defaultValue,
}: {
  label: string;
  name: string;
  required?: boolean;
  multiline?: boolean;
  rows?: number;
  type?: string;
  placeholder?: string;
  defaultValue?: string;
}) {
  const cls =
    "w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 font-mono";

  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium text-zinc-300 mb-1">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={name}
          name={name}
          required={required}
          rows={rows ?? 3}
          placeholder={placeholder}
          defaultValue={defaultValue}
          className={cls}
        />
      ) : (
        <input
          id={name}
          name={name}
          type={type}
          required={required}
          placeholder={placeholder}
          defaultValue={defaultValue}
          className={cls.replace(" font-mono", "")}
        />
      )}
    </div>
  );
}

function PromptChangeBlock({
  challenge,
  versionBump,
  onBumpChange,
  changeNote,
  onNoteChange,
}: {
  challenge: { majorVersion: number; minorVersion: number };
  versionBump: VersionBump;
  onBumpChange: (b: VersionBump) => void;
  changeNote: string;
  onNoteChange: (s: string) => void;
}) {
  const nextMajor = `${challenge.majorVersion + 1}.0`;
  const nextMinor = `${challenge.majorVersion}.${challenge.minorVersion + 1}`;

  return (
    <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-3 space-y-3">
      <div className="text-xs font-medium text-amber-300">
        You changed the opening prompt — pick a version bump and describe the change.
        Existing runs keep pointing at the old version.
      </div>

      <div>
        <div className="text-xs text-zinc-400 mb-1.5">Bump</div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onBumpChange("minor")}
            className={`rounded-md border px-3 py-2 text-left text-xs transition-colors ${
              versionBump === "minor"
                ? "border-blue-500 bg-blue-500/10 text-zinc-100"
                : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
          >
            <div className="font-medium">
              Minor → <span className="font-mono">v{nextMinor}</span>
            </div>
            <div className="text-zinc-500 mt-0.5">Tweak / refinement</div>
          </button>
          <button
            type="button"
            onClick={() => onBumpChange("major")}
            className={`rounded-md border px-3 py-2 text-left text-xs transition-colors ${
              versionBump === "major"
                ? "border-blue-500 bg-blue-500/10 text-zinc-100"
                : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
          >
            <div className="font-medium">
              Major → <span className="font-mono">v{nextMajor}</span>
            </div>
            <div className="text-zinc-500 mt-0.5">Substantial rework</div>
          </button>
        </div>
      </div>

      <div>
        <label htmlFor="changeNote" className="block text-xs text-zinc-400 mb-1">
          What changed <span className="text-amber-400">*</span>
        </label>
        <textarea
          id="changeNote"
          rows={2}
          required
          placeholder="e.g., add black-and-white requirement to image prompt"
          value={changeNote}
          onChange={(e) => onNoteChange(e.target.value)}
          className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
        />
      </div>
    </div>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  optionLabel,
  optionTitle,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly string[];
  /** Display name for an option value. Defaults to capitalising the value. */
  optionLabel?: (value: string) => string;
  optionTitle?: (value: string) => string | undefined;
}) {
  return (
    <div>
      <label className="block text-sm font-medium text-zinc-300 mb-1">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
      >
        {options.map((opt) => (
          <option key={opt} value={opt} title={optionTitle?.(opt)}>
            {optionLabel ? optionLabel(opt) : opt.charAt(0).toUpperCase() + opt.slice(1)}
          </option>
        ))}
      </select>
    </div>
  );
}
