"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";
import {
  BarChart3,
  FlaskConical,
  GitCompareArrows,
  Play,
  ChevronRight,
  Home,
  Cpu,
  Send,
  Wrench,
  Gavel,
  MonitorPlay,
} from "lucide-react";
import { isAdminMode } from "@/lib/adminMode";
import { ShowEmptyToggle } from "@/components/ShowEmptyToggle";

export type BenchmarkInfo = { title: string; slug: string; color: string | null };

// `benchmarks` comes from the root layout (one small query, cached with the
// page), so the header names the benchmark without a fetch from the browser.
export function Nav({ benchmarks }: { benchmarks: BenchmarkInfo[] }) {
  const pathname = usePathname();

  // Extract benchmark slug from URL: /benchmarks/[slug]/...
  const benchmarkMatch = pathname.match(/^\/benchmarks\/([^/]+)/);
  const benchmarkSlug = benchmarkMatch?.[1] ?? null;
  const benchmark = benchmarks.find((b) => b.slug === benchmarkSlug) ?? null;

  // The OBS overlay is captured as a browser source — no chrome at all.
  if (/\/arena\/overlay(\/|$)/.test(pathname)) return null;

  const base = benchmarkSlug ? `/benchmarks/${benchmarkSlug}` : "";

  const links = benchmarkSlug
    ? [
        { href: `${base}`, label: "Overview", icon: BarChart3, exact: true },
        { href: `${base}/challenges`, label: "Challenges", icon: FlaskConical },
        // Not on phones: the bar has room for four icons beside the brand, and
        // these two are list/tool views (noindex) rather than reading pages.
        { href: `${base}/runs`, label: "Runs", icon: Play, desktopOnly: true },
        { href: `${base}/compare`, label: "Compare", icon: GitCompareArrows, desktopOnly: true },
      ]
    : [];

  return (
    <nav className="border-b border-zinc-800 bg-zinc-950">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Phones: brand on the first row, labeled links on a second row that
            scrolls sideways if it ever overflows. 640 px up: one 56 px row. */}
        <div className="flex flex-col gap-1 py-2 sm:h-14 sm:flex-row sm:items-center sm:justify-between sm:gap-0 sm:py-0">
          {/* Left: branding + benchmark context */}
          <div className="flex items-center gap-2">
            <Link href="/" className="flex items-center gap-2">
              {/* Same file the 192px manifest tile uses, so the header mark and
                  the tab icon cannot drift apart. Regenerate both together with
                  _admin/brand/build-icons.mjs — never edit either by hand. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/icon-192.png"
                alt=""
                width={28}
                height={28}
                className="rounded-md"
              />
              <span className="text-lg font-bold text-white">Johanna</span>
              <span className="text-lg text-zinc-400">Benchmarks</span>
            </Link>

            {benchmark && (
              <>
                {/* Phones: the page's own header names the benchmark; the bar has no room. */}
                <ChevronRight className="hidden h-4 w-4 text-zinc-600 sm:block" />
                <Link
                  href={`/benchmarks/${benchmark.slug}`}
                  className="hidden items-center gap-1.5 rounded-md px-2 py-1 text-sm font-semibold transition-colors hover:bg-zinc-800/50 sm:flex"
                  style={{ color: benchmark.color ?? "rgb(228 228 231)" }}
                >
                  {benchmark.title}
                </Link>
              </>
            )}
          </div>

          {/* Right: nav links */}
          <div className="-mx-2 flex items-center gap-1 overflow-x-auto sm:mx-0 sm:overflow-visible">
            {!benchmarkSlug && (
              <Link
                href="/"
                aria-label="Home"
                className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium sm:px-3 transition-colors ${
                  pathname === "/"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                }`}
              >
                <Home className="h-4 w-4" />
                <span className="whitespace-nowrap">Home</span>
              </Link>
            )}

            {/* Publish curation — admin only (the /publish page 404s in prod
                and is stripped from the deploy, so no dead link can ship). */}
            {isAdminMode() && (
              <Link
                href="/publish"
                aria-label="Publish"
                className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium sm:px-3 transition-colors ${
                  pathname === "/publish"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                }`}
              >
                <Send className="h-4 w-4" />
                <span className="whitespace-nowrap">Publish</span>
              </Link>
            )}

            {/* Agent runs — admin only, same reasoning as Publish above. Hidden
                inside a benchmark, like Home, where the bar is already full. */}
            {isAdminMode() && !benchmarkSlug && (
              <Link
                href="/agentic"
                aria-label="Agent runs"
                className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium sm:px-3 transition-colors ${
                  pathname === "/agentic"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                }`}
              >
                <Wrench className="h-4 w-4" />
                <span className="whitespace-nowrap">Agent runs</span>
              </Link>
            )}

            {/* Round Reviews — admin only, like the decks they link to. */}
            {isAdminMode() && !benchmarkSlug && (
              <Link
                href="/reviews"
                aria-label="Reviews"
                className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium sm:px-3 transition-colors ${
                  pathname === "/reviews"
                    ? "bg-zinc-800 text-white"
                    : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                }`}
              >
                <Gavel className="h-4 w-4" />
                <span className="whitespace-nowrap">Reviews</span>
              </Link>
            )}

            {/* Videos — always visible: the channel's videos and the rounds behind them */}
            <Link
              href="/videos"
              aria-label="Videos"
              className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium sm:px-3 transition-colors ${
                pathname === "/videos"
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <MonitorPlay className="h-4 w-4" />
              <span className="whitespace-nowrap">Videos</span>
            </Link>

            {/* Models — always visible, not benchmark-scoped */}
            <Link
              href="/models"
              aria-label="Models"
              className={`flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium sm:px-3 transition-colors ${
                pathname === "/models" || pathname.startsWith("/models/")
                  ? "bg-zinc-800 text-white"
                  : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
              }`}
            >
              <Cpu className="h-4 w-4" />
              <span className="whitespace-nowrap">Models</span>
            </Link>

            {links.map(({ href, label, icon: Icon, exact, desktopOnly }) => {
              const isActive = exact
                ? pathname === href
                : pathname === href || pathname.startsWith(href + "/");
              return (
                <Link
                  key={href}
                  href={href}
                  aria-label={label}
                  className={`${desktopOnly ? "hidden sm:flex" : "flex"} items-center gap-1.5 rounded-md px-2 py-1.5 text-sm font-medium sm:px-3 transition-colors ${
                    isActive
                      ? "bg-zinc-800 text-white"
                      : "text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="whitespace-nowrap">{label}</span>
                </Link>
              );
            })}

            {/* Admin only: list challenges with no completed run (hidden by default,
                never shown on the public site). */}
            {isAdminMode() && <ShowEmptyToggle />}

            {/* Live local time, tucked in the corner (see LocalClock). A
                recording aid, so admin only. */}
            {isAdminMode() && <LocalClock />}
          </div>
        </div>
      </div>
    </nav>
  );
}

// A single shared 1-second ticker behind the header clock. useSyncExternalStore
// keeps the snapshot cached (so React never loops) and returns null on the server,
// so there's no hydration mismatch — the time appears once the client mounts.
let clockNow = Date.now();
function subscribeClock(onChange: () => void) {
  const id = setInterval(() => {
    clockNow = Date.now();
    onChange();
  }, 1000);
  return () => clearInterval(id);
}

// Wall-clock readout for the header, e.g. "July 12, 1:01 p.m." — proof on camera
// that a recording wasn't cut, since it keeps ticking across the whole take.
function LocalClock() {
  const now = useSyncExternalStore(
    subscribeClock,
    () => clockNow,
    () => null
  );

  if (now == null) return null;

  const label = new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
    .format(now)
    .replace(/\bAM\b/, "a.m.")
    .replace(/\bPM\b/, "p.m.");

  return (
    <span
      title="Local time"
      className="ml-2 hidden whitespace-nowrap font-mono text-xs tabular-nums text-zinc-500 sm:inline"
    >
      {label}
    </span>
  );
}
