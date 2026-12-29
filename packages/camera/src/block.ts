import type { Matrix, Point } from '@metal-made/toolpath';
import { eyeOf, project } from './lens';
import { between, dot, fit, middle, squares, subtract, uncertainty } from './linear';
import { brightness } from './markers';
import { cardMisses, findCamera, nudgeStanding, tableSeen, type Sighting, type Standing } from './place';
import rules from './rules.json';
import { blockValues, CameraProblem, type Block, type BlockValue, type Gray, type Lens, type Pixel, type Pose } from './types';

export interface BlankPicture extends Sighting {
  gray: Gray;
  /** Top corners the person put in place by hand, by number. */
  placed?: Partial<Record<number, Pixel>>;
}
export interface MeasuredBlock {
  block: Block;
  /** How far off each value may be. */
  error: Record<BlockValue, number>;
  camera: Pose;
}

const FULL_HD = rules.block.atWidth;
const MARKER_NOISE = rules.block.markerNoise; // expected miss of a marker corner, in pixels
const EDGE_NOISE = rules.block.edgeNoise; // and of a point on an edge
const AROUND = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

/** The four top corners from the front left, going around, then the four at height `low`. */
export function cornersOfBlock(b: Block, low: number): Point[] {
  const angle = (b.twist * Math.PI) / 180;
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return [b.top, low].flatMap((z) =>
    AROUND.map(([i, j]): Point => {
      const x = (i * b.sizeX) / 2;
      const y = (j * b.sizeY) / 2;
      return [b.centreX + x * c - y * s, b.centreY + x * s + y * c, z];
    }),
  );
}

interface Edge {
  from: number;
  to: number;
  upright: boolean;
}
/** The edges that can be seen from a place. */
export function edgesSeen(b: Block, low: number, eye: Point): { corners: Point[]; edges: Edge[] } {
  const corners = cornersOfBlock(b, low);
  const faces = AROUND.map((_, i) => {
    const p = corners[i]!;
    const q = corners[(i + 1) % 4]!;
    return dot(subtract(eye, p), [q[1] - p[1], p[0] - q[0], 0]) > 0;
  });
  const edges: Edge[] = [];
  for (let i = 0; i < 4; i++) {
    if (eye[2] > b.top || faces[i]) edges.push({ from: i, to: (i + 1) % 4, upright: false });
    if (faces[i] || faces[(i + 3) % 4]) edges.push({ from: i, to: i + 4, upright: true });
  }
  return { corners, edges };
}

/** Places along a line across an edge where the brightness jumps, with how strongly. */
export function jumps(g: Gray, x: number, y: number, nx: number, ny: number, reach: number, least: number): [offset: number, strength: number][] {
  const v: number[] = [];
  for (let s = -reach - 1; s <= reach + 1; s += 0.5)
    v.push(Math.abs(brightness(g, x + nx * (s + 0.7), y + ny * (s + 0.7)) - brightness(g, x + nx * (s - 0.7), y + ny * (s - 0.7))));
  const out: [number, number][] = [];
  for (let i = 1; i < v.length - 1; i++) {
    const [a, b, c] = [v[i - 1]!, v[i]!, v[i + 1]!];
    if (!(b >= least && b >= a && b > c)) continue;
    const curve = a - 2 * b + c;
    out.push([-reach - 1 + 0.5 * (i + (curve ? (0.5 * (a - c)) / curve : 0)), b]);
  }
  return out;
}

interface EdgePoint {
  /** How far along the edge, from 0 to 1. */
  along: number;
  at: Pixel;
  across: Pixel;
}
const STEPS = rules.block.steps;

/** Looks for a straight edge in the picture near where the block should have one. */
function findEdge(g: Gray, l: Lens, seen: Pose, from: Point, to: Point, reach: number): EdgePoint[] | null {
  const e = rules.block.edge;
  const expected: { x: number; y: number; along: number }[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const along = e.skipEnds + ((1 - 2 * e.skipEnds) * i) / STEPS;
    const p = project(l, seen, between(from, to, along));
    if (p) expected.push({ x: p[0], y: p[1], along });
  }
  if (expected.length < STEPS / 2) return null;
  const first = expected[0]!;
  const last = expected.at(-1)!;
  const n = Math.hypot(last.x - first.x, last.y - first.y);
  if (n < e.shortest) return null;
  const nx = -(last.y - first.y) / n;
  const ny = (last.x - first.x) / n;
  const found = expected.map((p) => jumps(g, p.x, p.y, nx, ny, reach, e.leastJump));

  // try straight lines at every offset and slant, and keep the one with the most jumps on it
  let best = { score: -1, start: 0, end: 0 };
  for (let start = -reach; start <= reach; start += 0.5)
    for (let end = Math.max(-reach, start - reach * e.slant); end <= Math.min(reach, start + reach * e.slant); end += 0.5) {
      let score = 0;
      expected.forEach((p, k) => {
        const offset = start + (end - start) * p.along;
        let most = 0;
        for (const [o, strength] of found[k]!) {
          const d = Math.abs(o - offset);
          if (d < 1) most = Math.max(most, (1 - d) * Math.min(strength, e.mostStrength));
        }
        score += most;
      });
      score *= 1 - (e.preferNear * Math.abs(start + end)) / (2 * reach); // prefer an edge near the expected place
      if (score > best.score) best = { score, start, end };
    }
  const points = expected.flatMap((p, k): EdgePoint[] => {
    const offset = best.start + (best.end - best.start) * p.along;
    const near = found[k]!.map(([o]) => o).filter((o) => Math.abs(o - offset) < e.onLine).sort((a, b) => Math.abs(a - offset) - Math.abs(b - offset))[0];
    return near === undefined ? [] : [{ along: p.along, at: [p.x + nx * near, p.y + ny * near], across: [nx, ny] }];
  });
  return points.length >= e.leastFound * expected.length ? points : null;
}

