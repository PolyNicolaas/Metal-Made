import { covers, grow, overlap, rectangle, simplify, without, type Shape, type XY } from './flat';
import type { Box } from './geometry';
import { closeTo, distance, lengthOf, nearest, trim, type Probe } from './path';
import { peel, type Entry, type Pass, type Peeled } from './peel';
import rules from './rules.json';
import type { Move, PathItem, Stage } from './types';

const SKIN = rules.narrow.skin; // rounding may leave this much of the layer above
const SAME_SPOT = 1e-4;
const LOOK_ALONG = rules.narrow.lookAlong;
const TURNS_EVERY = rules.narrow.turnsEvery; // degrees
const ROUNDING = rules.narrow.rounding; // share of a strip's width
const SLIDE_IN = rules.narrow.slideIn; // shares of the radius
const JOG = rules.narrow.jog;
const SIDEWAYS = rules.narrow.sideways; // about 45 degrees
const RUN_IN = rules.narrow.runIn; // share of the radius over which a closed pass moves into the stock

export interface Layer {
  z: number;
  /** Height of the layer above, or of the blank. */
  from: number;
  /** What the part covers here, seen from the tool. */
  shadow: Shape;
  /** Stock that still stands in this layer, rounded up. */
  stock: Shape;
}
interface FineLayer extends Omit<Layer, 'stock'> {
  /** Which rough layer it lies in. */
  rough: number;
}

export interface NarrowInput {
  rough: Layer[];
  fine: FineLayer[];
  /** What the rough layers leave on the walls. */
  leave: number;
  stock: Box;
  radius: number;
  /** The widest cut, in mm. */
  width: number;
  /** The deepest cut that may be as wide as the tool, in mm. */
  shallow: number;
  rampAngle: number;
  /** The lowest Y where the tool stays clear of what is below. */
  minY: (z: number) => number;
  /** For a shank that needs more room than the cutter: how much, and how far up it starts. */
  shank: { extra: number; above: number } | null;
  /** Tells whether the tool really meets stock between two heights. For a finishing pass, touching the wall doesn't count. */
  meets: (z: number, from: number, finishing: boolean) => Probe;
  onMove: (from: Move, to: Move) => void;
}

/** Where the middle of the tool can be, down to a height. */
interface Cleared {
  z: number;
  free: Shape;
}

/** A pass, or the spiral that opens closed stock. */
type Item = (Pass & { entry?: undefined }) | { entry: Entry; points: XY[]; closed: true; level: number; before?: undefined };

const ring = ([x, y]: XY, r: number, from = 0, turns = 1): XY[] => {
  const n = Math.ceil((turns * 360) / TURNS_EVERY);
  return Array.from({ length: n + 1 }, (_, i): XY => [x + r * Math.cos(from + (i * turns * 2 * Math.PI) / n), y + r * Math.sin(from + (i * turns * 2 * Math.PI) / n)]);
};

const boxAround = (points: XY[]) => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
};

/** Passes, each with the ones that must come first: those that clear stock which this one would also touch. */
function inOrder({ passes, entries }: Peeled, reach: number) {
  const items: Item[] = [...entries.map((entry): Item => ({ entry, points: ring(entry.centre, entry.radius), closed: true, level: entry.level })), ...passes];
  const boxes = items.map((i) => boxAround(i.points));
  const waits = items.map(() => 0);
  const next: number[][] = items.map(() => []);
  items.forEach((a, i) => {
    items.forEach((b, j) => {
      if (b.level >= a.level) return;
      const [p, q] = [boxes[i]!, boxes[j]!];
      if (p[0] > q[2] + reach || q[0] > p[2] + reach || p[1] > q[3] + reach || q[1] > p[3] + reach) return;
      if (!closeTo(a, b, reach) && !closeTo(b, a, reach)) return;
      waits[i]!++;
      next[j]!.push(i);
    });
  });
  return { items, waits, next };
}

/** Moves from pass to pass, and remembers where the tool is. */
class NarrowWriter {
  readonly path: PathItem[] = [];
  private at: Move | null = null;
  private readonly clear: number;

  constructor(private readonly set: NarrowInput) {
    this.clear = set.stock[5] + rules.clearance;
  }

  get spot(): XY | null {
    return this.at && [this.at.x, this.at.y];
  }

  stage(stage: Stage): void {
    this.path.push({ kind: 'stage', stage });
  }

  lift(): void {
    if (this.at && this.at.z < this.clear) this.go('rapid', [this.at.x, this.at.y], this.clear);
  }

