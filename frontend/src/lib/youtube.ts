// Parse assorted YouTube URL shapes + an optional t=XXs timestamp.
// Returns null if not a recognizable YouTube URL.
export function parseYouTubeUrl(raw: string): { videoId: string; startSec: number | null } | null {
  const s = raw.trim();
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  let videoId: string | null = null;

  if (host === "youtu.be") {
    videoId = u.pathname.slice(1).split("/")[0] || null;
  } else if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    if (u.pathname === "/watch") {
      videoId = u.searchParams.get("v");
    } else if (u.pathname.startsWith("/embed/") || u.pathname.startsWith("/shorts/")) {
      videoId = u.pathname.split("/")[2] ?? null;
    } else if (u.pathname.startsWith("/v/")) {
      videoId = u.pathname.split("/")[2] ?? null;
    }
  }
  if (!videoId) return null;

  const tRaw = u.searchParams.get("t") ?? u.searchParams.get("start");
  return { videoId, startSec: tRaw ? parseTimestamp(tRaw) : null };
}

// Accepts "90", "90s", "1m30s", "1h2m3s"
export function parseTimestamp(input: string): number | null {
  const s = input.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  const m = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!m) return null;
  const [, h, min, sec] = m;
  const total = (Number(h ?? 0) * 3600) + (Number(min ?? 0) * 60) + Number(sec ?? 0);
  return Number.isFinite(total) ? total : null;
}

export function formatTimestamp(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function youtubeEmbedUrl(videoId: string, startSec?: number | null, endSec?: number | null): string {
  const params = new URLSearchParams();
  if (startSec != null && startSec > 0) params.set("start", String(Math.floor(startSec)));
  if (endSec != null && endSec > 0) params.set("end", String(Math.floor(endSec)));
  params.set("rel", "0");
  const qs = params.toString();
  return `https://www.youtube.com/embed/${videoId}${qs ? `?${qs}` : ""}`;
}

export function youtubeWatchUrl(videoId: string, startSec?: number | null): string {
  const t = startSec != null && startSec > 0 ? `&t=${Math.floor(startSec)}s` : "";
  return `https://www.youtube.com/watch?v=${videoId}${t}`;
}
