/// <reference path="./js-aruco2.d.ts" />
import { AR } from 'js-aruco2';
import sheets from './sheets.json';
import type { Gray, Markers, Picture, Pixel } from './types';

export function toGray({ width, height, data }: Picture): Gray {
  const out = new Uint8Array(width * height);
  for (let i = 0, j = 0; i < out.length; i++, j += 4) out[i] = (data[j]! * 77 + data[j + 1]! * 150 + data[j + 2]! * 29) >> 8;
  return { width, height, data: out };
}

/** Brightness between pixels. Not a number outside the picture. */
export function brightness({ width, height, data }: Gray, x: number, y: number): number {
  if (!(x >= 0 && y >= 0 && x < width - 1 && y < height - 1)) return NaN;
  const i = Math.floor(x);
  const j = Math.floor(y);
  const a = x - i;
  const b = y - j;
  const o = j * width + i;
  return (data[o]! * (1 - a) + data[o + 1]! * a) * (1 - b) + (data[o + width]! * (1 - a) + data[o + width + 1]! * a) * b;
}

type Line = [x: number, y: number, dx: number, dy: number];
/** The best line through points. The worst fifth is left out. */
function lineThrough(points: Pixel[]): Line {
  const best = (list: Pixel[]): Line => {
    const mx = list.reduce((s, p) => s + p[0], 0) / list.length;
    const my = list.reduce((s, p) => s + p[1], 0) / list.length;
    let [xx, xy, yy] = [0, 0, 0];
    for (const p of list) {
      const x = p[0] - mx;
      const y = p[1] - my;
      xx += x * x;
      xy += x * y;
      yy += y * y;
    }
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
    return [mx, my, Math.cos(angle), Math.sin(angle)];
  };
  const l = best(points);
  const away = (p: Pixel) => Math.abs((p[0] - l[0]) * l[3] - (p[1] - l[1]) * l[2]);
  return best([...points].sort((a, b) => away(a) - away(b)).slice(0, Math.ceil(points.length * 0.8)));
}
function crossing(a: Line, b: Line): Pixel | null {
  const d = a[2] * b[3] - a[3] * b[2];
  if (Math.abs(d) < 1e-6) return null;
  const t = ((b[0] - a[0]) * b[3] - (b[1] - a[1]) * b[2]) / d;
  return [a[0] + t * a[2], a[1] + t * a[3]];
}

/** Moves a marker's corners to a fraction of a pixel, by fitting each side to where dark meets light. */
function sharpen(g: Gray, rough: Pixel[]): Pixel[] | null {
  let corners = rough;
  for (let pass = 0; pass < 3; pass++) {
    const lines: Line[] = [];
    for (let k = 0; k < 4; k++) {
      const p = corners[k]!;
      const q = corners[(k + 1) % 4]!;
      const n = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (n < 8) return null;
      const nx = (q[1] - p[1]) / n;
      const ny = -(q[0] - p[0]) / n;
      const reach = pass ? Math.max(2, Math.min(4, n * 0.07)) : Math.max(2.5, Math.min(7, n * 0.12));
      const count = Math.max(8, Math.min(60, Math.floor(n * 0.76)));
      const points: Pixel[] = [];
      for (let i = 0; i < count; i++) {
        const t = 0.12 + (0.76 * (i + 0.5)) / count;
        const x = p[0] + (q[0] - p[0]) * t;
        const y = p[1] + (q[1] - p[1]) * t;
        let sum = 0;
        let moment = 0;
        for (let o = -reach; o <= reach; o += 0.5) {
          const rise = brightness(g, x + nx * (o + 0.5), y + ny * (o + 0.5)) - brightness(g, x + nx * (o - 0.5), y + ny * (o - 0.5));
          if (rise > 0) {
            // light outside, dark inside
            sum += rise * rise;
            moment += rise * rise * o;
          }
        }
        if (sum > 60) points.push([x + (nx * moment) / sum, y + (ny * moment) / sum]);
      }
      if (points.length < 6) return null;
      lines.push(lineThrough(points));
    }
    const next: Pixel[] = [];
    for (let k = 0; k < 4; k++) {
      const c = crossing(lines[(k + 3) % 4]!, lines[k]!);
      if (!c || Math.hypot(c[0] - corners[k]![0], c[1] - corners[k]![1]) > 9) return null;
      next.push(c);
    }
    corners = next;
  }
  return corners;
}

/** Half the size, because large markers are easier to find in a small picture. */
function halved({ width, height, data }: Gray): Picture {
  const w = width >> 1;
  const h = height >> 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = 2 * y * width + 2 * x;
      const o = (y * w + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = (data[a]! + data[a + 1]! + data[a + width]! + data[a + width + 1]!) >> 2;
      out[o + 3] = 255;
    }
  return { width: w, height: h, data: out };
}

let detector: InstanceType<typeof AR.Detector> | undefined;

export function findMarkers(picture: Picture, gray = toGray(picture)): Markers {
  detector ??= new AR.Detector({ dictionaryName: sheets.dictionary, maxHammingDistance: sheets.maxWrongBits });
  const out: Markers = {};
  const look = (p: Picture, times: number) => {
    for (const { id, corners } of detector!.detect(p)) {
      const sharp = out[id] ? null : sharpen(gray, corners.map((c) => [(c.x + 0.5) * times - 0.5, (c.y + 0.5) * times - 0.5]));
      if (sharp) out[id] = sharp;
    }
  };
  look(picture, 1);
  look(halved(gray), 2);
  return out;
}
