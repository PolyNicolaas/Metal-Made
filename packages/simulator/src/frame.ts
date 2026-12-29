import rules from './rules.json';

/**
 * How far a shape made of level pieces moves when it is pushed: a frame of short beams, each piece a joint. Pieces that are
 * joined above and below brace each other. Everything is for a stiffness (Young's modulus) of one.
 */
export type Spot3 = readonly [x: number, y: number, z: number];

/** What a frame has to know about one separate piece of a slice. */
export interface Joint {
  /** The middle of the piece. */
  at: Spot3;
  area: number;
  /** How the area is spread about its middle: along x, along y, and both, in mm to the fourth power. */
  spread: readonly [xx: number, yy: number, xy: number];
  /** The least resistance to bending, in mm to the fourth power. */
  inertia: number;
  below: Joint[];
  above: Joint[];
  /** How the piece moves and turns when it is pushed and twisted, 6 by 6. Null when it hangs on nothing. */
  give: Float64Array | null;
}

const SHEAR = 2.6; // giving way sideways, against stretching: 2 (1 + Poisson's ratio)
const SIDEWAYS = SHEAR * 1.2; // with the shape of a section
const TWIST = SHEAR * 40; // Saint-Venant's rule for how a solid section twists
const SPREAD = rules.frame.spread; // a push spreads out at 45 degrees in the slab that joins pillars
const SAME = rules.frame.same; // of the area of the next slice, from which a pillar goes on as it was
const STRAIGHT = rules.frame.straight; // sideways for each mm up. Less is only the roughness of the cells
const STEEPEST = rules.frame.steepest; // the share of its height that counts in a pillar that leans the most
const MOST = rules.frame.most; // pieces of one slice that brace each other. Any other only stands on what is under it

type Matrix = Float64Array;
/** What the slices themselves know. */
export interface Grid {
  /** Of a slice. */
  thick: number;
  /** How much of the way from the middle of a piece to a spot goes through what stands there, from just over 0 to 1. */
  solid(piece: Joint, spot: Spot3): number;
  /** Whether a piece stands right over or under a spot. */
  covers(piece: Joint, spot: Spot3): boolean;
}

/** The inverse of a positive definite matrix, n by n. */
function inverse(m: Matrix, n: number): Matrix {
  const a = m.slice();
  for (let p = 0; p < n; p++) {
    const d = 1 / a[p * n + p]!;
    a[p * n + p] = 1;
    for (let j = 0; j < n; j++) a[p * n + j]! *= d;
    for (let i = 0; i < n; i++) {
      if (i === p) continue;
      const f = a[i * n + p]!;
      if (!f) continue;
      a[i * n + p] = 0;
      for (let j = 0; j < n; j++) a[i * n + j]! -= f * a[p * n + j]!;
    }
  }
  return a;
}

/** a times b, for a of r by n and b of n by c. */
function times(a: Matrix, b: Matrix, r: number, n: number, c: number): Matrix {
  const out = new Float64Array(r * c);
  for (let i = 0; i < r; i++)
    for (let k = 0; k < n; k++) {
      const f = a[i * n + k]!;
      if (f) for (let j = 0; j < c; j++) out[i * c + j]! += f * b[k * c + j]!;
    }
  return out;
}
function flipped(a: Matrix, r: number, c: number): Matrix {
  const out = new Float64Array(r * c);
  for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) out[j * r + i] = a[i * c + j]!;
  return out;
}

/** What a push and a twist at one spot come down to at another, that lies `from` further back. */
function moved([x, y, z]: Spot3): Matrix {
  const m = new Float64Array(36);
  for (let i = 0; i < 6; i++) m[i * 7] = 1;
  [m[19], m[20], m[24], m[26], m[30], m[31]] = [-z, y, z, -x, -y, x];
  return m;
}
const between = (a: Spot3, b: Spot3): Spot3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Adds how a short beam gives way, as felt at a spot. It is given for the middle of the beam, where pushing and turning don't mix. */
function add(sum: Matrix, beam: Matrix, middle: Spot3, spot: Spot3): void {
  const m = moved(between(spot, middle));
  const out = times(flipped(m, 6, 6), times(beam, m, 6, 6, 6), 6, 6, 6);
  for (let i = 0; i < 36; i++) sum[i]! += out[i]!;
}

/** An upright beam with the section of this piece. */
function upright({ area, spread: [xx, yy, xy] }: Joint, long: number): Matrix {
  const m = new Float64Array(36);
  m[0] = m[7] = (long * SIDEWAYS) / area;
  m[14] = long / area;
  // turning about x bends the piece along y
  const d = xx * yy - xy * xy;
  m[21] = (long * xx) / d;
  m[28] = (long * yy) / d;
  m[22] = m[27] = (long * xy) / d;
  // as stiff against twisting as a round bar or a tube. A thin leg or wall by itself twists more easily than that
  m[35] = (long * SHEAR) / (xx + yy);
  return m;
}

