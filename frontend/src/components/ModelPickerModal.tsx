"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Search, Plus } from "lucide-react";
import { normalizeChallengeType } from "@/lib/types";

export type PickedModel = {
  id: string;
  name: string;
  description: string;
  group: string | null;
  inputModalities: string[];
  outputModalities: string[];
  contextLength: number | null;
  pricing: Record<string, unknown>;
  isManual: boolean;
  availableOnOpenRouter: boolean;
  openrouterCreatedAt: string;
};

type Props = {
  open: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  challengeType: string;
};

// One shared instance for the "nothing loaded yet" case. A fresh `[]` literal
// would be a new reference on every render, which invalidates the useMemos
// below every single time.
const NO_MODELS: PickedModel[] = [];

// Challenge type → OpenRouter modality filters.
// "image"/"tts"/"video" filter by the OUTPUT the model must produce (generation).
// The vision types are the inverse: the model must ACCEPT media input and emit
// text — whether the image comes from an upload ("vision-image") or a grabbed
// video frame ("vision-frame") doesn't change the model requirements.
// "vision-clip" is the one that does: sending the whole clip needs *video*
// input, a far smaller set of models than image input.
// "other"/unknown → no filter (show everything).
function modalityFilters(type: string): { input?: string; output?: string } {
  // Retired stored values ("vision", "vision-video") map to their current type
  // here so a row that hasn't been re-synced still filters sanely.
  switch (normalizeChallengeType(type)) {
    case "image": return { output: "image" };
    case "tts": return { output: "audio" };
    case "video": return { output: "video" };
    case "vision-clip": return { input: "video", output: "text" };
    case "vision-image":
    case "vision-frame":
      return { input: "image", output: "text" };
    case "text":
    case "code":
      return { output: "text" };
    default:
      return {};
  }
}

