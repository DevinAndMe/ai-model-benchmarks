# /// script
# requires-python = ">=3.10"
# dependencies = ["pillow"]
# ///
"""Fit a staged project's images to the Ren'Py window.

    uv run scripts/fit-to-window.py <project-dir> [--dry-run]

Ren'Py draws an image at its native pixel size inside the virtual resolution and
does not scale it to fit. That cuts both ways and the two directions look like
different bugs:

  too small   a 1376x768 background in a 1920x1080 project leaves bare window —
              a transparency checkerboard around the art while playing.
  too tall    a 1088x1920 sprite anchored at yalign 1.0 runs off the top of the
              screen. You get a coat and no head.

`stubSize` in stubImage.ts already gets this right: every stub is cut to the
1080-tall window. The two generator paths did not follow it — `draftSize` sized
to the long edge (portrait sprites came out 1920 tall) and the nano-banana pass
sent no `resolution` at all, so Replicate's default of 1K came back undersized.
Both are fixed at the source now; this repairs what they already drew.

Landscape art is fitted to cover the window and may overhang by up to 15px on
one axis — over-filling is free, under-filling is the visible defect. Portrait
art is fitted to sit inside 1080 so the head survives. Aspect ratio is always
preserved; nothing is stretched or cropped.

`--key-sprites` additionally cuts the paper out from behind a sprite. Every
asset the manifest calls a `sprite` asks its prompt for a transparent
background and neither generator can produce one — nano-banana returns RGB with
no alpha channel at all, Z-Image returns RGBA that is 0% transparent — so a
standing figure is drawn as an opaque rectangle and covers the background it is
supposed to stand in front of. The cut is a flood fill inward from the border,
so only paper actually connected to the edge is removed; a light patch in the
middle of a coat is never touched, which is what makes this safe on graphite
line art. It is a presentation step, not an edit to the model's answer — the
script and the manifest are untouched, and `art-pass.ps1 -Force` redraws from
the model's own prompts to undo it.
"""

import json
import sys
from pathlib import Path

from PIL import Image

STAGE_W, STAGE_H = 1920, 1080


def target(w: int, h: int) -> tuple[int, int]:
    """The size this image should be drawn at, preserving its aspect ratio."""
    if w >= h:
        # Landscape: cover the window. Scale on whichever axis is short.
        s = max(STAGE_W / w, STAGE_H / h)
    else:
        # Portrait: fit inside the window height, so the top of the figure stays
        # on screen. Width follows and is always well under 1920 at these ratios.
        s = STAGE_H / h
    return max(1, round(w * s)), max(1, round(h * s))


def key_paper(im: Image.Image, threshold: int = 232) -> tuple[Image.Image, int]:
    """Make border-connected paper transparent. Returns the image and % cut."""
    rgba = im.convert("RGBA")
    px = rgba.load()
    w, h = rgba.size

    # Seed from every border pixel that is paper-bright, then flood inward.
    # Interior highlights never reach the border, so they keep their opacity.
    seen = bytearray(w * h)
    stack = []
    for x in range(w):
        for y in (0, h - 1):
            stack.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            stack.append((x, y))

    cut = 0
    while stack:
        x, y = stack.pop()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        r, g, b, a = px[x, y]
        if r < threshold or g < threshold or b < threshold:
            continue
        px[x, y] = (r, g, b, 0)
        cut += 1
        if x > 0:
            stack.append((x - 1, y))
        if x < w - 1:
            stack.append((x + 1, y))
        if y > 0:
            stack.append((x, y - 1))
        if y < h - 1:
            stack.append((x, y + 1))

    return rgba, round(100 * cut / (w * h))


def already_keyed(path: Path) -> bool:
    """True if this sprite already has real transparency, so re-running is a no-op.

    Both generators hand back something nominally RGBA, so the mode says
    nothing — Z-Image's alpha channel is fully opaque everywhere. Only the
    pixels answer the question.
    """
    with Image.open(path) as im:
        if im.mode != "RGBA":
            return False
        alpha = im.getchannel("A")
    return alpha.getextrema()[0] < 16


def main() -> int:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    dry = "--dry-run" in sys.argv
    key = "--key-sprites" in sys.argv
    if not args:
        print(__doc__)
        return 2

    project = Path(args[0])
    images = project / "game" / "images"
    if not images.is_dir():
        print(f"no game/images under {project}")
        return 1

    manifest = project / "art-manifest.json"
    kinds = {}
    if manifest.exists():
        kinds = {a["id"]: a.get("kind", "?") for a in json.loads(manifest.read_text("utf8")).get("assets", [])}

    changed = 0
    total = len(list(images.glob("*.png")))
    for png in sorted(images.glob("*.png")):
        kind = kinds.get(png.stem, "?")
        wants_key = key and kind == "sprite" and not already_keyed(png)
        with Image.open(png) as im:
            w, h = im.size
            tw, th = target(w, h)
            if (tw, th) == (w, h) and not wants_key:
                print(f"  ok    {png.name:<26} {w}x{h}")
                continue
            what = []
            if (tw, th) != (w, h):
                what.append(f"{w}x{h} -> {tw}x{th}")
            if dry:
                if wants_key:
                    what.append("key paper")
                print(f"  would {png.name:<26} {', '.join(what)}  [{kind}]")
                changed += 1
                continue
            # LANCZOS both ways: it is the right filter for downscaling line art
            # and does no worse than the alternatives going up. Key before the
            # resize so the flood fill runs on hard pixel edges, not on the soft
            # ones interpolation leaves behind.
            out = im.convert("RGBA")
            if wants_key:
                out, pct = key_paper(out)
                what.append(f"keyed {pct}% to alpha")
            if (tw, th) != (w, h):
                out = out.resize((tw, th), Image.LANCZOS)
        out.save(png)
        print(f"  fixed {png.name:<26} {', '.join(what)}  [{kind}]")
        changed += 1

    print(f"\n  {changed} image(s) {'would be ' if dry else ''}fixed, {total - changed} already correct.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
