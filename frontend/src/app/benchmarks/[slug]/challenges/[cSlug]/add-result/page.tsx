"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";
import { MediaPicker, toArtifact, type MediaItem } from "@/components/MediaPicker";
import { TurnEditor, emptyTurn, type ManualTurn } from "@/components/TurnEditor";
import { isAdminMode } from "@/lib/adminMode";

const BILLING_MODES = [
  { value: "subscription", label: "Subscription", hint: "ChatGPT Plus, Claude Pro, etc." },
  { value: "api", label: "API / credits", hint: "Usage-metered" },
] as const;

type BillingMode = (typeof BILLING_MODES)[number]["value"];

export default function AddManualResultPage() {
  const router = useRouter();
  const params = useParams<{ slug: string; cSlug: string }>();
  const benchmarkSlug = params.slug;
  const cSlug = params.cSlug;

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [challenge, setChallenge] = useState<{
    id: string;
    title: string;
    mode: string;
    openingPrompt?: string | null;
  } | null>(null);
  const [billingMode, setBillingMode] = useState<BillingMode>("subscription");
  const [runDate, setRunDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [turns, setTurns] = useState<ManualTurn[]>([]);
  const [systemPrompt, setSystemPrompt] = useState<string>("");
  const [showSystemPrompt, setShowSystemPrompt] = useState(false);

  useEffect(() => {
    fetch(`/api/challenges/${cSlug}`)
      .then((r) => r.json())
      .then((data) =>
        setChallenge({
          id: data.id,
          title: data.title,
          mode: data.mode ?? "automatic",
          openingPrompt: data.openingPrompt ?? null,
        })
      )
      .catch(() => setError("Failed to load challenge"));
  }, [cSlug]);

  if (!isAdminMode()) {
    return (
      <div className="mx-auto max-w-2xl px-4 sm:px-6 lg:px-8 py-8">
        <p className="text-zinc-400">Not available in production.</p>
      </div>
    );
  }

  function prefillFromOpeningPrompt() {
    if (!challenge?.openingPrompt) return;
    if (turns.length === 0) {
      setTurns([{ userMessage: challenge.openingPrompt, response: "", media: [] }]);
    } else {
      setTurns(
        turns.map((t, i) =>
          i === 0 && !t.userMessage ? { ...t, userMessage: challenge.openingPrompt! } : t
        )
      );
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!challenge) return;

    const filledTurns = turns.filter(
      (t) => t.userMessage.trim() || t.response.trim() || t.media.length > 0
    );
    if (filledTurns.length === 0 && media.length === 0) {
      setError("Add at least one turn or a piece of session evidence (media).");
      return;
    }
    for (const t of filledTurns) {
      if (!t.userMessage.trim() || !t.response.trim()) {
        setError("Each turn needs both a user message and an assistant response.");
        return;
      }
    }

    setSaving(true);
    setError(null);

    const form = new FormData(e.currentTarget);
    const body = {
      challengeId: challenge.id,
      model: form.get("model"),
      runDate: runDate ? new Date(runDate).toISOString() : null,
      billingMode,
      manualNotes: form.get("manualNotes") || null,
      scoreLabel: form.get("scoreLabel") || null,
      finalScore: form.get("finalScore") ? Number(form.get("finalScore")) : null,
      systemPrompt: systemPrompt.trim() || null,
      turns: filledTurns.map((t) => ({
        userMessage: t.userMessage,
        response: t.response,
        artifacts: t.media.map(toArtifact),
      })),
      artifacts: media.map(toArtifact),
    };

    try {
      const res = await fetch("/api/runs/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Failed to save manual result");
      }
      const run = await res.json();
      router.push(`/benchmarks/${benchmarkSlug}/runs/${run.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-8">
      <div className="mb-6">
        <div className="text-sm text-zinc-500 mb-1">Manual result</div>
        <h1 className="text-3xl font-bold">{challenge?.title ?? "…"}</h1>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {error && (
          <div className="rounded-md bg-red-500/10 border border-red-500/30 p-3 text-sm text-red-400">
            {error}
          </div>
        )}

        <Field
          label="Model label"
          name="model"
          required
          placeholder='Free text. E.g., "ChatGPT Plus (GPT-5)", "Claude.ai (Sonnet 4.6)"'
        />

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-1">Run date</label>
            <input
              type="date"
              value={runDate}
              onChange={(e) => setRunDate(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
            />
            <p className="text-xs text-zinc-500 mt-1">
              When you actually did this session (ChatGPT history, screen recording date, etc.).
            </p>
          </div>
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">Billing</label>
            <div className="grid grid-cols-1 gap-2">
              {BILLING_MODES.map((b) => (
                <button
                  type="button"
                  key={b.value}
                  onClick={() => setBillingMode(b.value)}
                  className={`rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                    billingMode === b.value
                      ? "border-blue-500 bg-blue-500/10 text-zinc-100"
                      : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                  }`}
                >
                  <div className="font-medium">{b.label}</div>
                  <div className="text-xs text-zinc-500 mt-0.5">{b.hint}</div>
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-sm font-medium text-zinc-200">Conversation</div>
              <div className="text-xs text-zinc-500 mt-0.5">
                Record the exchange turn by turn. Leave empty if you’re only uploading evidence media.
              </div>
            </div>
            {challenge?.openingPrompt && (
              <button
                type="button"
                onClick={prefillFromOpeningPrompt}
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                Prefill turn 1 with opening prompt
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowSystemPrompt((x) => !x)}
            className="text-xs text-zinc-400 hover:text-zinc-200"
          >
            {showSystemPrompt ? "Hide" : "Add"} system prompt (optional)
          </button>
          {showSystemPrompt && (
            <textarea
              rows={3}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder='E.g. "You are a senior engineer…". Included as role:system in every turn’s stored messages[].'
              className="w-full rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          )}

          <TurnEditor turns={turns} onChange={setTurns} uploadPrefix={`runs/${cSlug}`} />

          {turns.length === 0 && (
            <button
              type="button"
              onClick={() => setTurns([emptyTurn()])}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600/80 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-600"
            >
              Start conversation
            </button>
          )}
        </div>

        <Field
          label="Session notes (free-text)"
          name="manualNotes"
          multiline
          rows={4}
          placeholder="Higher-level observations about the session — pacing, how it compared, any quirks. The turn-by-turn log above is the structured record."
        />

        <div className="grid grid-cols-2 gap-4">
          <Field
            label="Score label (optional)"
            name="scoreLabel"
            placeholder='E.g., "Excellent", "Mediocre", "Failed"'
          />
          <Field
            label="Final score (optional)"
            name="finalScore"
            type="number"
            placeholder="0–100"
          />
        </div>

        <MediaPicker
          items={media}
          onChange={setMedia}
          uploadPrefix={`runs/${cSlug}`}
          title="Session evidence (run-level)"
          hint="Screenshots, full-session recordings, or YouTube clips not tied to a specific turn."
        />

        <button
          type="submit"
          disabled={saving || !challenge}
          className="w-full rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-50 transition-colors"
        >
          {saving ? "Saving…" : "Save manual result"}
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
