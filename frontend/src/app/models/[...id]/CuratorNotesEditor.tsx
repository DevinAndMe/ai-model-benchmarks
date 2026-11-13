"use client";

import { useState } from "react";
import { NotebookPen, Check, Loader2 } from "lucide-react";
import { Markdown } from "@/components/Markdown";

// Where our own knowledge about a model gets written.
//
// It exists because OpenRouter's description is truncated mid-sentence for most
// of the catalog and there is no fuller copy to fetch — the /endpoints route
// returns the same short text. So anything substantive to say about a model on
// stream has to be written here. Kept strictly separate from OpenRouter's own
// fields: those get overwritten by db:sync-models, these never do.

type Props = {
  modelId: string;
  initialSummary: string | null;
  initialNote: string | null;
};

export function CuratorNotesEditor({ modelId, initialSummary, initialNote }: Props) {
  const [summary, setSummary] = useState(initialSummary ?? "");
  const [note, setNote] = useState(initialNote ?? "");
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);

  const dirty = summary !== (initialSummary ?? "") || note !== (initialNote ?? "");

  async function save() {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const res = await fetch("/api/admin/models", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: modelId, curatorSummary: summary, curatorNote: note }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j.error ?? `HTTP ${res.status}`);
      }
      setSaved(true);
      // The arena reads these from the catalog it loaded at mount, so a note
      // written here shows up there on its next load — say so rather than
      // letting it look like the save didn't take.
      setTimeout(() => setSaved(false), 4000);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-8">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <NotebookPen className="h-4 w-4 text-amber-400" />
          Our notes
        </h2>
        <button
          type="button"
          onClick={() => setPreview((p) => !p)}
          className="text-xs text-zinc-400 hover:text-zinc-200"
        >
          {preview ? "Edit" : "Preview"}
        </button>
      </div>

      <p className="mb-3 text-xs text-zinc-500">
        Shown above OpenRouter&apos;s description in the arena info panel and on this page.
        Survives <code className="font-mono text-zinc-400">pnpm db:sync-models</code> — unlike
        anything OpenRouter owns.
      </p>

      {preview ? (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-4">
          {summary && (
            <p className="text-sm font-medium leading-relaxed text-zinc-100">{summary}</p>
          )}
          {note && (
            <div className="mt-2 text-sm leading-relaxed text-zinc-300">
              <Markdown>{note}</Markdown>
            </div>
          )}
          {!summary && !note && (
            <p className="text-sm italic text-zinc-500">Nothing written yet.</p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <label
              htmlFor="curator-summary"
              className="mb-1 block text-xs uppercase tracking-wide text-zinc-500"
            >
              One-liner — the sentence you&apos;d say out loud
            </label>
            <input
              id="curator-summary"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g. Fast Chinese vision model; watch the frames, it can't hear."
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/50 focus:outline-none"
            />
          </div>
          <div>
            <label
              htmlFor="curator-note"
              className="mb-1 block text-xs uppercase tracking-wide text-zinc-500"
            >
              Longer observations (Markdown)
            </label>
            <textarea
              id="curator-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={8}
              placeholder={"What you've noticed running it — where it's strong, how it fails, quirks worth calling out."}
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-2 font-mono text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/50 focus:outline-none"
            />
          </div>
        </div>
      )}

      <div className="mt-3 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="inline-flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm font-medium text-amber-200 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {saving ? "Saving..." : "Save notes"}
        </button>
        {saved && (
          <span className="text-sm text-emerald-400">
            Saved — reload the arena to pick it up there.
          </span>
        )}
        {!saved && dirty && <span className="text-xs text-zinc-500">Unsaved changes</span>}
        {error && <span className="text-sm text-red-400">{error}</span>}
      </div>
    </section>
  );
}