/**
 * A pillar that leans is longer than it is high, and thinner than its level slices are. Only when it goes on as it was: where
 * the shape changes, its middle moves without any leaning.
 */
function leaning(p: Joint, q: Joint, thick: number): (j: Joint) => { section: Joint; longer: number } {
  const [x, y, z] = between(p.at, q.at);
  const far = Math.hypot(x, y);
  const same = p.below.length === 1 && q.above.length === 1 && Math.min(p.area, q.area) > SAME * Math.max(p.area, q.area);
  if (!same || far < STRAIGHT * thick) return (section) => ({ section, longer: 1 });
  const thin = Math.max(STEEPEST, z / Math.hypot(far, z));
  const [u, v] = [x / far, y / far];
  return (j) => {
    // the section shrinks the way it leans
    const [xx, yy, xy] = j.spread;
    const along = (xx * u * u + yy * v * v + 2 * xy * u * v) * thin ** 3;
    const across = (xx * v * v + yy * u * u - 2 * xy * u * v) * thin;
    const both = (xy * (u * u - v * v) - (xx - yy) * u * v) * thin ** 2;
    const spread = [along * u * u + across * v * v - 2 * both * u * v, along * v * v + across * u * u + 2 * both * u * v, (along - across) * u * v + both * (u * u - v * v)] as const;
    return { section: { ...j, area: j.area * thin, spread }, longer: 1 / thin };
  };
}

/** A level beam that points this way. */
function level([u, v]: readonly [number, number], long: number, wide: number, high: number): Matrix {
  const area = wide * high;
  const [up, side] = [(wide * high ** 3) / 12, (high * wide ** 3) / 12];
  const across = (long * SIDEWAYS) / area;
  const m = new Float64Array(36);
  const put = (at: number, along: number, over: number) => {
    m[at * 7] = along * u * u + over * v * v;
    m[at * 7 + 7] = along * v * v + over * u * u;
    m[at * 7 + 1] = m[at * 7 + 6] = (along - over) * u * v;
  };
  put(0, long / area, across + long ** 3 / 12 / side);
  m[14] = across + long ** 3 / 12 / up;
  put(3, (long * TWIST * (up + side)) / area ** 4, long / up);
  m[35] = long / side;
  return m;
}

/** How thick the slab is that joins a pillar to others, up or down from the piece where they meet. It ends where nothing big goes on over the pillar. */
function depth(slab: Joint, way: 'above' | 'below', pillar: Spot3, { thick, covers }: Grid, enough: number): number {
  let deep = thick;
  for (let p = slab; deep < enough; deep += thick) {
    const next = p[way].find((q) => q.area >= slab.area / 2 && covers(q, pillar));
    if (!next) break;
    p = next;
  }
  return deep;
}

/** How a piece gives way against the one it stands on, as felt at its middle. */
function link(p: Joint, q: Joint, grid: Grid): Matrix {
  const { thick, solid } = grid;
  const sum = new Float64Array(36);
  const joint = (p.at[2] + q.at[2]) / 2;
  const lean = leaning(p, q, thick);
  const half = (j: Joint) => {
    const { section, longer } = lean(j);
    add(sum, upright(section, (thick / 2) * longer), [j.at[0], j.at[1], (j.at[2] + joint) / 2], p.at);
  };
  half(p);
  half(q);
  // from the edge of a pillar to the middle of the slab is a beam that can bend, too
  const bridge = (pillar: Joint, slab: Joint, way: 'above' | 'below') => {
    const [x, y] = between(slab.at, pillar.at);
    const far = Math.hypot(x, y);
    const [u, v] = [x / far, y / far];
    const [xx, yy, xy] = pillar.spread;
    const size = (a: number, b: number) => Math.sqrt((12 * (xx * a * a + yy * b * b + 2 * xy * a * b)) / pillar.area);
    const edge = size(u, v) / 2;
    if (!(far > edge)) return;
    const high = depth(slab, way, pillar.at, grid, 2 * far);
    // a push spreads out sideways as it goes into the slab. Over a hole nothing carries, so what is hollow counts for less
    const wide = (size(-v, u) + SPREAD * high) * solid(slab, pillar.at);
    const middle = (far + edge) / 2;
    add(sum, level([u, v], far - edge, wide, high), [pillar.at[0] + u * middle, pillar.at[1] + v * middle, joint], p.at);
  };
  if (p.below.length > 1) bridge(q, p, 'above');
  if (q.above.length > 1) bridge(p, q, 'below');
  return sum;
}

/** Puts a 6 by 6 block into a matrix that is `wide` across, on top of what is there. */
function place(into: Matrix, wide: number, row: number, column: number, block: Matrix): void {
  for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) into[(row * 6 + i) * wide + column * 6 + j]! += block[i * 6 + j]!;
}
const less = (a: Matrix, b: Matrix) => a.map((x, i) => x - b[i]!);

