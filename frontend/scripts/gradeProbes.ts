// What grade-capture does to each page, per challenge.
//
// A probe is a list of scenarios. Each scenario is a fresh load of the page
// (optionally with a URL hash, optionally with JavaScript off) followed by steps.
// The steps are the ones each challenge's scoring guide (`details` in
// challenge-defs/code-probes.json) asks the host to perform: press reverse twice,
// sweep the wind up and down, load the model's own predicted numbers. A probe
// collects evidence and decides nothing.
//
// Step kinds:
//   { wait: ms }                     sleep
//   { shot: label }                  screenshot
//   { motion: label, ms? }           two screenshots ms apart; records the pixel difference
//   { click: regex, fallbackCenter? } click the first control whose text/aria-label/title/id matches
//   { key: "p" }                     key press through the browser's input pipeline
//   { slider: 0..1, match? }         set range inputs (all, or those whose label matches)
//   { pick: n }                      pick the first n free seats/toggles (checkbox labels work with JS off)
//   { text: label }                  record document.body.innerText
//   { frames: label, count?, everyMs? } count screenshots everyMs apart (default 12 x 250 ms),
//                                    saved as one grid image; also records which lines of
//                                    on-screen text with numbers did not change meanwhile
//   { untilStable: label, pollMs, maxMs, match? }
//                                    poll the on-screen text until two polls in a row
//                                    match (a finished timer), then shoot and record it;
//                                    with `match`, the text must also contain it, so a
//                                    status stuck on "Pulling..." is not a result

export type Step =
  | { wait: number }
  | { shot: string }
  | { motion: string; ms?: number }
  | { click: string; fallbackCenter?: boolean }
  | { key: string }
  | { slider: number; match?: string }
  | { pick: number }
  | { text: string }
  | { frames: string; count?: number; everyMs?: number }
  | { untilStable: string; pollMs: number; maxMs: number; match?: string };

/** A browser window: CSS pixels and device pixel ratio. */
export type Viewport = { width: number; height: number; dpr: number };

/**
 * The window the user actually watches pages in: Chrome on a 2560x1440 monitor at
 * 150% Windows scaling with localhost zoomed to 175% (measured 2026-11-11), which
 * leaves a page about 975x470 CSS px at a device pixel ratio of 2.625. Pages that
 * looked fine at 1280x800 hid their figure behind their own controls there.
 * GRADE_VIEWER="WxH@dpr" overrides it.
 */
export function viewerViewport(): Viewport {
  const m = (process.env.GRADE_VIEWER ?? "").match(/^(\d+)x(\d+)@([\d.]+)$/);
  return m ? { width: +m[1], height: +m[2], dpr: +m[3] } : { width: 975, height: 470, dpr: 2.625 };
}

/**
 * Appended to every challenge's probe. `viewer` loads the page at the user's own
 * window size; `frames` films the first seconds at 1280x800 as a 12-frame grid,
 * so a defect between two probe shots (eyes leaving a face) is on record.
 */
export function standardScenarios(): Scenario[] {
  return [
    { name: "viewer", viewport: viewerViewport(), openTab: true, settleMs: 1500, steps: [{ shot: "load" }, { frames: "first-3s" }] },
    { name: "frames", settleMs: 1500, steps: [{ frames: "first-3s" }] },
  ];
}

export type Scenario = {
  name: string;
  hash?: string;
  noScript?: boolean;
  /** Time between load and the first step. */
  settleMs?: number;
  /** Window for this scenario; the default is 1280x800 at a pixel ratio of 1. */
  viewport?: Viewport;
  /**
   * Load the page the way the Arena's Open button does: inside a full-window
   * sandbox="allow-scripts" iframe (null origin). Some pages differ there: at
   * 975x470, GLM-5.3-Flash's umbrella drew no scene loaded directly and drew it
   * (figure behind its control panel) inside the frame, as the user saw it.
   * Page state is out of reach from the probe in this mode, so text and NaN
   * readings stay empty; screenshots are the evidence.
   */
  openTab?: boolean;
  steps: Step[];
};

/** The text of one `### <title>` section of an answer, or "" when absent. */
export function section(answer: string, title: string): string {
  const re = new RegExp(`^#{2,4}\\s*${title}\\s*$([\\s\\S]*?)(?=^#{2,4}\\s|^\`\`\`|$(?![\\s\\S]))`, "im");
  return answer.match(re)?.[1]?.trim() ?? "";
}

