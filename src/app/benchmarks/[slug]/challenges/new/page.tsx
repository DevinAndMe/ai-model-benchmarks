"use client";

import { useState, useEffect } from "react";
import { useRouter, useParams } from "next/navigation";

const TYPES = ["text", "image", "tts", "video", "code", "other"];
const SCORING = ["numeric", "subjective"];

export default function NewChallengePage() {
  const router = useRouter();
  const params = useParams<{ slug: string }>();
  const benchmarkSlug = params.slug;
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [benchmarkId, setBenchmarkId] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/api/benchmarks/${benchmarkSlug}`)
      .then((r) => r.json())
      .then((data) => setBenchmarkId(data.id))
      .catch(() => setError("Failed to load benchmark"));
  }, [benchmarkSlug]);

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

    const body = {
      title: form.get("title"),
      description: form.get("description"),
      type: form.get("type"),
      category: form.get("category") || null,
      promptTemplate: form.get("promptTemplate"),
      scoringMethod: form.get("scoringMethod"),
      maxScore: Number(form.get("maxScore")) || 100,
      maxAttempts: Number(form.get("maxAttempts")) || 1,
      retryPenaltyPct: Number(form.get("retryPenaltyPct")) || 10,
      benchmarkId,
      tags,
    };

    try {
      const res = await fetch("/api/challenges", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Failed to create challenge");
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
          label="Description"
          name="description"
          required
          multiline
          placeholder="What does this challenge test? What should models produce?"
        />

        <div className="grid grid-cols-2 gap-4">
          <SelectField label="Type" name="type" options={TYPES} />
          <SelectField label="Scoring Method" name="scoringMethod" options={SCORING} />
        </div>

        <Field
          label="Category"
          name="category"
          placeholder="E.g., creative-writing, logic, visual"
        />

        <Field
          label="Prompt Template"
          name="promptTemplate"
          required
          multiline
          rows={6}
          placeholder="The exact prompt sent to models. Use {{variable}} for dynamic parts."
        />

        <div className="grid grid-cols-3 gap-4">
          <Field label="Max Score" name="maxScore" type="number" defaultValue="100" />
          <Field label="Max Attempts" name="maxAttempts" type="number" defaultValue="1" />
          <Field label="Retry Penalty %" name="retryPenaltyPct" type="number" defaultValue="10" />
        </div>

        <Field label="Tags" name="tags" placeholder="Comma-separated: creative, writing, gpt" />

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
}: {
  label: string;
  name: string;
  options: string[];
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
          <option key={opt} value={opt}>
            {opt.charAt(0).toUpperCase() + opt.slice(1)}
          </option>
        ))}
      </select>
    </div>
  );
}
