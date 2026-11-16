"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";
import type { SerializedModel } from "@/lib/models";
import { formatDay, formatPricePerMillion, parsePrice } from "@/lib/models";
import { modelPath } from "@/lib/urls";

// Only what a row shows or filters on: the full catalog record is ~2.5 KB per
// model, most of it description and parameter lists.
export type ListedModel = Pick<
  SerializedModel,
  "id" | "name" | "group" | "outputModalities" | "contextLength" | "openrouterCreatedAt" | "isManual" | "availableOnOpenRouter"
> & { pricing: { prompt?: unknown; completion?: unknown }; answers: number };

const ALL = "all";

const MODALITIES = ["text", "image", "audio", "video", "file"] as const;
type Modality = (typeof MODALITIES)[number];

// `catalogFilter`: locally the list holds the whole OpenRouter catalog, and a
// filter narrows it to the tested models. The public page only receives those.
export function ModelsList({ models, catalogFilter = false }: { models: ListedModel[]; catalogFilter?: boolean }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<string>(ALL);
  const [outputModality, setOutputModality] = useState<Modality | "all">(ALL);
  const [sourceFilter, setSourceFilter] = useState<"all" | "openrouter" | "manual">(ALL);
  // Retired models keep their answers here, so the default shows them too.
  const [statusFilter, setStatusFilter] = useState<"available" | "retired" | "all">(ALL);
  const [testedOnly, setTestedOnly] = useState(true);

  const groups = useMemo(() => {
    const s = new Set<string>();
    for (const m of models) if (m.group) s.add(m.group);
    return Array.from(s).sort();
  }, [models]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return models.filter((m) => {
      if (testedOnly && m.answers === 0) return false;
      if (group !== ALL && m.group !== group) return false;
      if (outputModality !== ALL && !m.outputModalities.includes(outputModality)) return false;
      if (sourceFilter === "manual" && !m.isManual) return false;
      if (sourceFilter === "openrouter" && m.isManual) return false;
      if (statusFilter === "available" && !m.availableOnOpenRouter) return false;
      if (statusFilter === "retired" && m.availableOnOpenRouter) return false;
      if (!q) return true;
      return m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
    });
  }, [models, query, group, outputModality, sourceFilter, statusFilter, testedOnly]);

  return (
    <>
      {/* Filters */}
      <div className="flex flex-wrap items-end gap-3 mb-6">
        <div className="relative flex-1 min-w-[260px]">
          <label className="block text-xs text-zinc-500 mb-1">Search</label>
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or id…"
              className="w-full rounded-md border border-zinc-700 bg-zinc-900 pl-8 pr-3 py-1.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <FilterSelect
          label="Output modality"
          value={outputModality}
          onChange={(v) => setOutputModality(v as Modality | "all")}
          options={[
            { value: ALL, label: "Any" },
            ...MODALITIES.map((m) => ({ value: m, label: m })),
          ]}
        />

        <FilterSelect
          label="Group"
          value={group}
          onChange={setGroup}
          options={[{ value: ALL, label: "All" }, ...groups.map((g) => ({ value: g, label: g }))]}
        />

        {catalogFilter && (
          <>
            <FilterSelect
              label="Answers"
              value={testedOnly ? "tested" : ALL}
              onChange={(v) => setTestedOnly(v === "tested")}
              options={[
                { value: "tested", label: "With answers" },
                { value: ALL, label: "Whole catalog" },
              ]}
            />
            <FilterSelect
              label="Source"
              value={sourceFilter}
              onChange={(v) => setSourceFilter(v as "all" | "openrouter" | "manual")}
              options={[
                { value: ALL, label: "All" },
                { value: "openrouter", label: "OpenRouter" },
                { value: "manual", label: "Manual" },
              ]}
            />
          </>
        )}

        <FilterSelect
          label="Status"
          value={statusFilter}
          onChange={(v) => setStatusFilter(v as "available" | "retired" | "all")}
          options={[
            { value: "available", label: "Available" },
            { value: "retired", label: "Retired" },
            { value: ALL, label: "All" },
          ]}
        />
      </div>

      <div className="text-xs text-zinc-500 mb-3">
        Showing {filtered.length.toLocaleString("en-US")} of {models.length.toLocaleString("en-US")}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center text-zinc-500">
          No matching models.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-800 text-left text-zinc-400">
                <th className="pb-3 pr-4 font-medium">Name</th>
                <th className="pb-3 pr-4 font-medium">Group</th>
                <th className="pb-3 pr-4 font-medium">Output</th>
                <th className="pb-3 pr-4 font-medium text-right">Answers</th>
                <th className="pb-3 pr-4 font-medium">Context</th>
                <th className="pb-3 pr-4 font-medium">In $/M</th>
                <th className="pb-3 pr-4 font-medium">Out $/M</th>
                <th className="pb-3 font-medium">Added</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((m) => (
                <ModelRow key={m.id} model={m} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function ModelRow({ model: m }: { model: ListedModel }) {
  const inPrice = price(m.pricing.prompt);
  const outPrice = price(m.pricing.completion);

  return (
    <tr className="border-b border-zinc-800/50 hover:bg-zinc-900/40 transition-colors">
      <td className="py-3 pr-4">
        <Link
          href={modelPath(m.id)}
          className="block group"
        >
          <div className="flex items-center gap-2">
            <span className="font-medium text-zinc-100 group-hover:text-blue-400 transition-colors">
              {m.name}
            </span>
            {m.isManual && (
              <span className="rounded bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 text-[10px] uppercase text-amber-400">
                manual
              </span>
            )}
            {!m.availableOnOpenRouter && !m.isManual && (
              <span className="rounded bg-zinc-700/40 border border-zinc-600/50 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                retired
              </span>
            )}
          </div>
          <div className="font-mono text-[11px] text-zinc-500">{m.id}</div>
        </Link>
      </td>
      <td className="py-3 pr-4">
        {m.group && (
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] font-mono uppercase text-zinc-300">
            {m.group}
          </span>
        )}
      </td>
      <td className="py-3 pr-4">
        <div className="flex flex-wrap gap-1">
          {m.outputModalities.map((mod) => (
            <span
              key={mod}
              className="rounded bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-300"
            >
              {mod}
            </span>
          ))}
        </div>
      </td>
      <td className="py-3 pr-4 text-right tabular-nums text-zinc-300">{m.answers || "—"}</td>
      <td className="py-3 pr-4 text-zinc-400">
        {m.contextLength ? `${(m.contextLength / 1000).toFixed(0)}k` : "—"}
      </td>
      <td className="py-3 pr-4 text-zinc-400">{inPrice}</td>
      <td className="py-3 pr-4 text-zinc-400">{outPrice}</td>
      <td className="py-3 text-zinc-500 text-xs whitespace-nowrap">{formatDay(m.openrouterCreatedAt)}</td>
    </tr>
  );
}

// "free" for a zero price, "—" when OpenRouter lists none.
function price(raw: unknown): string {
  if (parsePrice(raw) === 0) return "free";
  return formatPricePerMillion(raw) ?? "—";
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <div>
      <label className="block text-xs text-zinc-500 mb-1">{label}</label>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-sm text-zinc-100 capitalize focus:border-blue-500 focus:outline-none"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