const stepOf = (k: BlockValue) => (k === 'twist' ? 100 : 10);
const nudgeBlock = (b: Block, by: number[], from = 0): Block => {
  const out = { ...b };
  blockValues.forEach((k, i) => (out[k] += stepOf(k) * by[from + i]!));
  return out;
};

type Hit = { picture: number; edge: Edge; points: EdgePoint[] };

/**
 * Measures the block in all pictures together. `hand` only says where to start looking.
 * `low` is the lowest height at which the block still shows, just above the jaws.
 */
export function measureBlock(l: Lens, standing: Standing, pictures: BlankPicture[], hand: Block, low: number): MeasuredBlock | null {
  const r = rules.blank;
  const views = (camera: Pose) => pictures.map((p) => tableSeen(camera, p.table));
  const seen = views(standing.camera);
  const isPlaced = pictures.some((p) => Object.keys(p.placed ?? {}).length);
  let block = hand;
  if (isPlaced)
    block = fit(block, blockValues.length, nudgeBlock, (b) => {
      const corners = cornersOfBlock(b, low);
      const out = pictures.flatMap(({ placed = {} }, i) =>
        Object.entries(placed).flatMap(([k, pixel]) => {
          const at = project(l, seen[i]!, corners[Number(k)]!);
          return at && pixel ? [at[0] - pixel[0], at[1] - pixel[1]] : [];
        }),
      );
      return [...out, ...blockValues.map((k) => (b[k] - hand[k]) * rules.block.pull)]; // a light pull towards the hand measurements
    }).value;

  const edgeMisses = (b: Block, poses: Pose[], hits: Hit[], out: number[] = [], weight: (h: Hit) => number = () => 1) => {
    const corners = cornersOfBlock(b, low);
    for (const h of hits) {
      const w = weight(h);
      for (const { along, at, across } of h.points) {
        const p = project(l, poses[h.picture]!, between(corners[h.edge.from]!, corners[h.edge.to]!, along));
        out.push(p ? ((p[0] - at[0]) * across[0] + (p[1] - at[1]) * across[1]) * w : 1e3);
      }
    }
    return out;
  };

  let hits: Hit[] = [];
  const perPixel = l.width / FULL_HD;
  for (const reach of isPlaced ? rules.block.reachPlaced : rules.block.reach) {
    hits = pictures.flatMap((p, picture) => {
      const { corners, edges } = edgesSeen(block, low, eyeOf(seen[picture]!));
      return edges.flatMap((edge) => {
        const points = findEdge(p.gray, l, seen[picture]!, corners[edge.from]!, corners[edge.to]!, reach * perPixel + 1);
        return points ? [{ picture, edge, points }] : [];
      });
    });
    const kinds = (upright: boolean) => new Set(hits.filter((h) => h.edge.upright === upright).map((h) => h.edge.from)).size;
    if (kinds(false) < 3 || kinds(true) < 2) return null;
    for (let round = 0; round < 3; round++) {
      // large misses count less, so one wrong edge can't pull the block along
      const soften = (v: number) => Math.sign(v) * Math.sqrt(2 * (Math.sqrt(1 + v * v) - 1));
      block = fit(block, blockValues.length, nudgeBlock, (b) => edgeMisses(b, seen, hits).map(soften), 20).value;
      const off = hits.map((h) => middle(edgeMisses(block, seen, [h]).map(Math.abs)));
      const limit = Math.max(1.5, 3 * middle(off));
      const kept = hits.filter((_, i) => off[i]! <= limit);
      if (kept.length === hits.length) break;
      hits = kept;
    }
  }

  // Last, the camera, card and block together, which also says how uncertain the block is. Points along one
  // edge share the same errors, such as a rounded corner, so a whole edge counts as two measurements.
  const weight = (h: Hit) => 1 / (Math.hypot(EDGE_NOISE, (r.roundedEdge * l.focusX) / seen[h.picture]!.shift[2]) * Math.sqrt(h.points.length / 2));
  const all = fit(
    { standing, block },
    12 + blockValues.length,
    (v, by) => ({ standing: nudgeStanding(v.standing, by), block: nudgeBlock(v.block, by, 12) }),
    (v) => edgeMisses(v.block, views(v.standing.camera), hits, cardMisses(l, v.standing, pictures, [], 1 / MARKER_NOISE), weight),
    25,
  );
  const spread = uncertainty(all.normal);
  const corners = pictures.reduce((n, p) => n + p.card.points.length, 0);
  const worse = Math.max(1, Math.sqrt(squares(all.misses) / Math.max(1, hits.length * 2 + corners * 2 - 12 - blockValues.length)));
  const error = Object.fromEntries(
    blockValues.map((k, i) => {
      const fitted = spread ? 2 * Math.sqrt(Math.max(0, spread[12 + i]!)) * stepOf(k) * worse : Infinity;
      return [k, Math.hypot(fitted, r.realWorld)]; // rounded edges and real light add what the fit can't know
    }),
  ) as Record<BlockValue, number>;
  return { block: all.value.block, error, camera: all.value.standing.camera };
}

