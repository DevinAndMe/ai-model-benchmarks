// Answer key for tailwind-quick-ten. Order matches the ===PART=== order of the prompt.
//
// Each answer is compiled with the real Tailwind v4 compiler and rendered in headless
// Chrome, and the checks measure the result, so any set of classes that produces the
// layout passes. `alternates` hold a second implementation to prove that. Helpers
// available in `expr`: q(sel), r(sel) for the bounding rect, cs(sel) for computed
// style, near(a, b, tolerance = 1).

import type { TailwindPart } from "../../../scripts/composite/types";

export const grader = "tailwind" as const;

const BLUE_500 = "oklch(0.623 0.214 259.815)";
const BLUE_600 = "oklch(0.546 0.245 262.881)";
const GREEN_600 = "oklch(0.627 0.194 149.214)";
const GRAY_900 = "oklch(0.21 0.034 264.665)";
const WHITE = "rgb(255, 255, 255)";
const sameColor = (sel: string, prop: string, want: string) =>
  `cs(${JSON.stringify(sel)})[${JSON.stringify(prop)}] === ${JSON.stringify(want)}`;

const centered = "near(r('#box').left + r('#box').width / 2, innerWidth / 2) && near(r('#box').top + r('#box').height / 2, innerHeight / 2)";

export const parts: TailwindPart[] = [
  {
    id: "centered-box",
    level: 1,
    checks: [
      { label: "size", expr: "near(r('#box').width, 240) && near(r('#box').height, 160)" },
      { label: "color", expr: sameColor("#box", "backgroundColor", BLUE_500) },
      { label: "centered at 1280x800", expr: centered },
      { label: "centered at 800x600", width: 800, height: 600, expr: centered },
    ],
    reference: `<div class="flex min-h-screen items-center justify-center"><div id="box" class="h-40 w-60 bg-blue-500"></div></div>`,
    alternates: [`<div id="box" class="fixed top-1/2 left-1/2 h-40 w-60 -translate-x-1/2 -translate-y-1/2 bg-blue-500"></div>`],
    wrong: [`<div class="flex justify-center"><div id="box" class="h-40 w-60 bg-blue-500"></div></div>`],
  },
  {
    id: "equal-columns",
    level: 1,
    checks: [
      { label: "row width", expr: "near(r('#row').width, 900)" },
      { label: "same top", expr: "near(r('#a').top, r('#b').top) && near(r('#b').top, r('#c').top)" },
      { label: "equal widths", expr: "near(r('#a').width, 289.33) && near(r('#b').width, 289.33) && near(r('#c').width, 289.33)" },
      { label: "16px gaps", expr: "near(r('#b').left - r('#a').right, 16) && near(r('#c').left - r('#b').right, 16)" },
      { label: "64px tall", expr: "near(r('#a').height, 64) && near(r('#b').height, 64) && near(r('#c').height, 64)" },
    ],
    reference: `<div id="row" class="flex w-[900px] gap-4"><div id="a" class="h-16 flex-1"></div><div id="b" class="h-16 flex-1"></div><div id="c" class="h-16 flex-1"></div></div>`,
    alternates: [`<div id="row" class="grid w-[900px] grid-cols-3 gap-4"><div id="a" class="h-16"></div><div id="b" class="h-16"></div><div id="c" class="h-16"></div></div>`],
    wrong: [`<div id="row" class="flex w-[900px] gap-2"><div id="a" class="h-16 flex-1"></div><div id="b" class="h-16 flex-1"></div><div id="c" class="h-16 flex-1"></div></div>`],
  },
  {
    id: "truncate",
    level: 2,
    checks: [
      { label: "200px wide", expr: "near(r('#t').width, 200)" },
      { label: "text kept", expr: "q('#t').textContent.trim() === 'The quick brown fox jumps over the lazy dog and keeps on running'" },
      { label: "one line", expr: "cs('#t').whiteSpace === 'nowrap' || cs('#t').textWrapMode === 'nowrap'" },
      { label: "ellipsis", expr: "cs('#t').textOverflow === 'ellipsis' && cs('#t').overflowX === 'hidden'" },
      { label: "overflowing", expr: "q('#t').scrollWidth > q('#t').clientWidth" },
    ],
    reference: `<p id="t" class="w-[200px] truncate">The quick brown fox jumps over the lazy dog and keeps on running</p>`,
    alternates: [`<p id="t" class="w-[200px] overflow-hidden text-ellipsis whitespace-nowrap">The quick brown fox jumps over the lazy dog and keeps on running</p>`],
    wrong: [`<p id="t" class="w-[200px] overflow-hidden">The quick brown fox jumps over the lazy dog and keeps on running</p>`],
  },
  {
    id: "responsive-stack",
    level: 2,
    checks: [
      { label: "stacked at 767px", width: 767, expr: "r('#left').bottom <= r('#right').top + 1" },
      { label: "side by side at 768px", width: 768, expr: "near(r('#left').top, r('#right').top) && r('#left').right <= r('#right').left + 1" },
      { label: "side by side at 1280px", expr: "near(r('#left').top, r('#right').top) && r('#left').right <= r('#right').left + 1" },
    ],
    reference: `<div id="wrap" class="flex flex-col md:flex-row"><div id="left">L</div><div id="right">R</div></div>`,
    alternates: [`<div id="wrap" class="grid md:grid-cols-2"><div id="left">L</div><div id="right">R</div></div>`],
    wrong: [`<div id="wrap" class="flex flex-row md:flex-col"><div id="left">L</div><div id="right">R</div></div>`],
  },
  {
    id: "hover-button",
    level: 2,
    checks: [
      { label: "base color", expr: sameColor("#b", "backgroundColor", BLUE_600) },
      { label: "white text", expr: sameColor("#b", "color", WHITE) },
      { label: "8px radius", expr: "cs('#b').borderTopLeftRadius === '8px'" },
      { label: "hover color", hover: "#b", expr: sameColor("#b", "backgroundColor", GREEN_600) },
    ],
    reference: `<button id="b" class="rounded-lg bg-blue-600 text-white hover:bg-green-600">Save</button>`,
    alternates: [`<button id="b" class="rounded-[8px] bg-blue-600 px-4 py-2 text-white transition-colors duration-100 hover:bg-green-600">Save</button>`],
    wrong: [`<button id="b" class="rounded-lg bg-blue-600 text-white focus:bg-green-600">Save</button>`],
  },
  {
    id: "corner-badge",
    level: 3,
    checks: [
      { label: "card size", expr: "near(r('#card').width, 200) && near(r('#card').height, 120)" },
      { label: "badge size", expr: "near(r('#badge').width, 24) && near(r('#badge').height, 24)" },
      { label: "inside the card", expr: "q('#card').contains(q('#badge'))" },
      { label: "centered on corner", expr: "near(r('#badge').left + 12, r('#card').right) && near(r('#badge').top + 12, r('#card').top)" },
    ],
    reference: `<div id="card" class="relative mt-8 ml-8 h-[120px] w-[200px]"><div id="badge" class="absolute -top-3 -right-3 h-6 w-6"></div></div>`,
    alternates: [`<div id="card" class="relative mt-8 ml-8 h-[120px] w-[200px]"><div id="badge" class="absolute top-0 right-0 h-6 w-6 translate-x-1/2 -translate-y-1/2"></div></div>`],
    wrong: [`<div id="card" class="relative mt-8 ml-8 h-[120px] w-[200px]"><div id="badge" class="absolute top-0 right-0 h-6 w-6"></div></div>`],
  },
  {
    id: "twelve-column-grid",
    level: 3,
    checks: [
      { label: "grid", expr: "cs('#g').display === 'grid' && cs('#g').gridTemplateColumns.split(' ').length === 12" },
      { label: "1200px wide", expr: "near(r('#g').width, 1200)" },
      { label: "widths", expr: "near(r('#main').width, 800) && near(r('#side').width, 400)" },
      { label: "same row", expr: "near(r('#main').top, r('#side').top) && near(r('#main').right, r('#side').left)" },
    ],
    reference: `<div id="g" class="grid w-[1200px] grid-cols-12"><div id="main" class="col-span-8"></div><div id="side" class="col-span-4"></div></div>`,
    wrong: [`<div id="g" class="grid w-[1200px] grid-cols-12 gap-4"><div id="main" class="col-span-8"></div><div id="side" class="col-span-4"></div></div>`],
  },
  {
    id: "system-dark-mode",
    level: 3,
    checks: [
      { label: "light background", expr: sameColor("#panel", "backgroundColor", WHITE) },
      { label: "light text", expr: sameColor("#panel", "color", GRAY_900) },
      { label: "dark background", dark: true, expr: sameColor("#panel", "backgroundColor", GRAY_900) },
      { label: "dark text", dark: true, expr: sameColor("#panel", "color", WHITE) },
    ],
    reference: `<div id="panel" class="bg-white text-gray-900 dark:bg-gray-900 dark:text-white">Hello</div>`,
    wrong: [`<div id="panel" class="bg-gray-900 text-white">Hello</div>`],
  },
  {
    id: "sticky-header",
    level: 4,
    checks: [
      { label: "header 64px", expr: "near(r('#head').height, 64)" },
      { label: "content 2000px", expr: "near(r('#content').height, 2000)" },
      { label: "content starts below header", expr: "r('#content').top >= r('#head').bottom - 1" },
      { label: "header stays when scrolled", scrollY: 500, expr: "scrollY > 400 && near(r('#head').top, 0)" },
    ],
    reference: `<header id="head" class="sticky top-0 h-16"></header><main id="content" class="h-[2000px]"></main>`,
    alternates: [`<header id="head" class="fixed inset-x-0 top-0 h-16"></header><main id="content" class="mt-16 h-[2000px]"></main>`],
    wrong: [`<header id="head" class="fixed inset-x-0 top-0 h-16"></header><main id="content" class="h-[2000px]"></main>`],
  },
  {
    id: "app-layout",
    level: 4,
    checks: [
      ...[
        { label: "1280x800", width: 1280, height: 800 },
        { label: "1000x600", width: 1000, height: 600 },
      ].flatMap((v) => [
        { ...v, label: `top bar at ${v.label}`, expr: "near(r('#top').top, 0) && near(r('#top').height, 64) && near(r('#top').width, innerWidth)" },
        { ...v, label: `footer at ${v.label}`, expr: "near(r('#foot').bottom, innerHeight) && near(r('#foot').height, 48) && near(r('#foot').width, innerWidth)" },
        { ...v, label: `sidebar at ${v.label}`, expr: "near(r('#side').left, 0) && near(r('#side').width, 256) && near(r('#side').top, 64) && near(r('#side').bottom, innerHeight - 48)" },
        { ...v, label: `main at ${v.label}`, expr: "near(r('#main').left, 256) && near(r('#main').right, innerWidth) && near(r('#main').top, 64) && near(r('#main').bottom, innerHeight - 48)" },
        { ...v, label: `no scroll at ${v.label}`, expr: "document.documentElement.scrollHeight <= innerHeight" },
      ]),
    ],
    reference: `<div class="flex h-screen flex-col"><header id="top" class="h-16 shrink-0"></header><div class="flex min-h-0 flex-1"><aside id="side" class="w-64 shrink-0"></aside><main id="main" class="flex-1"></main></div><footer id="foot" class="h-12 shrink-0"></footer></div>`,
    alternates: [`<div class="grid h-screen grid-cols-[256px_1fr] grid-rows-[64px_1fr_48px]"><header id="top" class="col-span-2"></header><aside id="side"></aside><main id="main"></main><footer id="foot" class="col-span-2"></footer></div>`],
    wrong: [`<div class="flex min-h-screen flex-col"><header id="top" class="h-16"></header><div class="flex"><aside id="side" class="w-64"></aside><main id="main" class="flex-1"></main></div><footer id="foot" class="h-12"></footer></div>`],
  },
];
