import type { Point } from '@metal-made/toolpath';

const EVERY = 5; // degrees around the front of the tool
const ALONG = 0.4; // mm between the spots it looks at
const INSIDE = 0.01; // looks this far within the edge of the tool, so rounding in the program doesn't count
const BEHIND = 0.05; // what the tool cut this far back is gone
const SCRAPE = 0.1; // on its way down it may touch a wall this much, which is far less than a strip
const FLAKE = 0.05; // stock thinner than twice this is a flake between two maps, not something a tool lands on
const LAYER = 0.02;
const BUCKET = 1;

const squareOf = (x: number, y: number) => (x + 5000) * 10000 + y + 5000;

interface Swept {
  a: Point;
  b: Point;
  radius: number;
}

/** Whether a move clears a spot down to a height. */
function takes({ a, b, radius }: Swept, x: number, y: number, z: number): boolean {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / length2)) : 0;
  const [ex, ey] = [x - a[0] - dx * t, y - a[1] - dy * t];
  if (ex * ex + ey * ey >= radius * radius) return false;
  // straight down, the tool ends at the lower of the two
  return length2 ? a[2] + (b[2] - a[2]) * t <= z : Math.min(a[2], b[2]) <= z;
}

/**
 * How wide a tool cuts, worked out from every move the program made on this side before. The height maps are too coarse
 * for that: a strip can be thinner than one of their cells.
 */
export class WidthGauge {
  /** Per square of the blank and per lowest height, so a look at one depth skips the moves above it. */
  private readonly swept = new Map<number, Map<number, Swept[]>>();

  /** Call it after `widest`, for every move below the top of the blank. */
  add(a: Point, b: Point, radius: number): void {
    const move = { a, b, radius };
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / BUCKET));
    const places = new Set<number>();
    const reach = Math.ceil(radius / BUCKET);
    for (let i = 0; i <= n; i++) {
      const [x, y] = [Math.floor((a[0] + ((b[0] - a[0]) * i) / n) / BUCKET), Math.floor((a[1] + ((b[1] - a[1]) * i) / n) / BUCKET)];
      for (let p = -reach; p <= reach; p++) for (let q = -reach; q <= reach; q++) places.add(squareOf(x + p, y + q));
    }
    const low = Math.min(a[2], b[2]);
    for (const place of places) {
      let levels = this.swept.get(place);
      if (!levels) this.swept.set(place, (levels = new Map()));
      const list = levels.get(low);
      if (list) list.push(move);
      else levels.set(low, [move]);
    }
  }

  /** The move that cut away a spot at a height, or null when it still stands as far as this side goes. */
  private cutBy(x: number, y: number, z: number, likely: Swept | null): Swept | null {
    if (likely && takes(likely, x, y, z)) return likely;
    const levels = this.swept.get(squareOf(Math.floor(x / BUCKET), Math.floor(y / BUCKET)));
    if (!levels) return null;
    for (const [low, list] of levels) {
      if (low > z) continue;
      // the last moves were probably the nearest
      for (let i = list.length - 1; i >= 0; i--) if (takes(list[i]!, x, y, z)) return list[i]!;
    }
    return null;
  }

  /** Whether a tool that goes straight down meets stock under it, which it then cuts with its whole end. */
  private landsOn([x, y, z]: Point, radius: number, shallow: number, stands: (x: number, y: number, z: number) => boolean): boolean {
    const height = z + shallow + LAYER;
    const holds = (px: number, py: number) => stands(px, py, height) && !this.cutBy(px, py, height, null);
    for (const share of [0, 0.25, 0.5, 0.75, 1])
      for (let angle = 0; angle < 360; angle += share ? EVERY : 360) {
        const r = share * (radius - SCRAPE);
        const [px, py] = [x + r * Math.cos((angle * Math.PI) / 180), y + r * Math.sin((angle * Math.PI) / 180)];
        if (holds(px, py) && holds(px - FLAKE, py) && holds(px + FLAKE, py) && holds(px, py - FLAKE) && holds(px, py + FLAKE)) return true;
      }
    return false;
  }

  /**
   * The widest strip the tool meets on a move, in mm, across the way it goes. Cuts up to `shallow` deep don't count.
   * `heights` are how far above the tip to look, besides just over that.
   */
  widest(a: Point, b: Point, radius: number, shallow: number, heights: number[], stands: (x: number, y: number, z: number) => boolean): number {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const length = Math.hypot(dx, dy);
    if (length < 1e-6) return b[2] < a[2] && this.landsOn(b, radius, shallow, stands) ? 2 * radius : 0;
    const heading = Math.atan2(dy, dx);
    const n = Math.max(1, Math.ceil(length / ALONG));
    let most = 0;
    // what cleared a spot probably cleared the next one too
    const likely: (Swept | null)[] = [];
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const [x, y, z] = [a[0] + dx * f, a[1] + dy * f, a[2] + (b[2] - a[2]) * f];
      for (const up of [shallow + LAYER, ...heights.filter((h) => h > shallow + LAYER)]) {
        let width = 0;
        for (let angle = -90 + EVERY / 2, k = 0; angle < 90; angle += EVERY, k++) {
          const turned = (angle * Math.PI) / 180;
          const r = radius - INSIDE;
          const [px, py] = [x + r * Math.cos(heading + turned), y + r * Math.sin(heading + turned)];
          const back = Math.min(BEHIND, length * f);
          // the move itself has already been past what is only just ahead of the tool
          if (Math.hypot(px - x + Math.cos(heading) * back, py - y + Math.sin(heading) * back) < radius) continue;
          likely[k] = this.cutBy(px, py, z + up, likely[k] ?? null);
          if (likely[k] || !stands(px, py, z + up)) continue;
          width += radius * Math.cos(turned) * ((EVERY * Math.PI) / 180);
        }
        most = Math.max(most, width);
      }
    }
    return most;
  }
}
