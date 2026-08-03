"use client";

import { useState } from "react";
import Link from "next/link";
import { ModelBadge } from "@/components/ModelBadge";
import { ScoreBadge } from "@/components/ScoreBadge";
import type { ChallengeType } from "@/lib/types";

const typeIcons: Record<ChallengeType, string> = {
  text: "T",
  "vision-image": "VIS·I",
  "vision-video": "VIS·V",
  "vision-clip": "VIS·C",
  image: "IMG",
  tts: "TTS",
  video: "VID",
  code: "</>",
  other: "...",
};

type ChallengeItem = {
  id: string;
  title: string;
  slug: string;
  description: string;
  type: string;
  category: string | null;
  majorVersion: number;
  minorVersion: number;
  tags: { tag: { id: string; name: string; color: string | null } }[];
  _count: { runs: number };
  runs: { model: string; finalScore: number | null }[];
};

export function ChallengeList({
  challenges,
  benchmarkSlug,
}: {
  challenges: ChallengeItem[];
  benchmarkSlug: string;
}) {
  const [filter, setFilter] = useState<string>("all");

  const types = ["all", ...new Set(challenges.map((c) => c.type))];
  const filtered =
    filter === "all" ? challenges : challenges.filter((c) => c.type === filter);

  return (
    <>
      {/* Type filter */}
      <div className="flex gap-2 mb-6">
        {types.map((t) => (
          <button
            key={t}
            onClick={() => setFilter(t)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              filter === t
                ? "bg-zinc-700 text-white"
                : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
            }`}
          >
            {t === "all" ? "All" : t.toUpperCase()}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-zinc-700 p-12 text-center">
          <p className="text-zinc-500">No challenges yet. Create your first one!</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((challenge) => (
            <Link
              key={challenge.id}
              href={`/benchmarks/${benchmarkSlug}/challenges/${challenge.slug}`}
              className="group rounded-lg border border-zinc-800 bg-zinc-900/50 p-4 hover:bg-zinc-900 hover:border-zinc-700 transition-all"
            >
              <div className="flex items-start justify-between mb-2">
                <span className="inline-flex items-center rounded bg-zinc-800 px-2 py-0.5 text-xs font-mono text-zinc-400">
                  {typeIcons[challenge.type as ChallengeType] ?? challenge.type}
                </span>
                <span className="text-xs text-zinc-500">v{challenge.majorVersion}.{challenge.minorVersion}</span>
              </div>

              <h3 className="text-base font-semibold mb-1 group-hover:text-blue-400 transition-colors">
                {challenge.title}
              </h3>
              <p className="text-sm text-zinc-400 line-clamp-2 mb-3">
                {challenge.description}
              </p>

              <div className="flex items-center justify-between">
                <span className="text-xs text-zinc-500">
                  {challenge._count.runs} run{challenge._count.runs !== 1 ? "s" : ""}
                </span>
                {challenge.runs[0] && (
                  <div className="flex items-center gap-2">
                    <ModelBadge model={challenge.runs[0].model} />
                    <ScoreBadge score={challenge.runs[0].finalScore} size="sm" />
                  </div>
                )}
              </div>

              {challenge.tags.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-2">
                  {challenge.tags.map(({ tag }) => (
                    <span
                      key={tag.id}
                      className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs text-zinc-400"
                    >
                      {tag.name}
                    </span>
                  ))}
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