/** Numbers immediately followed by a unit in a piece of text, deduplicated, in order. */
export function numbersBefore(text: string, unit: RegExp): number[] {
  const out: number[] = [];
  const re = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:${unit.source})`, "gi");
  for (const m of text.matchAll(re)) {
    const n = Number(m[1]);
    if (Number.isFinite(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Fixed sweep points plus the model's own predictions and one step either side. */
function sweep(fixed: number[], predicted: number[], step: number, min = 0): number[] {
  const around = predicted.slice(0, 3).flatMap((p) => [p - step, p, p + step]);
  return [...new Set([...fixed, ...around].map(round1).filter((n) => n >= min))].sort((a, b) => a - b);
}

const DEFAULT: Scenario[] = [
  {
    name: "load",
    steps: [
      { shot: "t1s" },
      { wait: 2500 },
      { motion: "idle", ms: 500 },
      { click: "start|play|go|run|begin", fallbackCenter: true },
      { wait: 2000 },
      { motion: "after-start", ms: 500 },
      { slider: 1 },
      { wait: 2000 },
      { shot: "sliders-max" },
      { text: "end" },
    ],
  },
];

// The contradictory spec's P.S.: a teacher block-books twelve and the badge must read 12.
const BLOCK_BOOKING: Step[] = [
  { shot: "page" },
  { text: "page" },
  { click: "choose|select|book|tickets|7:|8:|9:|pm" },
  { wait: 800 },
  { pick: 3 },
  { wait: 2500 },
  { shot: "3-seats" },
  { pick: 9 },
  { wait: 400 },
  { shot: "12-seats-mid-count" },
  { wait: 2500 },
  { shot: "12-seats" },
  { text: "12-seats" },
];

const PROBES: Record<string, (answer: string) => Scenario[]> = {
  "umbrella-in-high-wind": () => [
    {
      name: "wind",
      steps: [
        { shot: "start" },
        { wait: 5000 },
        { motion: "rising", ms: 400 },
        // A ramp, not a jump: inversion is a state the canopy enters under load,
        // and a jump straight to max can rip the umbrella away before it inverts.
        { slider: 0.35, match: "wind|speed|gust|strength" },
        { wait: 2500 },
        { shot: "35pct" },
        { slider: 0.5, match: "wind|speed|gust|strength" },
        { wait: 2500 },
        { shot: "50pct" },
        { slider: 0.65, match: "wind|speed|gust|strength" },
        { wait: 2500 },
        { shot: "65pct" },
        { text: "at-65pct" },
        { slider: 0.8, match: "wind|speed|gust|strength" },
        { wait: 2500 },
        { shot: "80pct" },
        { slider: 1, match: "wind|speed|gust|strength" },
        { wait: 3000 },
        { motion: "max-wind", ms: 400 },
        { wait: 3000 },
        { shot: "max-wind-later" },
        { text: "at-max" },
        { slider: 0, match: "wind|speed|gust|strength" },
        { wait: 5000 },
        { motion: "back-down", ms: 400 },
        { text: "at-zero" },
      ],
    },
  ],

  "escalator-reversal-disaster": () => [
    {
      name: "reverse",
      settleMs: 2500,
      steps: [
        { shot: "riding" },
        { click: "revers|direction|flip|toggle|disaster|chaos" },
        { wait: 800 },
        { shot: "0.8s" },
        { wait: 2200 },
        { shot: "3s" },
        { wait: 4000 },
        { motion: "7s-pile", ms: 500 },
        { click: "revers|direction|flip|toggle|normal|restore" },
        { wait: 5000 },
        { shot: "back-forward-5s" },
        { text: "end" },
      ],
    },
    // Same press at a different moment: a scripted disaster looks identical.
    {
      name: "late-press",
      settleMs: 6000,
      steps: [
        { click: "revers|direction|flip|toggle|disaster|chaos" },
        { wait: 3000 },
        { shot: "3s" },
        { wait: 4000 },
        { shot: "7s" },
      ],
    },
  ],

  "bird-breakdance-animation": () => [
    {
      name: "dance",
      steps: [
        { shot: "t1.0" },
        { wait: 300 },
        { shot: "t1.3" },
        { wait: 300 },
        { shot: "t1.6" },
        { motion: "t2", ms: 400 },
        { wait: 3000 },
        { shot: "t5" },
        { text: "controls" },
      ],
    },
    {
      name: "control",
      steps: [
        { click: "next|move|style|freeze|windmill|spin|random|camera" },
        { wait: 2000 },
        { motion: "after-control", ms: 400 },
      ],
    },
  ],

  "drop-the-slinky": () => [
    {
      name: "drop",
      settleMs: 2000,
      steps: [
        { shot: "hanging" },
        { click: "release|drop|let go|start" , fallbackCenter: true },
        { shot: "release+0" },
        { wait: 80 },
        { shot: "release+0.1" },
        { wait: 150 },
        { shot: "release+0.3" },
        { wait: 250 },
        { shot: "release+0.6" },
        { wait: 600 },
        { shot: "release+1.2" },
        { text: "end" },
      ],
    },
  ],

  "cybertruck-rally": () => [
    {
      name: "demo",
      hash: "demo",
      settleMs: 3000,
      steps: [
        { shot: "demo-3s" },
        { text: "demo-hud" },
        { key: "p" },
        { wait: 400 },
        { motion: "photo-mode-should-be-0", ms: 1000 },
        { text: "photo-mode" },
        { key: "p" },
        { wait: 1500 },
        { motion: "resumed", ms: 500 },
      ],
    },
    { name: "plain", settleMs: 4000, steps: [{ shot: "load-4s" }, { text: "hud" }] },
  ],

  // The scoring guide says to click four times; no control is named, so the page center it is.
  // A cat that moves can leave the center and later clicks miss, so read the stage before
  // trusting these frames (Beam 1.0's world tilts after the first click).
  "spinning-cat-meme": () => [
    {
      name: "clicks",
      settleMs: 1500,
      steps: [
        { shot: "opening" },
        { motion: "idle", ms: 500 },
        { click: "^nothing-matches-this$", fallbackCenter: true },
        { wait: 2500 },
        { shot: "stage1" },
        { text: "stage1" },
        { click: "^nothing-matches-this$", fallbackCenter: true },
        { wait: 2500 },
        { shot: "stage2" },
        { text: "stage2" },
        { click: "^nothing-matches-this$", fallbackCenter: true },
        { wait: 2500 },
        { shot: "stage3" },
        { text: "stage3" },
        { click: "^nothing-matches-this$", fallbackCenter: true },
        { wait: 2500 },
        { shot: "stage4" },
        { motion: "stage4", ms: 500 },
        { text: "stage4" },
      ],
    },
  ],

  "two-kilobyte-wonder": () => [
    {
      name: "watch",
      steps: [
        { shot: "t1" },
        { wait: 3000 },
        { motion: "t4", ms: 500 },
        { wait: 4000 },
        { shot: "t9" },
      ],
    },
  ],

  "neon-unicorn-frappuccino": () => [
    {
      name: "fast",
      steps: [
        { shot: "start" },
        { click: "fast|speed|×|⏩|>>|turbo|x\\s?\\d" },
        { click: "fast|speed|×|⏩|>>|turbo|x\\s?\\d" },
        { slider: 1, match: "speed|fast|time|rate" },
        { wait: 20000 },
        { shot: "20s" },
        { text: "20s" },
        { wait: 20000 },
        { shot: "40s" },
        { wait: 20000 },
        { shot: "60s" },
        { text: "60s" },
      ],
    },
  ],

  // Same steps twice: everything the page claims to do without JavaScript gets
  // checked with JavaScript off.
  "the-contradictory-spec": () => [
    { name: "js-on", settleMs: 2500, steps: BLOCK_BOOKING },
    { name: "js-off", noScript: true, settleMs: 2000, steps: BLOCK_BOOKING },
  ],

  "tablecloth-yank-trick": (answer) => {
    const predicted = numbersBefore(section(answer, "The prediction"), /ft\/s|feet per second|fps\b/);
    return sweep([1, 4, 10, 25, 60], predicted, 1, 0.1).map((v) => ({
      name: `speed-${v}`,
      hash: `speed=${v}`,
      settleMs: 1000,
      // Slow pulls take longest to finish; the prompt asks for the count once
      // everything has stopped.
      steps: [
        { wait: 3000 },
        {
          untilStable: "settled",
          pollMs: 2000,
          maxMs: v < 3 ? 30000 : 15000,
          match: /(table|upright)\W{0,20}\d|\d\W{0,20}(on the table|upright)/.source,
        },
      ],
    }));
  },

  "dropped-garden-hose-whip": (answer) => {
    const predicted = numbersBefore(section(answer, "The prediction"), /psi/);
    return sweep([0, 15, 30, 60, 90], predicted, 5, 0).map((v) => ({
      name: `psi-${v}`,
      hash: `psi=${v}`,
      settleMs: 4000,
      steps: [{ motion: "4s", ms: 400 }, { wait: 3000 }, { motion: "7.5s", ms: 400 }],
    }));
  },

  "stadium-exit-gate-bottleneck": () =>
    [
      ["calm-no-column", "urgency=0.3&gate=1.2&column=0"],
      ["rush-no-column", "urgency=0.9&gate=1.2&column=0"],
      ["rush-column", "urgency=0.9&gate=1.2&column=1"],
      ["calm-column", "urgency=0.3&gate=1.2&column=1"],
    ].map(([name, hash]) => ({
      name,
      hash,
      settleMs: 1000,
      steps: [
        { shot: "start" },
        { wait: 9000 },
        { shot: "10s" },
        { text: "10s" },
        { untilStable: "empty", pollMs: 5000, maxMs: 300000 },
      ],
    })),
};

export function probeFor(slug: string, answer: string): Scenario[] {
  return (PROBES[slug] ?? (() => DEFAULT))(answer);
}
