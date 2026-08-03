"use client";

import { useEffect, useMemo, useState } from "react";
import { X, Search, Check, Plus, Star } from "lucide-react";
import { formatPricePerMillion } from "@/lib/models";
import { applyPickerFilter, type PresetBucket } from "./arenaShared";

// Full model shape we care about for the browser (subset of SerializedModel).
type Model = {
  id: string;
  name: string;
  description: string;
  group: string | null;
  contextLength: number | null;
  inputModalities: string[];
  outputModalities: string[];
  supportedParameters: string[];
  pricing: Record<string, unknown>;
  openrouterCreatedAt: string;
  knowledgeCutoff: string | null;
};

export function ModelBrowserModal({
  open,
  onClose,
  catalogQuery,
  bucket,
  selected,
  onToggle,
  onSetSelected,
  presetLineup,
}: {
  open: boolean;
  onClose: () => void;
  /** Modality filter query string for this challenge type (arenaCatalogQuery). */
  catalogQuery: string;
  /** Challenge's preset bucket — picks the stale-sink threshold. */
  bucket: PresetBucket;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onSetSelected: (ids: string[]) => void;
  presetLineup: string[];
}) {
  const [models, setModels] = useState<Model[]>([]);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [focusedId, setFocusedId] = useState<string | null>(null);

  // Derived rather than a setLoading(true) in the effect body: a synchronous
  // setState inside an effect cascades an extra render on every open, and the
  // "is the catalog I'm holding the one this challenge type asked for?"
  // question already answers it. Reopening on the same query shows the cached
  // list immediately while it refreshes underneath.
  const loading = open && loadedQuery !== catalogQuery;

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    // Same challenge-type-appropriate catalog as the inline picker (the filter
    // used to be hardcoded to vision models from before the challenge-type split).
    fetch(`/api/admin/models?${catalogQuery}&limit=1000`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: Model[]) => {
        if (!cancelled) setModels(data);
      })
      .catch(() => {
        if (!cancelled) setModels([]);
      })
      .finally(() => {
        if (!cancelled) setLoadedQuery(catalogQuery);
      });
    return () => {
      cancelled = true;
    };
  }, [open, catalogQuery]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const groups = useMemo(() => {
    const s = new Set<string>();
    for (const m of models) if (m.group) s.add(m.group);
    return Array.from(s).sort();
  }, [models]);

  const filtered = useMemo(() => {
    // Family select narrows first; then the shared age-aware filter handles the
    // "> N days" token, text match, and stale-sink (see arenaShared).
    const byGroup = group === "all" ? models : models.filter((m) => m.group === group);
    return applyPickerFilter(
      byGroup,
      query,
      (m, q) =>
        m.id.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q),
      bucket
    );
  }, [models, query, group, bucket]);

  const focused = models.find((m) => m.id === focusedId) ?? null;

  if (!open) return null;

  return (
    // z-[110]: must sit above the Zoomable overlay (z-[100]) — "Browse" is
    // clickable from inside the enlarged Models panel.
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="flex h-[92vh] w-full max-w-[1400px] flex-col rounded-xl border border-zinc-700 bg-zinc-950 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-zinc-800 px-5 py-3">
          <h2 className="text-lg font-semibold">Choose models</h2>
          <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-xs text-blue-300">
            {selected.size} selected
          </span>
          <div className="relative ml-2 flex-1 max-w-md">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search name, id, description… or "chinese", "> 200 days"`}
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 pl-8 pr-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="all">All families</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
          <button
            onClick={() => onSetSelected(presetLineup)}
            // Empty means no preset saved for this challenge's bucket yet —
            // restoring it would just clear, which the button beside it does.
            disabled={presetLineup.length === 0}
            title={
              presetLineup.length === 0
                ? "No preset saved for this challenge type yet"
                : "Restore the saved preset lineup"
            }
            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:opacity-40 disabled:hover:bg-transparent"
          >
            <Star className="h-3.5 w-3.5" /> Preset
          </button>
          <button
            onClick={() => onSetSelected([])}
            className="rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 hover:bg-zinc-800"
          >
            Clear
          </button>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body: list + detail */}
        <div className="grid min-h-0 flex-1 grid-cols-[1fr_1.1fr] divide-x divide-zinc-800">
          {/* List */}
          <div className="min-h-0 overflow-y-auto">
            {loading && <div className="p-4 text-sm text-zinc-500">Loading catalog…</div>}
            {!loading && filtered.length === 0 && (
              <div className="p-4 text-sm text-zinc-500">
                No models. Run <code className="font-mono">pnpm db:sync-models</code> to populate.
              </div>
            )}
            {filtered.map((m) => {
              const isSel = selected.has(m.id);
              const isFocus = m.id === focusedId;
              return (
                <div
                  key={m.id}
                  onClick={() => setFocusedId(m.id)}
                  className={`flex cursor-pointer items-center gap-3 border-b border-zinc-800/60 px-4 py-2.5 ${
                    isFocus ? "bg-blue-500/10" : "hover:bg-zinc-900"
                  }`}
                >
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggle(m.id);
                    }}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                      isSel
                        ? "border-blue-500 bg-blue-500 text-white"
                        : "border-zinc-600 text-transparent hover:border-zinc-400"
                    }`}
                    aria-label={isSel ? "Deselect" : "Select"}
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-zinc-100">{m.name}</div>
                    <div className="truncate font-mono text-[11px] text-zinc-500">{m.id}</div>
                  </div>
                  <div className="shrink-0 text-right text-[11px] text-zinc-500">
                    <div>{priceSummary(m.pricing)}</div>
                    <div>{m.openrouterCreatedAt.slice(0, 10)}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Detail */}
          <div className="min-h-0 overflow-y-auto p-5">
            {!focused ? (
              <div className="flex h-full items-center justify-center text-sm text-zinc-600">
                Select a model on the left to see its details.
              </div>
            ) : (
              <ModelDetail
                model={focused}
                selected={selected.has(focused.id)}
                onToggle={() => onToggle(focused.id)}
              />
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-800 px-5 py-3">
          <span className="text-sm text-zinc-400">{selected.size} models selected</span>
          <button
            onClick={onClose}
            className="rounded-md bg-blue-600 px-5 py-2 text-sm font-semibold text-white hover:bg-blue-500"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

function ModelDetail({
  model,
  selected,
  onToggle,
}: {
  model: Model;
  selected: boolean;
  onToggle: () => void;
}) {
  const prompt = formatPricePerMillion(model.pricing.prompt);
  const completion = formatPricePerMillion(model.pricing.completion);
  const image = formatPricePerMillion(model.pricing.image);

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="text-xl font-bold">{model.name}</h3>
          <div className="mt-0.5 font-mono text-xs text-zinc-500">{model.id}</div>
        </div>
        <button
          onClick={onToggle}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium ${
            selected
              ? "border border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
              : "bg-blue-600 text-white hover:bg-blue-500"
          }`}
        >
          {selected ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {selected ? "In lineup" : "Add to lineup"}
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Fact label="Family" value={model.group ?? "—"} />
        <Fact label="Released" value={model.openrouterCreatedAt.slice(0, 10)} />
        <Fact label="Knowledge cutoff" value={model.knowledgeCutoff ?? "—"} />
        <Fact
          label="Context"
          value={model.contextLength ? `${model.contextLength.toLocaleString()} tokens` : "—"}
        />
      </div>

      <div>
        <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Pricing ($ / 1M tokens)
        </div>
        <div className="grid grid-cols-3 gap-3">
          <Fact label="Input" value={prompt ?? "free / n/a"} />
          <Fact label="Output" value={completion ?? "free / n/a"} />
          <Fact label="Per image" value={image ?? "in prompt tokens"} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Input
          </div>
          <ChipRow items={model.inputModalities} />
        </div>
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Output
          </div>
          <ChipRow items={model.outputModalities} />
        </div>
      </div>

      {model.description && (
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            About
          </div>
          <p className="text-sm leading-relaxed text-zinc-300 whitespace-pre-line">
            {model.description}
          </p>
        </div>
      )}

      {model.supportedParameters.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
            Supported parameters
          </div>
          <ChipRow items={model.supportedParameters} muted />
        </div>
      )}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-900/50 p-2.5">
      <div className="text-[11px] text-zinc-500">{label}</div>
      <div className="mt-0.5 text-sm font-medium text-zinc-100">{value}</div>
    </div>
  );
}

function ChipRow({ items, muted }: { items: string[]; muted?: boolean }) {
  if (items.length === 0) return <span className="text-xs text-zinc-600">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((it) => (
        <span
          key={it}
          className={`rounded px-1.5 py-0.5 text-[11px] font-mono ${
            muted ? "bg-zinc-800/60 text-zinc-400" : "bg-zinc-800 text-zinc-200"
          }`}
        >
          {it}
        </span>
      ))}
    </div>
  );
}

// Compact "in→out" $/M summary for the list rows.
function priceSummary(pricing: Record<string, unknown>): string {
  const p = formatPricePerMillion(pricing.prompt);
  const c = formatPricePerMillion(pricing.completion);
  if (!p && !c) return "free";
  return `${p ?? "?"} → ${c ?? "?"}`;
}
