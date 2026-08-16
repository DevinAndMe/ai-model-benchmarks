"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { MediaPicker, toArtifact, type MediaItem } from "@/components/MediaPicker";
import { TokenBudgetFields } from "@/components/TokenBudgetFields";
import { isAdminMode } from "@/lib/adminMode";
import { CHALLENGE_TYPES, challengeTypeLabel, challengeTypeHint } from "@/lib/types";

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

export default function NewChallengePage() {
  const router = useRouter();
  const params = useParams<{ slug: string }>();
  const benchmarkSlug = params.slug;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [benchmarkId, setBenchmarkId] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("automatic");
  const [chainMode, setChainMode] = useState<ChainMode>("single");
  const [media, setMedia] = useState<MediaItem[]>([]);

  useEffect(() => {
    fetch(`/api/benchmarks/${benchmarkSlug}`)
      .then((r) => r.json())
      .then((data) => setBenchmarkId(data.id))
      .catch(() => setError("Failed to load benchmark"));
  }, [benchmarkSlug]);

  if (!isAdminMode()) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-8">
        <p className="text-zinc-400">Not available in production.</p>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!benchmarkId) return;
    setSaving(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const tags = (form.get("tags") as string)
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const openingPrompt = (form.get("openingPrompt") as string) || "";

    // Defaults per chainMode when the field isn't shown.
    const defaultMaxTurns = chainMode === "single" ? 1 : chainMode === "chat" ? 5 : 50;
    const submittedMaxTurns =
      chainMode === "single" ? 1 : Number(form.get("maxTurns")) || defaultMaxTurns;

    const body = {
      title: form.get("title"),
      description: form.get("description"),
      details: form.get("details") || null,
      judgeNotes: form.get("judgeNotes") || null,
      mode,
      chainMode,
      type: form.get("type"),
      category: form.get("category") || null,
      openingPrompt: mode === "manual" ? null : openingPrompt,
      scoringMethod: form.get("scoringMethod"),
      maxScore: Number(form.get("maxScore")) || 100,
      maxTurns: submittedMaxTurns,
      // Blank means "use the app default"; the route treats "" as null.
      defaultMaxTokens: (form.get("defaultMaxTokens") as string) || null,
      reviewMaxTokens: (form.get("reviewMaxTokens") as string) || null,
      // Blank means "send no reasoning field, take each provider's default".
      defaultReasoningEffort: (form.get("defaultReasoningEffort") as string) || null,
      reviewReasoningEffort: (form.get("reviewReasoningEffort") as string) || null,
      benchmarkId,
      tags,
      artifacts: media.map(toArtifact),
    };

    try {
      const res = await fetch("/api/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        // An unhandled server error returns HTML, not JSON — don't let the
        // parse failure replace the real status in the message.
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? `Failed to create challenge (HTTP ${res.status})`);
      }

      const challenge = await res.json();
      router.push(`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-8">
      <h1 className="text-3xl font-bold mb-8">New Challenge</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="rounded-md bg-red-500/10 border border-red-500/30 p-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <Field label="Title" name="title" required placeholder="E.g., Creative Short Story" />

        <Field
          label="Description (short, for lists)"
          name="description"
          required
          multiline
          rows={4}
          placeholder="Supports Markdown. One-to-two sentence summary shown in challenge lists."
        />

        <Field
          label="Details (scoring criteria)"
          name="details"
          multiline
          rows={8}
          placeholder="Supports Markdown. Long-form notes on what makes a good, mediocre, or bad response."
        />

        <Field
          label="Judge notes / answer key (never published)"
          name="judgeNotes"
          multiline
          rows={8}
          placeholder="Supports Markdown. Ground truth for the Round Review judge — the actual answers, and anything it must not conclude on its own. Stripped from db:publish-snapshot, so unlike Details it never reaches the public site."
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
            name="type"
            options={CHALLENGE_TYPES}
            optionLabel={challengeTypeLabel}
            optionTitle={challengeTypeHint}
          />
          <SelectField label="Scoring Method" name="scoringMethod" options={SCORING} />
        </div>

        <Field
          label="Category"
          name="category"
          placeholder="E.g., creative-writing, logic, visual"
        />

        {mode !== "manual" && (
          <Field
            label="Opening prompt"
            name="openingPrompt"
            required
            multiline
            rows={8}
            placeholder="Supports Markdown. The first user message sent to the model. For multi-turn challenges this is just the opener — follow-up turns are captured per run."
          />
        )}

        <div
          className={`grid gap-4 ${
            chainMode === "single" ? "grid-cols-1" : "grid-cols-2"
          }`}
        >
          <Field label="Max score" name="maxScore" type="number" defaultValue="100" />
          {chainMode === "chat" && (
            <Field
              label="Max turns"
              name="maxTurns"
              type="number"
              defaultValue="5"
              placeholder="Conversation length cap"
            />
          )}
          {chainMode === "sampler" && (
            <Field
              label="Max samples"
              name="maxTurns"
              type="number"
              defaultValue="50"
              placeholder="Safety cap on resubmissions"
            />
          )}
        </div>

        <TokenBudgetFields />

        <Field label="Tags" name="tags" placeholder="Comma-separated: creative, writing, gpt" />

        <MediaPicker
          items={media}
          onChange={setMedia}
          uploadPrefix="challenges"
          title="Challenge media (optional)"
          hint="Screenshots, videos, or YouTube clips that illustrate the goal."
        />

        <button
          type="submit"
          disabled={saving || !benchmarkId}
          className="w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50 transition-colors"
        >
          {saving ? "Creating..." : "Create Challenge"}
        </button>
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
    "w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500";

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
          className={cls}
        />
      )}
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
  optionLabel,
  optionTitle,
}: {
  label: string;
  name: string;
  options: readonly string[];
  /** Display name for an option value. Defaults to capitalising the value. */
  optionLabel?: (value: string) => string;
  optionTitle?: (value: string) => string | undefined;
}) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-medium text-zinc-300 mb-1">
        {label}
      </label>
      <select
        id={name}
        name={name}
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
