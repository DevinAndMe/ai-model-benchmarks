import Link from "next/link";
import { ModelBadge } from "@/components/ModelBadge";
import { videosForSession } from "@/lib/videos";
import { videoPath } from "@/lib/urls";
import type { BenchmarkRound } from "@/lib/benchmarkRounds";

// A benchmark's rounds, newest answer first, each linking to its public round
// page. The first SHOWN rows are open; the rest sit behind one <details>, so a
// benchmark with ninety rounds stays one screen tall. Server component.

const SHOWN = 10;
const BADGES = 5;

const day = (d: Date) =>
  d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

function RoundRow({ round: ro }: { round: BenchmarkRound }) {
  const video = videosForSession(ro.session)[0];
  const last = day(ro.lastAnswerAt);
  const started = day(ro.startedAt);
  const extra = ro.models.length - BADGES;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
      {/* Sorted by the latest answer; a round that grew later says so. */}
      <span className="w-36 shrink-0 text-xs text-zinc-500 tabular-nums">
        {started === last ? (
          <>First run {started}</>
        ) : (
          <>
            Updated {last}
            <span className="block text-zinc-600">First run {started}</span>
          </>
        )}
      </span>
      <Link href={ro.href} className="font-medium text-blue-400 hover:text-blue-300">
        {ro.challengeTitle}
      </Link>
      <span className="text-xs text-zinc-500">
        {ro.models.length} model{ro.models.length === 1 ? "" : "s"}
      </span>
      <span className="flex flex-wrap items-center gap-1">
        {ro.models.slice(0, BADGES).map((m) => (
          <ModelBadge key={m} model={m} />
        ))}
        {extra > 0 && <span className="text-xs text-zinc-500">+{extra}</span>}
      </span>
      {video && (
        <Link
          href={videoPath(video)}
          className="ml-auto max-w-full truncate text-xs text-zinc-400 hover:text-zinc-200 sm:max-w-xs"
          title={video.title}
        >
          Video: {video.title}
        </Link>
      )}
    </li>
  );
}

export function BenchmarkRounds({ rounds }: { rounds: BenchmarkRound[] }) {
  if (rounds.length === 0) return null;
  const answers = rounds.reduce((n, r) => n + r.models.length, 0);
  const older = rounds.slice(SHOWN);
  return (
    <section className="mb-10">
      <h2 className="text-lg font-semibold">Rounds</h2>
      <p className="mb-3 text-xs text-zinc-500">
        {rounds.length} round{rounds.length === 1 ? "" : "s"}, {answers} answer{answers === 1 ? "" : "s"}. A
        round holds every model&apos;s answer to the same prompt, side by side.
      </p>
      <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900/40 text-sm">
        {rounds.slice(0, SHOWN).map((ro) => (
          <RoundRow key={ro.session} round={ro} />
        ))}
      </ul>
      {older.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer select-none text-sm text-blue-400 hover:text-blue-300">
            {older.length} older round{older.length === 1 ? "" : "s"}
          </summary>
          <ul className="mt-3 divide-y divide-zinc-800 rounded-lg border border-zinc-800 bg-zinc-900/40 text-sm">
            {older.map((ro) => (
              <RoundRow key={ro.session} round={ro} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