  private go(kind: Move['kind'], [x, y]: XY, z: number): void {
    const to: Move = { kind, x, y, z };
    if (this.at && Math.abs(this.at.x - x) < SAME_SPOT && Math.abs(this.at.y - y) < SAME_SPOT && Math.abs(this.at.z - z) < SAME_SPOT) return;
    if (this.at) this.set.onMove(this.at, to);
    this.at = to;
    this.path.push(to);
  }

  private comeDown(to: XY, z: number, from: number): void {
    this.lift();
    this.go('rapid', to, this.clear);
    const low = from + rules.approach;
    if (low < this.clear) this.go('rapid', to, low);
    this.go('plunge', to, z);
  }

  /** Goes to where a pass starts: over ground that is already cleared when `free` says so, or else from above. */
  private reach(to: XY, z: number, from: number, free: (a: XY, b: XY) => boolean): void {
    const here = this.spot;
    if (!here || Math.abs(this.at!.z - z) > SAME_SPOT || !free(here, to)) return this.comeDown(to, z, from);
    if (distance(here, to) > this.set.radius) {
      // off the floor, so it doesn't rub all the way back
      this.go('plunge', here, z + rules.narrow.lift);
      this.go('link', to, z + rules.narrow.lift);
      this.go('plunge', to, z);
    } else this.go('link', to, z);
  }

  spiral({ centre, radius }: Entry, z: number, from: number): void {
    const { shallow, rampAngle } = this.set;
    const fall = Math.min(shallow, 2 * Math.PI * radius * Math.tan((rampAngle * Math.PI) / 180));
    const top = from + rules.rampStart;
    const turns = Math.ceil((top - z) / fall);
    const points = ring(centre, radius, 0, turns);
    this.comeDown(points[0]!, top, from);
    points.forEach((p, i) => this.go('plunge', p, top + ((z - top) * i) / (points.length - 1)));
    for (const p of ring(centre, radius)) this.go('plunge', p, z);
    this.go('feed', centre, z);
  }

  pass(pass: Pass, z: number, from: number, free: (a: XY, b: XY) => boolean): void {
    const points = pass.closed ? this.runIn(pass) : pass.points;
    // a thin strip leaves less room for rounding
    const line = withoutJogs(simplify(points, Math.min(rules.narrow.tolerance, pass.step * ROUNDING)));
    // from behind and beside, so it slides into the stock instead of pushing in sideways
    const [a, b] = [line[0]!, line[1]!];
    const back = (by: number): XY => aside(a, b, [a[0] - ((b[0] - a[0]) / distance(a, b)) * by, a[1] - ((b[1] - a[1]) / distance(a, b)) * by]);
    const first = SLIDE_IN.map((share) => back(share * this.set.radius)).find((p) => covers(pass.before, ...p));
    const last = aside(line.at(-2)!, line.at(-1)!, line.at(-1)!);
    this.reach(first ?? a, z, from, free);
    for (const p of line) this.go('feed', p, z);
    // away from the wall, so the tool doesn't mark it on its way
    if (covers(pass.before, ...last)) this.go('feed', last, z);
  }

  /** A closed pass starts beside its line and joins it little by little, and ends where it has cut all of it. */
  private runIn({ points, step }: Pass): XY[] {
    const i = nearest(points, this.spot, (p) => [p]);
    const loop = [...points.slice(i), ...points.slice(0, i), points[i]!];
    const over = Math.min(RUN_IN * this.set.radius, lengthOf(loop) / 3);
    const start: XY[] = [];
    let gone = 0;
    let k = 0;
    for (; k + 1 < loop.length; k++) {
      const [a, b] = [loop[k]!, loop[k + 1]!];
      const d = distance(a, b);
      const parts = Math.max(1, Math.ceil(d / LOOK_ALONG));
      for (let j = 0; j < parts && gone < over; j++) {
        const f = j / parts;
        start.push(aside(a, b, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], step * (1 - gone / over)));
        gone += d / parts;
      }
      if (gone >= over) break;
    }
    return [...start, ...loop.slice(k + 1), ...loop.slice(1, k + 2)];
  }
}

/** Leaves out tiny steps sideways to the right, where the stock is. The line then gets there little by little. */
function withoutJogs(line: XY[]): XY[] {
  const out = line.slice(0, 1);
  line.forEach((p, i) => {
    if (!i) return;
    const [a, b] = [out.at(-2), out.at(-1)!];
    const right = a ? ((b[1] - a[1]) * (p[0] - b[0]) - (b[0] - a[0]) * (p[1] - b[1])) / distance(a, b) : 0;
    if (i === line.length - 1 || distance(b, p) > JOG || right < distance(b, p) * SIDEWAYS) out.push(p);
  });
  return out;
}

