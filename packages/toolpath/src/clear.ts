import { climbLoops, grow, type Shape, type XY } from './flat';
import type { Box } from './geometry';
import { closeTo, nearest, trim, type PathWriter, type Probe, type Track } from './path';
import rules from './rules.json';

const MAX_RINGS = rules.clear.maxRings;

/** Whether any part of the loops comes near enough to touch the stock. */
function touches(loops: XY[][], stock: Box, radius: number): boolean {
  const near = (x: number, y: number) => x > stock[0] - radius && x < stock[3] + radius && y > stock[1] - radius && y < stock[4] + radius;
  return loops.some((loop) =>
    loop.some((a, i) => {
      const b = loop[(i + 1) % loop.length]!;
      for (let t = 0; t < 1; t += 0.02) if (near(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)) return true;
      return false;
    }),
  );
}

/** Where the middle of the tool may not come: this far around a shape. */
export interface Wall {
  shape: Shape;
  by: number;
}

/** Loops that follow the walls, the one along the wall first. A round end leaves a ridge in the middle unless it goes there too. */
export function rings(wall: Wall, stock: Box, radius: number, step: number, leave: number, probe: Probe, round?: boolean): Track[][] {
  const out: Track[][] = [];
  if (!wall.shape.length) {
    const around = (n: number) => {
      const e = radius - step * n;
      return [stock[0] - e, stock[1] - e, stock[3] + e, stock[4] + e] as const;
    };
    const fits = ([x0, y0, x1, y1]: ReturnType<typeof around>) => x1 - x0 >= 0.02 && y1 - y0 >= 0.02;
    const add = ([x0, y0, x1, y1]: ReturnType<typeof around>) => out.unshift(trim([[x0, y0], [x0, y1], [x1, y1], [x1, y0]], probe, radius));
    let n = 1;
    for (; n <= MAX_RINGS && fits(around(n)); n++) add(around(n));
    if (round && fits(around(n - 0.5))) add(around(n - 0.5));
    return out;
  }
  for (let k = 0; k < MAX_RINGS; k++) {
    const at = (n: number) => climbLoops(grow(wall.shape, wall.by + leave + n * step));
    let loops = at(k);
    const last = !loops.length;
    if (last && round && k) loops = at(k - 0.5);
    if (!loops.length) break;
    out.push(loops.flatMap((loop) => trim(loop, probe, radius)));
    if (last || !touches(loops, stock, radius)) break;
  }
  return out;
}

/** Clears everything around the part at one depth, working towards the walls. */
export function clearArea(writer: PathWriter, tracks: Track[][], step: number, cut: Parameters<PathWriter['cut']>[1]): void {
  // a loop waits for its neighbours one step further from the wall
  const items = tracks.flatMap((ring, k) => ring.map((track) => ({ track, k, waits: 0, next: [] as number[] })));
  items.forEach((a, i) => {
    for (const b of items)
      if (b.k === a.k + 1 && (closeTo(a.track, b.track, step * 1.6) || closeTo(b.track, a.track, step * 1.6))) {
        a.waits++;
        b.next.push(i);
      }
  });
  const open = items.filter((i) => !i.waits);
  while (open.length) {
    const i = nearest(open, writer.spot, ({ track }) => (track.closed ? track.points : [track.points[0]!]));
    const [item] = open.splice(i, 1);
    writer.cut(item!.track, cut);
    for (const n of item!.next) if (!--items[n]!.waits) open.push(items[n]!);
  }
}