/** Works out how every piece gives way, with the lowest slice held. */
export function brace(slices: Joint[][], grid: Grid): void {
  const { thick } = grid;
  const known = new Map<Joint, number>(); // the pieces that brace each other, and their places in their slice
  const used = slices.map((s) => (s.length > MOST ? [...s].sort((a, b) => b.inertia - a.inertia).slice(0, MOST) : s));
  const can = new Set(used.flat());
  const queue = [...(used[0] ?? [])];
  const held = new Set(queue);
  for (let p = queue.pop(); p; p = queue.pop())
    for (const q of [...p.below, ...p.above])
      if (can.has(q) && !held.has(q)) {
        held.add(q);
        queue.push(q);
      }
  const rows = used.map((s) => s.filter((p) => held.has(p)));
  for (const row of rows) row.forEach((p, i) => known.set(p, i));
  for (const p of slices.flat()) p.give = null;

  const wide = rows.map((r) => r.length * 6);
  const square = (n: number) => new Float64Array(n * n);
  // what each slice feels of all that is under it
  const under: Matrix[] = [square(wide[0] ?? 0)];
  const joins: { up: Matrix; down: Matrix; both: Matrix }[] = [];
  (rows[0] ?? []).forEach((p, i) => {
    const sum = new Float64Array(36);
    add(sum, upright(p, thick / 2), [p.at[0], p.at[1], p.at[2] - thick / 4], p.at);
    place(under[0]!, wide[0]!, i, i, inverse(sum, 6));
  });
  for (let s = 1; s < rows.length && wide[s]; s++) {
    const [n, m] = [wide[s]!, wide[s - 1]!];
    const join = { up: square(n), down: square(m), both: new Float64Array(n * m) };
    rows[s]!.forEach((p, i) => {
      for (const q of p.below) {
        const j = known.get(q);
        if (j === undefined) continue;
        const stiff = inverse(link(p, q, grid), 6);
        // the upper piece goes along with the lower one, as if on an arm
        const arm = flipped(moved(between(p.at, q.at)), 6, 6);
        const pull = times(stiff, arm, 6, 6, 6);
        place(join.up, n, i, i, stiff);
        place(join.down, m, j, j, times(flipped(arm, 6, 6), pull, 6, 6, 6));
        place(join.both, m, i, j, pull.map((x) => -x));
      }
    });
    joins[s] = join;
    const lower = inverse(under[s - 1]!.map((x, i) => x + join.down[i]!), m);
    under[s] = less(join.up, times(times(join.both, lower, n, m, m), flipped(join.both, n, m), n, m, n));
  }
  // and then, from the top down, of all that is over it
  let over = square(wide[under.length - 1]!);
  for (let s = under.length - 1; s >= 0; s--) {
    const n = wide[s]!;
    const all = inverse(under[s]!.map((x, i) => x + over[i]!), n);
    rows[s]!.forEach((p, i) => {
      p.give = new Float64Array(36).map((_, k) => all[(i * 6 + Math.floor(k / 6)) * n + i * 6 + (k % 6)]!);
    });
    if (!s) break;
    const { up, down, both } = joins[s]!;
    const m = wide[s - 1]!;
    const upper = inverse(up.map((x, i) => x + over[i]!), n);
    over = less(down, times(times(flipped(both, n, m), upper, m, n, n), both, m, n, m));
  }

  // the others stand on what is under them, or hang from what is above
  const lean = (p: Joint, on: Joint | undefined, upper: Joint) => {
    if (p.give || !on?.give) return;
    const sum = link(upper, upper === p ? on : p, grid);
    const own = upper === p ? sum : new Float64Array(36);
    // a link is as felt at its upper piece. For what hangs, take it to the lower one
    if (upper !== p) add(own, sum, upper.at, p.at);
    add(own, on.give, on.at, p.at);
    p.give = own;
  };
  const stiffest = (all: Joint[]) => all.filter((q) => q.give).sort((a, b) => b.inertia - a.inertia)[0];
  for (const slice of slices) for (const p of slice) lean(p, stiffest(p.below), p);
  for (let s = slices.length - 1; s >= 0; s--)
    for (const p of slices[s]!) {
      const on = stiffest(p.above);
      if (on) lean(p, on, on);
    }
}

/** How far a piece moves sideways at a spot when it is pushed there with one newton, the way that it gives most easily. */
export function giveAt({ give, at }: Pick<Joint, 'give' | 'at'>, spot: Spot3): number {
  if (!give) return Infinity;
  const felt = new Float64Array(36);
  add(felt, give, at, spot);
  const [a, b, c] = [felt[0]!, felt[7]!, felt[1]!];
  return (a + b) / 2 + Math.hypot((a - b) / 2, c);
}
