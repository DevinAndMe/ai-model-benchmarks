"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useEffect, useSyncExternalStore } from "react";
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

type BenchmarkInfo = { title: string; slug: string; color: string | null };

export function Nav() {
  const pathname = usePathname();
  // Last successfully fetched benchmark info. Rendering derives from a slug
  // match instead of resetting state in the effect, so no synchronous
  // setState-in-effect and no stale header while navigating between benchmarks.
  const [fetched, setFetched] = useState<BenchmarkInfo | null>(null);

  // Extract benchmark slug from URL: /benchmarks/[slug]/...
  const benchmarkMatch = pathname.match(/^\/benchmarks\/([^/]+)/);
  const benchmarkSlug = benchmarkMatch?.[1] ?? null;

  useEffect(() => {
    if (!benchmarkSlug) return;
    let cancelled = false;
    // Fetch benchmark info for the nav header
    fetch(`/api/benchmarks/${benchmarkSlug}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          setFetched({ title: data.title, slug: data.slug, color: data.color });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [benchmarkSlug]);

  const benchmark = fetched && fetched.slug === benchmarkSlug ? fetched : null;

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
        <div className="flex h-14 items-center justify-between">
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
          <div className="flex items-center gap-1">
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
                <span className="hidden sm:inline">Home</span>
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
                <span className="hidden sm:inline">Publish</span>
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
                <span className="hidden sm:inline">Agent runs</span>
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
                <span className="hidden sm:inline">Reviews</span>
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
              <span className="hidden sm:inline">Videos</span>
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
              <span className="hidden sm:inline">Models</span>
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
                  <span className="hidden sm:inline">{label}</span>
                </Link>
              );
            })}

            {/* Admin only: list challenges with no completed run (hidden by default,
                never shown on the public site). */}
            {isAdminMode() && <ShowEmptyToggle />}

            {/* Live local time, tucked in the corner (see LocalClock). */}
            <LocalClock />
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
