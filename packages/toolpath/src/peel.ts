import { areaOf, climbLoops, coarser, grow, outlineOutside, overlap, piecesOf, point, union, without, type Shape, type XY } from './flat';
import { lengthOf, type Track } from './path';
import rules from './rules.json';

/** Too little to go on for, in square mm of new room for the middle of the tool. */
const NO_PROGRESS = rules.peel.noProgress;
const TOLERANCE = rules.peel.tolerance; // a skin this thin is left for the next pass
const SHORTEST = rules.peel.shortest;
const TIGHTER = rules.peel.tighter; // how much sharper the bends may get once the wider ones no longer fit
const CLOSE = rules.peel.close;
const LOOSE = rules.peel.loose;
const ROUNDING = rules.peel.rounding; // share of a strip's width
const MOST_PASSES = rules.peel.mostPasses;
const ENTRY_SHARE = rules.peel.entryShare; // of the radius, so a spiral leaves no core

/** A pass takes a thin strip from the stock that the passes before it left. */
export interface Pass extends Track {
  /** Passes of a lower level come first where they are near. */
  level: number;
  /** Width of the strip where it is widest. */
  step: number;
  /** Where the middle of the tool can already be before this pass. */
  before: Shape;
}
/** Where the tool goes down a spiral into closed stock. */
export interface Entry {
  centre: XY;
  radius: number;
  level: number;
}
export interface Peeled {
  passes: Pass[];
  entries: Entry[];
  /** Where the middle of the tool can be when all is done, without touching stock. */
  free: Shape;
}

/**
 * How far a pass may move over, so that the tool never cuts wider than `width`, where the room it comes from
 * bends with at least this radius. A tool that fills its own hole meets stock almost halfway around, so it needs a far
 * smaller step there than along a straight edge.
 */
export function stepFor(bend: number, radius: number, width: number): number {
  const clear = 1 - width / radius; // the cosine of how far around the tool the cut reaches
  const b = bend + clear * radius;
  return -b + Math.sqrt(b * b + 2 * bend * radius * (1 - clear));
}

const disc = ([x, y]: XY, radius: number): Shape => grow([[point(x - CLOSE / 4, y - CLOSE / 4), point(x + CLOSE / 4, y - CLOSE / 4), point(x + CLOSE / 4, y + CLOSE / 4), point(x - CLOSE / 4, y + CLOSE / 4)]], radius);
/** What of a shape a disc of this radius can reach without leaving it. No corner of it is sharper. */
const rounded = (shape: Shape, radius: number, tolerance?: number): Shape => (shape.length ? grow(grow(shape, -radius, tolerance), radius, tolerance) : []);

/** The spot furthest from every edge, and how far that is, up to a limit. */
function roomiest(shape: Shape, most: number): { centre: XY; room: number } | null {
  let [low, high] = [0, most];
  let inner = grow(shape, -most);
  if (inner.length) low = most;
  else
    while (high - low > CLOSE) {
      const middle = (low + high) / 2;
      const next = grow(shape, -middle);
      if (next.length) [low, inner] = [middle, next];
      else high = middle;
    }
  const loop = climbLoops(inner).sort((a, b) => b.length - a.length)[0];
  if (!loop) return null;
  // a corner of what is left is as far from the edges as asked, whatever its shape
  return { centre: loop[0]!, room: low };
}

interface Peeling {
  /** Where the middle of the tool may come. */
  room: Shape;
  /** Where it touches no stock, before the first pass. */
  free: Shape;
  radius: number;
  /** The widest cut. */
  width: number;
  /** Radius of the sharpest and the widest bends the middle of the tool makes. */
  sharpest: number;
  widest: number;
}

/**
 * Clears stock in thin strips, from where the tool is free towards the walls.
 * What has been cleared never has a corner sharper than the bend in use, and the step follows from that bend. So the
 * width of the cut has a limit everywhere, also where a strip meets a wall or a corner.
 */
export function peel({ room, free, radius, width, sharpest, widest }: Peeling): Peeled {
  const passes: Pass[] = [];
  const entries: Entry[] = [];
  let done: Shape = [];
  let level = 0;
  for (const region of piecesOf(rounded(room, sharpest))) {
    level++;
    const start = overlap(free, region);
    let bend = widest;
    let cleared = rounded(start, bend);
    while (!cleared.length && bend > sharpest) cleared = rounded(start, (bend = Math.max(sharpest, bend * TIGHTER)));
    if (areaOf(without(region, start)) < NO_PROGRESS) {
      done = union(done, start);
      continue;
    }
    if (!cleared.length) {
      const spot = roomiest(region, widest);
      if (!spot || spot.room < sharpest) continue;
      let r = Math.min(radius * ENTRY_SHARE, spot.room);
      entries.push({ centre: spot.centre, radius: r, level: level++ });
      cleared = disc(spot.centre, r);
      while (spot.room - r > CLOSE) {
        const step = Math.min(stepFor(r, radius, width), spot.room - r);
        const next = disc(spot.centre, r + step);
        const before = cleared;
        passes.push(...outlineOutside(next, []).map((track) => ({ ...track, level, step, before })));
        level++;
        r += step;
        cleared = next;
      }
      bend = r;
    }
    // wide bends allow wide steps, so go back to them as soon as there is room again
    let patience = 1;
    let since = 0;
    let base = cleared;
    for (let i = 0; i < MOST_PASSES; i++) {
      const step = stepFor(bend, radius, width);
      // a thin strip leaves less room for rounding, and a wide one is quicker with fewer corners
      const loose = Math.min(LOOSE, step * ROUNDING);
      const next = coarser(union(cleared, rounded(overlap(grow(base, step, loose), region), bend, loose)), loose);
      const found = areaOf(next) - areaOf(cleared) < NO_PROGRESS ? [] : outlineOutside(next, grow(cleared, TOLERANCE)).filter(({ points }) => lengthOf(points) > SHORTEST);
      if (found.length) {
        level++;
        const before = cleared;
        passes.push(...found.map((track) => ({ ...track, level, step, before })));
        base = cleared = next;
        if (bend < widest && ++since >= patience) {
          const wider = Math.min(widest, bend / TIGHTER);
          const roomy = rounded(cleared, wider);
          if (roomy.length) [bend, base] = [wider, roomy];
          since = 0;
        }
        continue;
      }
      // the wider bend was no use here, so wait longer before the next try
      patience *= 2;
      since = 0;
      if (bend <= sharpest) break;
      bend = Math.max(sharpest, bend * TIGHTER);
      base = cleared = union(cleared, rounded(start, bend));
    }
    done = union(done, cleared);
  }
  return { passes, entries, free: done };
}