/** A spot beside a line from a to b, on its left, where the stock is already gone. */
function aside(a: XY, b: XY, p: XY, by: number = rules.narrow.aside): XY {
  const d = distance(a, b) || 1;
  return [p[0] - ((b[1] - a[1]) / d) * by, p[1] + ((b[0] - a[0]) / d) * by];
}

/** Plans a side with cuts that are never wider than asked, whatever the shape. What can't be reached that way stays. */
export function narrowPath(input: NarrowInput): PathItem[] {
  const { rough, fine, leave, stock, radius, width, minY, shank } = input;
  const writer = new NarrowWriter(input);
  const widest = rules.narrow.widestBend * radius;
  const sharpest = rules.narrow.sharpestBend * radius;
  const edge = radius + 2 * widest + 1;
  const frame = (z: number): Shape => {
    const low = Math.max(stock[1] - edge, minY(z));
    return low < stock[4] + edge ? [rectangle(stock[0] - edge, low, stock[3] + edge, stock[4] + edge)] : [];
  };
  const roomFor = (z: number, shadow: Shape, gap: number, done: Cleared[]): Shape => {
    let room = without(frame(z), grow(shadow, radius + gap));
    const above = done.at(-1);
    if (above) room = overlap(room, grow(above.free, SKIN));
    if (shank) {
      const beside = done.find((l) => l.z <= z + shank.above);
      if (beside && beside.z > z) room = overlap(room, grow(beside.free, -shank.extra));
    }
    return room;
  };
  const cut = (peeled: Peeled, z: number, from: number, finishing = false) => {
    const probe = input.meets(z, from, finishing);
    const passes = peeled.passes.flatMap((pass) => trim(pass.points, probe, radius, { closed: pass.closed, full: true }).map((track) => ({ ...pass, ...track })));
    const { items, waits, next } = inOrder({ ...peeled, passes }, 2 * radius);
    const open = items.flatMap((_, i) => (waits[i] ? [] : [i]));
    const left = new Set(items.keys());
    while (open.length) {
      const [i] = open.splice(nearest(open, writer.spot, (k) => (items[k]!.closed && !items[k]!.entry ? items[k]!.points : [items[k]!.points[0]!])), 1) as [number];
      const item = items[i]!;
      if (item.entry) writer.spiral(item.entry, z, from);
      else {
        const { before, level } = item;
        // on ground that this pass counts as cleared, and not beside a pass that should have done that and hasn't yet
        const free = (a: XY, b: XY) => {
          const parts = Math.max(1, Math.ceil(distance(a, b) / LOOK_ALONG));
          for (let k = 0; k <= parts; k++) if (!covers(before, a[0] + ((b[0] - a[0]) * k) / parts, a[1] + ((b[1] - a[1]) * k) / parts)) return false;
          const line = { points: [a, b], closed: false };
          return ![...left].some((k) => k !== i && items[k]!.level < level && (closeTo(line, items[k]!, 2 * radius) || closeTo(items[k]!, line, 2 * radius)));
        };
        writer.pass(item, z, from, free);
      }
      left.delete(i);
      for (const n of next[i]!) if (!--waits[n]!) open.push(n);
    }
  };
  const peelIn = (room: Shape, free: Shape) => peel({ room, free: overlap(free, room), radius, width, sharpest, widest });

  const cleared: Cleared[] = [];
  writer.stage('rough');
  let last: { layer: Layer; peeled: Peeled } | null = null;
  for (const layer of rough) {
    // upright walls give the same passes at every depth
    const same = last && !shank && last.layer.shadow === layer.shadow && last.layer.stock === layer.stock && minY(layer.z) === minY(last.layer.z);
    const peeled: Peeled = same ? last!.peeled : peelIn(roomFor(layer.z, layer.shadow, leave, cleared), without(frame(layer.z), grow(layer.stock, radius)));
    cut(peeled, layer.z, layer.from);
    cleared.push({ z: layer.z, free: peeled.free });
    last = { layer, peeled };
  }
  writer.lift();

  writer.stage('walls');
  const finished: Cleared[] = [];
  let before: { layer: FineLayer; free: Shape; peeled: Peeled } | null = null;
  for (const layer of fine) {
    const { free } = cleared[layer.rough]!;
    const same = before && !shank && before.layer.shadow === layer.shadow && before.free === free && minY(layer.z) === minY(before.layer.z);
    const peeled: Peeled = same ? before!.peeled : peelIn(roomFor(layer.z, layer.shadow, 0, finished), free);
    cut(peeled, layer.z, layer.from, true);
    finished.push({ z: layer.z, free: peeled.free });
    before = { layer, free, peeled };
  }
  writer.lift();
  return writer.path;
}
