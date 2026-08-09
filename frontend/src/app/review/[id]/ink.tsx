// Hand-drawn SVG primitives for the Round Review deck.
//
// §3.1 of the redesign handoff: "The dividers and the bar ends are currently
// geometric. An inked rule (SVG path with slight irregularity) sells the whole
// conceit cheaply." This is that, plus marker-filled bars for the charts.
//
// **Every wobble here is seeded and deterministic, and that is load-bearing
// rather than tidy.** These render on the server first. `Math.random()` in a
// path would produce different geometry on the server and the client, which
// React reports as a hydration mismatch and, on a deck, would also mean the
// rules visibly jump the moment the page becomes interactive. So irregularity
// comes from a hash of a caller-supplied seed string: the same bar draws the
// same way on every render, on both sides, forever.
//
// Sizes are stage pixels (see deckTheme.ts) — the fixed 1920×1080 stage is what
// lets these be drawn at exact coordinates instead of guessed at.

import { COLORS } from "./deckTheme";

// ─── Seeded randomness ──────────────────────────────────────────────────────

/** FNV-1a. Small, stable, and the same on both sides of hydration. */
function hashSeed(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** mulberry32, seeded from a string. */
function rng(seed: string): () => number {
  let a = hashSeed(seed);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pt = [number, number];

/**
 * Catmull-Rom through the points, emitted as cubic beziers.
 *
 * A polyline through jittered points reads as a zigzag, not as a pen stroke —
 * the giveaway is the corners. Smoothing through them is what makes a wobble
 * look like a hand rather than like noise.
 */
function smoothPath(pts: Pt[]): string {
  if (pts.length < 2) return "";
  const d: string[] = [`M ${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d.push(
      `C ${c1[0].toFixed(2)} ${c1[1].toFixed(2)}, ${c2[0].toFixed(2)} ${c2[1].toFixed(
        2
      )}, ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`
    );
  }
  return d.join(" ");
}

/**
 * The same curve without its opening `M`, for continuing a path that is already
 * somewhere — closing a bar outline, for instance. Splitting this out beats
 * regex-stripping the `M` off a built path, which breaks the moment a
 * coordinate formats differently.
 */
function smoothPathTail(pts: Pt[]): string {
  const full = smoothPath(pts);
  const firstCurve = full.indexOf("C");
  return firstCurve === -1 ? "" : full.slice(firstCurve);
}

/**
 * Wobble amplitude scales with stroke length.
 *
 * This is the difference between "hand-drawn" and "a rectangle with rounded
 * corners". Two pixels of drift is a clear waver across a 60px rank circle and
 * completely invisible across a 1700px rule — a fixed amplitude makes short
 * marks look shaky and long ones look ruled. Segment count has to follow for the
 * same reason: six control points across a full-width edge is a gentle curve,
 * not a pen line.
 */
function scaled(len: number, perPx: number, min: number, max: number): number {
  return Math.min(Math.max(len * perPx, min), max);
}

/** Points along a drawn *vertical* line — strokePoints transposed. */
function vStrokePoints(
  y0: number,
  y1: number,
  x: number,
  rand: () => number,
  amp: number,
  bow: number,
  segments = 9
): Pt[] {
  return strokePoints(y0, y1, x, rand, amp, bow, segments).map(([a, b]) => [b, a] as Pt);
}

/**
 * Points along a drawn line from x0 to x1 at height y.
 *
 * `bow` bends the whole stroke — a hand drawing a long line pivots from the
 * wrist and never produces a straight one. The jitter tapers to nothing at both
 * ends (the `ease` term) so strokes start and stop cleanly instead of fraying,
 * which is what separates "drawn" from "damaged".
 */
function strokePoints(
  x0: number,
  x1: number,
  y: number,
  rand: () => number,
  amp: number,
  bow: number,
  segments = 9
): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const ease = Math.sin(Math.PI * t);
    pts.push([
      x0 + (x1 - x0) * t,
      y + (rand() * 2 - 1) * amp * ease + Math.sin(Math.PI * t) * bow,
    ]);
  }
  return pts;
}

// ─── Rules and underlines ───────────────────────────────────────────────────

/**
 * A drawn horizontal rule.
 *
 * Doubled by default: a real pen laid along a straightedge leaves one committed
 * stroke and a fainter ghost where it skipped. One stroke alone reads as a
 * wobbly `<hr>`; the ghost is what makes it read as ink.
 */
export function InkRule({
  width,
  seed,
  color = COLORS.rule,
  weight = 3,
  ghost = true,
}: {
  width: number;
  seed: string;
  color?: string;
  weight?: number;
  ghost?: boolean;
}) {
  const amp = scaled(width, 0.0035, 1.2, 5);
  const bow = scaled(width, 0.004, 1, 6);
  const segments = Math.round(scaled(width, 1 / 110, 6, 18));
  const h = Math.ceil(weight + amp * 2 + Math.abs(bow) + 8);
  const mid = h / 2 - bow / 2;
  const main = smoothPath(strokePoints(1, width - 1, mid, rng(seed), amp, bow, segments));
  const ghostPath = ghost
    ? smoothPath(
        strokePoints(
          4,
          width - 6,
          mid + weight * 0.55,
          rng(seed + "~g"),
          amp * 0.8,
          bow * 0.6,
          segments
        )
      )
    : null;

  return (
    <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`} aria-hidden style={{ display: "block" }}>
      {ghostPath && (
        <path
          d={ghostPath}
          fill="none"
          stroke={color}
          strokeWidth={weight * 0.5}
          strokeLinecap="round"
          opacity={0.4}
        />
      )}
      <path d={main} fill="none" stroke={color} strokeWidth={weight} strokeLinecap="round" />
    </svg>
  );
}

/**
 * The emphatic underline you draw under a heading after the fact — heavier bow,
 * heavier stroke, and it overshoots the text slightly at both ends because a
 * hand does.
 */
export function InkUnderline({
  width,
  seed,
  color = COLORS.ink,
  weight = 5,
}: {
  width: number;
  seed: string;
  color?: string;
  weight?: number;
}) {
  const rand = rng(seed);
  const amp = scaled(width, 0.006, 2, 9);
  const bow = scaled(width, 0.009, 2.5, 13);
  const segments = Math.round(scaled(width, 1 / 130, 5, 14));
  const h = Math.ceil(amp * 2 + bow + weight + 10);
  const overshoot = scaled(width, 0.02, 6, 26) * (0.6 + rand() * 0.8);
  const main = smoothPath(
    strokePoints(-overshoot, width + overshoot * 0.6, h / 2 - bow / 2, rand, amp, bow, segments)
  );
  return (
    <svg
      width={width + 40}
      height={h}
      viewBox={`-20 0 ${width + 40} ${h}`}
      aria-hidden
      style={{ display: "block", overflow: "visible" }}
    >
      <path d={main} fill="none" stroke={color} strokeWidth={weight} strokeLinecap="round" opacity={0.9} />
    </svg>
  );
}

/** A drawn vertical line — the axis the bars grow from. */
export function InkVRule({
  height,
  seed,
  color = COLORS.inkFaint,
  weight = 3,
}: {
  height: number;
  seed: string;
  color?: string;
  weight?: number;
}) {
  const w = 12;
  const pts = vStrokePoints(1, height - 1, w / 2, rng(seed), 1.3, 1.0);
  return (
    <svg width={w} height={height} viewBox={`0 0 ${w} ${height}`} aria-hidden style={{ display: "block" }}>
      <path d={smoothPath(pts)} fill="none" stroke={color} strokeWidth={weight} strokeLinecap="round" />
    </svg>
  );
}

// ─── Charts ─────────────────────────────────────────────────────────────────

/**
 * One marker-drawn bar.
 *
 * The geometry that sells it: edges that drift by a pixel or two, a right end
 * that is neither square nor a perfect radius, a darker rim where the marker
 * stopped and pooled, and two or three lighter streaks along the length where
 * the felt lifted. All of it seeded, so a given bar looks identical every
 * render.
 *
 * `segmentIndex` exists for the stacked token bars: only the last segment gets
 * the drawn end cap, because an interior segment butts against its neighbour
 * and a rounded end there would read as a gap.
 */
export function InkBar({
  width,
  height,
  color,
  seed,
  capStart = true,
  capEnd = true,
}: {
  width: number;
  height: number;
  color: string;
  seed: string;
  capStart?: boolean;
  capEnd?: boolean;
}) {
  const rand = rng(seed);
  if (width <= 0) return null;

  const pad = 3; // room for the wobble to breathe without clipping
  const w = Math.max(width, 2);
  const top = pad;
  const bottom = pad + height;

  // Top edge left→right, then the end, then the bottom edge back.
  const topPts = strokePoints(0, w, top, rand, 1.1, 0.8, 6);
  const botPts = strokePoints(w, 0, bottom, rand, 1.1, -0.8, 6);

  const endBulge = capEnd ? 1.5 + rand() * 2.5 : 0;
  const startBulge = capStart ? 1 + rand() * 1.5 : 0;

  const d = [
    smoothPath(topPts),
    // The end: a shallow, slightly off-centre arc rather than a radius.
    `Q ${(w + endBulge).toFixed(2)} ${((top + bottom) / 2 + (rand() * 3 - 1.5)).toFixed(2)}, ${botPts[0][0].toFixed(2)} ${botPts[0][1].toFixed(2)}`,
    smoothPathTail(botPts),
    `Q ${(-startBulge).toFixed(2)} ${((top + bottom) / 2).toFixed(2)}, ${topPts[0][0].toFixed(2)} ${topPts[0][1].toFixed(2)}`,
    "Z",
  ].join(" ");

  const clipId = `barclip-${hashSeed(seed).toString(36)}`;

  // Streaks: horizontal lighter passes, inset from the ends so they read as
  // felt lifting mid-stroke rather than as a gradient.
  const streaks = Array.from({ length: 3 }, (_, i) => {
    const y = top + height * (0.18 + i * 0.3) + rand() * 4;
    const x0 = w * (0.04 + rand() * 0.12);
    const x1 = w * (0.72 + rand() * 0.24);
    if (x1 - x0 < 12) return null;
    return (
      <path
        key={i}
        d={smoothPath(strokePoints(x0, x1, y, rand, 0.8, 0.5, 5))}
        fill="none"
        stroke="#ffffff"
        strokeWidth={1.6 + rand() * 2.2}
        strokeLinecap="round"
        opacity={0.13 + rand() * 0.09}
      />
    );
  });

  return (
    <svg
      width={w + 10}
      height={height + pad * 2}
      viewBox={`0 0 ${w + 10} ${height + pad * 2}`}
      aria-hidden
      style={{ display: "block", overflow: "visible" }}
    >
      <defs>
        <clipPath id={clipId}>
          <path d={d} />
        </clipPath>
      </defs>
      <path d={d} fill={color} />
      <g clipPath={`url(#${clipId})`}>
        {streaks}
        {/* Where the marker stopped: pigment pools against the end. Clipped to
            the bar, so it darkens the rim without drawing outside it. */}
        {capEnd && w > 14 && (
          <path
            d={smoothPath(vStrokePoints(top - 2, bottom + 2, w - 3, rand, 1.2, 0, 4))}
            fill="none"
            stroke="#000000"
            strokeWidth={7}
            strokeLinecap="round"
            opacity={0.15}
          />
        )}
      </g>
    </svg>
  );
}

// ─── Boxes and marks ────────────────────────────────────────────────────────

/**
 * A hand-drawn rectangle.
 *
 * **Four separate edge strokes, not one smoothed loop.** The obvious
 * implementation — jitter eight points round the perimeter and run the same
 * Catmull-Rom through them — is what the first version did, and it bulges
 * grotesquely: a spline through a right angle overshoots the corner, so the box
 * grew a balloon on one side and a dent on the other. Stroking each edge
 * separately, with a few pixels of overshoot at each end so the corners cross
 * the way a hand's do, is both more correct and closer to how the mark is
 * actually made.
 */
export function InkBox({
  width,
  height,
  seed,
  color = COLORS.correction,
  weight = 3.5,
  fill,
}: {
  width: number;
  height: number;
  seed: string;
  color?: string;
  weight?: number;
  fill?: string;
}) {
  const rand = rng(seed);
  const x0 = weight;
  const x1 = width - weight;
  const y0 = weight;
  const y1 = height - weight;
  const w = x1 - x0;
  const h = y1 - y0;

  /** How far past the corner the pen carried, proportional to the edge. */
  const over = (len: number) => scaled(len, 0.012, 3, 20) * (0.5 + rand());
  const ampFor = (len: number) => scaled(len, 0.004, 1.4, 5.5);
  const bowFor = (len: number) => scaled(len, 0.005, 1.2, 7);
  const segsFor = (len: number) => Math.round(scaled(len, 1 / 130, 5, 14));

  const edges = [
    strokePoints(x0 - over(w), x1 + over(w), y0, rand, ampFor(w), bowFor(w), segsFor(w)),
    vStrokePoints(y0 - over(h), y1 + over(h), x1, rand, ampFor(h), -bowFor(h), segsFor(h)),
    strokePoints(x1 + over(w), x0 - over(w), y1, rand, ampFor(w), -bowFor(w), segsFor(w)),
    vStrokePoints(y1 + over(h), y0 - over(h), x0, rand, ampFor(h), bowFor(h), segsFor(h)),
  ];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      style={{ display: "block", overflow: "visible" }}
    >
      {fill && (
        <path
          d={`M ${x0} ${y0} L ${x1} ${y0} L ${x1} ${y1} L ${x0} ${y1} Z`}
          fill={fill}
          stroke="none"
        />
      )}
      {edges.map((pts, i) => (
        <path
          key={i}
          d={smoothPath(pts)}
          fill="none"
          stroke={color}
          strokeWidth={weight}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}

/** A circled number — the podium's rank marks. */
export function InkCircleNum({
  size,
  seed,
  color = COLORS.ink,
  weight = 3,
}: {
  size: number;
  seed: string;
  color?: string;
  weight?: number;
}) {
  const rand = rng(seed);
  const r = size / 2 - weight;
  const cx = size / 2;
  const cy = size / 2;
  const steps = 14;
  const pts: Pt[] = [];
  // A hand-drawn circle is an ellipse that does not quite close, so it is drawn
  // slightly past a full turn.
  const turn = Math.PI * 2 + 0.35 + rand() * 0.3;
  const start = rand() * Math.PI * 2;
  const squashX = 1 + (rand() * 0.1 - 0.05);
  const squashY = 1 + (rand() * 0.1 - 0.05);
  for (let i = 0; i <= steps; i++) {
    const a = start + (turn * i) / steps;
    const wobble = 1 + (rand() * 0.055 - 0.0275);
    pts.push([cx + Math.cos(a) * r * squashX * wobble, cy + Math.sin(a) * r * squashY * wobble]);
  }
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden
      style={{ display: "block", overflow: "visible", position: "absolute", inset: 0 }}
    >
      <path d={smoothPath(pts)} fill="none" stroke={color} strokeWidth={weight} strokeLinecap="round" />
    </svg>
  );
}
