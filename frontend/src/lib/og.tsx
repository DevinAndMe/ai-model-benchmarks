import { ImageResponse } from "next/og";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SITE_URL } from "@/lib/siteUrl";
import { OG_SIZE } from "@/lib/seo";

// Link-preview cards (og:image / twitter:image), 1200x630 PNG, rendered by
// next/og from the route handlers under app/og/. Each card's URL is "/og" +
// the page's own path, so /og/models/openai/gpt-6-astra is the card for
// /models/openai/gpt-6-astra.
//
// One layout for every card: brand line, kicker, title, subtitle, then either
// a score bar list (one series, the benchmark's accent) or up to four stat
// tiles. Values and labels stay in text colors; only the bars carry the accent.
//
// The fonts are read from src/assets/og-fonts at request time and listed in
// next.config.ts outputFileTracingIncludes so the Vercel function bundles them.

const FONT_DIR = join(process.cwd(), "src", "assets", "og-fonts");
type Font = { name: string; data: ArrayBuffer; weight: 400 | 600 | 700; style: "normal" };
let fonts: Promise<Font[]> | null = null;
function loadFonts(): Promise<Font[]> {
  fonts ??= Promise.all(
    (
      [
        ["Geist-Regular.ttf", 400],
        ["Geist-SemiBold.ttf", 600],
        ["Geist-Bold.ttf", 700],
      ] as const
    ).map(async ([file, weight]) => {
      const buf = await readFile(join(FONT_DIR, file));
      return {
        name: "Geist",
        data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
        weight,
        style: "normal" as const,
      };
    })
  );
  return fonts;
}

// zinc scale, as on the site
const INK = { primary: "#fafafa", secondary: "#d4d4d8", muted: "#a1a1aa", faint: "#71717a" };
const SURFACE = "#09090b";
const TRACK = "#27272a";
const DEFAULT_ACCENT = "#3b82f6";

export type OgBar = { label: string; value: number; display: string };
export type OgStat = { label: string; value: string };

export type OgCard = {
  kicker: string;
  title: string;
  subtitle?: string;
  accent?: string | null;
  /** Up to 5, value on a 0-100 scale. Wins over stats when both are given. */
  bars?: OgBar[];
  /** Up to 4. */
  stats?: OgStat[];
};

// Data changes only on publish + deploy, and a deploy starts a fresh CDN cache.
const CACHE = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

const host = new URL(SITE_URL).host;

function clipText(s: string, max: number): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

export async function ogImage(card: OgCard): Promise<ImageResponse> {
  const accent = card.accent || DEFAULT_ACCENT;
  const title = clipText(card.title, 90);
  const titleSize = title.length > 60 ? 52 : title.length > 34 ? 62 : 74;
  const bars = (card.bars ?? []).slice(0, 5);
  const stats = bars.length ? [] : (card.stats ?? []).slice(0, 4);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          background: SURFACE,
          fontFamily: "Geist",
          color: INK.primary,
        }}
      >
        <div style={{ display: "flex", height: 8, width: "100%", background: accent }} />
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            flexGrow: 1,
            padding: "44px 64px 40px",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: 24,
                fontWeight: 600,
                letterSpacing: 3,
                color: INK.muted,
              }}
            >
              <div style={{ display: "flex", width: 14, height: 14, borderRadius: 3, background: accent, marginRight: 14 }} />
              JOHANNA BENCHMARKS
              <div style={{ display: "flex", margin: "0 14px", color: INK.faint }}>·</div>
              <div style={{ display: "flex", color: INK.secondary }}>{card.kicker.toUpperCase()}</div>
            </div>
            <div
              style={{
                display: "flex",
                marginTop: 22,
                fontSize: titleSize,
                fontWeight: 700,
                lineHeight: 1.08,
                letterSpacing: -1,
              }}
            >
              {title}
            </div>
            {card.subtitle && (
              <div style={{ display: "flex", marginTop: 14, fontSize: 30, color: INK.secondary, lineHeight: 1.25 }}>
                {clipText(card.subtitle, 110)}
              </div>
            )}
          </div>

          {bars.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {bars.map((b) => (
                <div key={b.label} style={{ display: "flex", alignItems: "center", height: 40 }}>
                  <div
                    style={{
                      display: "flex",
                      width: 380,
                      flexShrink: 0,
                      fontSize: 26,
                      color: INK.secondary,
                      overflow: "hidden",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {clipText(b.label, 26)}
                  </div>
                  <div style={{ display: "flex", flexGrow: 1, flexBasis: 0, height: 16, background: TRACK, borderRadius: 4 }}>
                    <div
                      style={{
                        display: "flex",
                        width: `${Math.max(1.5, Math.min(100, b.value))}%`,
                        height: 16,
                        background: accent,
                        borderRadius: "0 4px 4px 0",
                      }}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      width: 90,
                      flexShrink: 0,
                      fontSize: 28,
                      fontWeight: 600,
                      color: INK.primary,
                    }}
                  >
                    {b.display}
                  </div>
                </div>
              ))}
            </div>
          )}

          {stats.length > 0 && (
            <div style={{ display: "flex" }}>
              {stats.map((s, i) => (
                <div
                  key={s.label}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    flexGrow: 1,
                    flexBasis: 0,
                    paddingLeft: i === 0 ? 0 : 28,
                    marginLeft: i === 0 ? 0 : 28,
                    borderLeft: i === 0 ? "none" : `2px solid ${TRACK}`,
                  }}
                >
                  <div style={{ display: "flex", fontSize: 56, fontWeight: 700, letterSpacing: -1 }}>{s.value}</div>
                  <div style={{ display: "flex", fontSize: 24, color: INK.muted, marginTop: 4 }}>{s.label}</div>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: "flex", fontSize: 24, color: INK.faint }}>{host}</div>
        </div>
      </div>
    ),
    {
      ...OG_SIZE,
      fonts: await loadFonts(),
      headers: { "Cache-Control": CACHE },
    }
  );
}

export const fmtCount = (n: number) => n.toLocaleString("en-US");

export function fmtUsd(n: number): string {
  if (n === 0) return "$0";
  if (n < 0.01) return `$${n.toFixed(4)}`;
  if (n < 10) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(0)}`;
}