export function ModelPickerModal({ open, onClose, onSelect, challengeType }: Props) {
  // Loaded/error state is keyed by the request params. loading/models/err are
  // derived from whether the stored key matches the current one, so the fetch
  // effect never needs a synchronous setState (react-hooks/set-state-in-effect).
  const [loaded, setLoaded] = useState<{ key: string; models: PickedModel[] } | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string>("all");
  const [showRetired, setShowRetired] = useState(false);
  const [addingManual, setAddingManual] = useState(false);

  const { input: inputModality, output: outputModality } = modalityFilters(challengeType);
  const requestKey = open
    ? `${inputModality ?? ""}|${outputModality ?? ""}|${showRetired ? 1 : 0}`
    : null;

  // Escape to close
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Load models when opened or modality changes
  useEffect(() => {
    if (!requestKey) return;
    let cancelled = false;
    const params = new URLSearchParams();
    if (outputModality) params.set("outputModality", outputModality);
    if (inputModality) params.set("inputModality", inputModality);
    if (showRetired) params.set("includeRetired", "1");
    params.set("limit", "1000");
    fetch(`/api/admin/models?${params.toString()}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: PickedModel[]) => {
        if (!cancelled) setLoaded({ key: requestKey, models: data });
      })
      .catch((e) => {
        if (!cancelled) {
          setFailure({ key: requestKey, message: e instanceof Error ? e.message : "Failed to load" });
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  const models = loaded && loaded.key === requestKey ? loaded.models : NO_MODELS;
  const err = failure && failure.key === requestKey ? failure.message : null;
  const loading = requestKey !== null && !err && (!loaded || loaded.key !== requestKey);

  const groups = useMemo(() => {
    const s = new Set<string>();
    for (const m of models) if (m.group) s.add(m.group);
    return Array.from(s).sort();
  }, [models]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (group !== "all" && m.group !== group) return false;
      if (!q) return true;
      return (
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [models, query, group]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="relative mt-16 w-full max-w-4xl rounded-lg border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-5 py-3">
          <div>
            <h2 className="text-base font-semibold">Select model</h2>
            <p className="text-xs text-zinc-500">
              {inputModality === "image"
                ? "Models that accept image input, newest first"
                : outputModality
                  ? `Models producing ${outputModality} output, newest first`
                  : "All models, newest first"}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-800 px-5 py-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, id, or description..."
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 pl-8 pr-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All groups</option>
            {groups.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
          <label className="inline-flex items-center gap-1.5 text-sm text-zinc-400 select-none cursor-pointer">
            <input
              type="checkbox"
              checked={showRetired}
              onChange={(e) => setShowRetired(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-zinc-600 bg-zinc-900 accent-blue-500"
            />
            Show retired
          </label>
          <button
            onClick={() => setAddingManual(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" />
            Enter manually
          </button>
        </div>

        {/* List */}
        <div className="max-h-[60vh] overflow-y-auto px-2 py-2">
          {loading && <div className="p-6 text-center text-sm text-zinc-500">Loading…</div>}
          {err && (
            <div className="m-4 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
              {err} — run{" "}
              <code className="rounded bg-zinc-800 px-1 py-0.5">pnpm db:sync-models</code> to
              populate the catalog.
            </div>
          )}
          {!loading && !err && filtered.length === 0 && (
            <div className="p-6 text-center text-sm text-zinc-500">No matches.</div>
          )}
          {!loading && !err &&
            filtered.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  onSelect(m.id);
                  onClose();
                }}
                className="w-full rounded-md px-3 py-2.5 text-left hover:bg-zinc-900 transition-colors"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-sm truncate">{m.name}</span>
                    {m.group && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono uppercase text-zinc-400 shrink-0">
                        {m.group}
                      </span>
                    )}
                    {m.isManual && (
                      <span className="rounded bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 text-[10px] uppercase text-amber-400 shrink-0">
                        manual
                      </span>
                    )}
                    {!m.availableOnOpenRouter && !m.isManual && (
                      <span className="rounded bg-zinc-700/40 border border-zinc-600/50 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400 shrink-0">
                        retired
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs text-zinc-500 shrink-0">
                    {m.contextLength && <span>{(m.contextLength / 1000).toFixed(0)}k ctx</span>}
                    <span className="font-mono">
                      {new Date(m.openrouterCreatedAt).toLocaleDateString()}
                    </span>
                  </div>
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-zinc-500">{m.id}</div>
                {m.description && (
                  <div className="mt-1 text-xs text-zinc-400 line-clamp-2">{m.description}</div>
                )}
              </button>
            ))}
        </div>

        {addingManual && (
          <ManualEntry
            onCancel={() => setAddingManual(false)}
            onCreated={(id) => {
              onSelect(id);
              onClose();
            }}
          />
        )}
      </div>
    </div>
  );
}

function ManualEntry({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (id: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    const form = new FormData(e.currentTarget);
    const body = {
      id: String(form.get("id") ?? "").trim(),
      name: String(form.get("name") ?? "").trim(),
      description: String(form.get("description") ?? ""),
      group: String(form.get("group") ?? "") || null,
      notes: String(form.get("notes") ?? "") || null,
    };
    if (!body.id || !body.name) {
      setErr("id and name are required");
      setSaving(false);
      return;
    }
    try {
      const res = await fetch("/api/admin/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Failed");
      }
      onCreated(body.id);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed");
      setSaving(false);
    }
  }

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 p-6">
      <form
        onSubmit={submit}
        className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-950 p-5 shadow-xl"
      >
        <h3 className="text-base font-semibold mb-1">Enter a model manually</h3>
        <p className="text-xs text-zinc-500 mb-4">
          For models not on OpenRouter (e.g., direct ChatGPT Plus, Claude.ai sessions).
        </p>

        {err && (
          <div className="mb-3 rounded-md border border-red-500/30 bg-red-500/10 p-2 text-xs text-red-400">
            {err}
          </div>
        )}

        <div className="space-y-3">
          <Field name="id" label="Model id" placeholder="e.g. openai/gpt-5-pro" required />
          <Field name="name" label="Display name" placeholder="e.g. GPT-5 Pro" required />
          <Field name="group" label="Group (optional)" placeholder="e.g. GPT, Claude" />
          <Field name="description" label="Description (optional)" multiline />
          <Field name="notes" label="Notes (optional)" placeholder="Why manual, source, etc." />
        </div>

        <div className="mt-5 flex gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save & select"}
          </button>
        </div>
      </form>
    </div>
  );
}

function Field({
  name,
  label,
  placeholder,
  required,
  multiline,
}: {
  name: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  multiline?: boolean;
}) {
  const cls =
    "w-full rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-blue-500 focus:outline-none";
  return (
    <div>
      <label className="block text-xs font-medium text-zinc-400 mb-1">{label}</label>
      {multiline ? (
        <textarea name={name} placeholder={placeholder} rows={2} className={cls} />
      ) : (
        <input name={name} placeholder={placeholder} required={required} className={cls} />
      )}
    </div>
  );
}