/** The blank as measured by hand. Heights count from the table. */
export interface HandMeasured {
  stockX: number;
  stockY: number;
  stockTop: number;
  jawTop: number;
  centreX: number;
  centreY: number;
  tableOffset: number;
}
export const blockByHand = (m: HandMeasured): Block => ({
  centreX: m.centreX,
  centreY: m.centreY,
  sizeX: m.stockX,
  sizeY: m.stockY,
  top: m.stockTop - m.tableOffset,
  twist: 0,
});
export const lowestSeen = (m: HandMeasured) => m.jawTop - m.tableOffset + rules.blank.aboveJaws;

export interface MeasuredBlank {
  camera: Pose;
  /** Null when the blank's edges were not clear enough. The person can then put its corners in place. */
  measured: MeasuredBlock | null;
}
/** Finds the camera from the card, then measures the blank. */
export function measureBlank(l: Lens, pictures: BlankPicture[], hand: HandMeasured): MeasuredBlank {
  const standing = findCamera(l, pictures);
  if (standing.card.shift[2] < -hand.tableOffset - rules.blank.belowTable) throw new CameraProblem('turns-other-way');
  const measured = measureBlock(l, standing, pictures, blockByHand(hand), lowestSeen(hand));
  return { camera: measured?.camera ?? standing.camera, measured };
}

export interface Comparison {
  value: BlockValue;
  hand: number;
  camera: number;
  error: number;
  difference: number;
  /** `unsure` when the camera sees this too vaguely to say. */
  verdict: 'agrees' | 'differs' | 'unsure';
}
/** Where the block's top corners should be in a picture. */
export function topCornersSeen(l: Lens, camera: Pose, table: Matrix, b: Block): (Pixel | null)[] {
  const seen = tableSeen(camera, table);
  return cornersOfBlock(b, 0).slice(0, 4).map((p) => {
    const at = project(l, seen, p);
    return at && [at[0], at[1]];
  });
}
const OUTLINE_STEPS = rules.block.outlineSteps; // the lens bends straight edges
/** The block's visible edges as lines over a picture. */
export function outlineSeen(l: Lens, camera: Pose, table: Matrix, b: Block, low: number): Pixel[][] {
  const seen = tableSeen(camera, table);
  const { corners, edges } = edgesSeen(b, low, eyeOf(seen));
  return edges.map(({ from, to }) =>
    Array.from({ length: OUTLINE_STEPS + 1 }, (_, i) => project(l, seen, between(corners[from]!, corners[to]!, i / OUTLINE_STEPS))).flatMap((p): Pixel[] => (p ? [[p[0], p[1]]] : [])),
  );
}
/** Lines from the middle of the block's top towards X+ and Y+, to check the directions by eye. */
export function directionsSeen(l: Lens, camera: Pose, table: Matrix, b: Block, beyond: number): Record<'x' | 'y', Pixel[]> {
  const seen = tableSeen(camera, table);
  const line = (x: number, y: number) =>
    [0, 1].flatMap((t): Pixel[] => {
      const p = project(l, seen, [b.centreX + x * t, b.centreY + y * t, b.top]);
      return p ? [[p[0], p[1]]] : [];
    });
  return { x: line(b.sizeX / 2 + beyond, 0), y: line(0, b.sizeY / 2 + beyond) };
}

/** The camera against the calipers. The camera only ever says whether to measure again. */
export function compareWithHand({ block, error }: Pick<MeasuredBlock, 'block' | 'error'>, m: HandMeasured): Comparison[] {
  const hand = blockByHand(m);
  return blockValues.map((value) => {
    const difference = block[value] - hand[value];
    const tolerance = value === 'twist' ? rules.blank.twistTolerance : rules.blank.tolerance;
    const differs = Math.abs(difference) > Math.max(tolerance, error[value]);
    const verdict = differs ? 'differs' : error[value] > tolerance * rules.blank.vague ? 'unsure' : 'agrees';
    return { value, hand: hand[value], camera: block[value], error: error[value], difference, verdict };
  });
}
