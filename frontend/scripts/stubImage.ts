// Flat-color stand-in art, so a staged visual novel runs before a cent has been
// spent drawing it.
//
// A PNG encoder in a hundred lines and no dependency. Solid RGBA, filter 0, one
// IDAT — which deflates a flat color down to a couple of kilobytes however big
// the frame is. That size difference is load-bearing downstream: `art-pass.ps1`
// decides whether an image is still a stub by looking at its byte count, so a
// re-run skips what it already drew without keeping a manifest of its own.

import zlib from "zlib";

/** Ren'Py's window. Stubs are cut to fill it so composition survives the art pass. */
export const STAGE_HEIGHT = 1080;

export const ASPECT_RATIOS: Record<string, number> = {
  "16:9": 16 / 9,
  "9:16": 9 / 16,
  "1:1": 1,
  "3:2": 3 / 2,
  "2:3": 2 / 3,
  "4:3": 4 / 3,
  "3:4": 3 / 4,
};

export function stubSize(aspect: string): { width: number; height: number } {
  const ratio = ASPECT_RATIOS[aspect] ?? 16 / 9;
  return { width: Math.round(STAGE_HEIGHT * ratio), height: STAGE_HEIGHT };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** id → a stable, well-separated hue, so two assets never collide by accident. */
export function hueOf(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % 360;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60
      ? [c, x, 0]
      : h < 120
        ? [x, c, 0]
        : h < 180
          ? [0, c, x]
          : h < 240
            ? [0, x, c]
            : h < 300
              ? [x, 0, c]
              : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

/**
 * One stub.
 *
 * Backgrounds fill the frame with a darker border. Sprites are a standing band
 * with transparent margins — so a sprite reads as a figure standing in a scene
 * rather than as a rectangle covering it, and a script that shows a sprite where
 * it meant a background is obvious the moment it plays.
 */
export function stubPng(width: number, height: number, id: string, kind: string): Buffer {
  const hue = hueOf(id);
  const sprite = kind === "sprite";
  const [r, g, b] = hslToRgb(hue, sprite ? 0.55 : 0.38, sprite ? 0.62 : 0.34);
  const [br, bg, bb] = hslToRgb(hue, 0.5, 0.16);

  const border = Math.max(4, Math.round(height * 0.012));
  const bandFrom = sprite ? Math.round(width * 0.22) : 0;
  const bandTo = sprite ? Math.round(width * 0.78) : width;

  const raw = Buffer.alloc(height * (width * 4 + 1));
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      if (x < bandFrom || x >= bandTo) {
        o += 4; // transparent margin
        continue;
      }
      const edge = x - bandFrom < border || bandTo - x <= border || y < border || height - y <= border;
      raw[o++] = edge ? br : r;
      raw[o++] = edge ? bg : g;
      raw[o++] = edge ? bb : b;
      raw[o++] = 255;
    }
  }

  return encodePng(width, height, raw);
}

/**
 * A PNG around scanlines that already carry their per-row filter byte — the
 * layout `stubPng` above builds, and the one any other stub generator should
 * build. Exported so a second kind of stand-in (the slot machine's 4x4 symbol
 * contact sheet) gets the same encoder rather than a second copy of it.
 */
export function encodePng(width: number, height: number, scanlines: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filtering
  ihdr[12] = 0; // no interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", zlib.deflateSync(scanlines, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}
