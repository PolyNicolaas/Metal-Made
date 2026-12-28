import { apply, boxOf, HeightMap, move, partTops, turnBox, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import rules from './rules.json';

const r = rules.angles;
const CORNER = 1e4; // corners closer than this part of a millimetre are the same one
const SAME_WAY = Math.cos((r.sameWay * Math.PI) / 180);
const SMOOTH = Math.cos((r.smooth * Math.PI) / 180);
const LEVEL = 1e-3;
const UP = 0.9999;

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const flip = (p: Point): Point => [-p[0], -p[1], -p[2]];
function unit(p: Point): Point {
  const size = Math.hypot(...p);
  return [p[0] / size, p[1] / size, p[2] / size];
}
const isAlong = (a: Point, all: Point[]) => all.some((b) => dot(a, b) > SAME_WAY);

/** What asks for a cut at an angle. */
export type Slanted = { kind: 'face'; area: number } | { kind: 'hole'; diameter: number };
export interface Angled {
  /** From the part to the tool. */
  look: Point;
  for: Slanted[];
}
export interface AngledLooks {
  looks: Angled[];
  /** How many slanted faces and holes can't be cut this way, because they look down. */
  down: number;
}

interface Patch {
  triangles: number[];
  normal: Point;
  area: number;
}
interface Edges {
  /** For each triangle, those that share an edge with it. */
  beside: number[][];
  normals: Point[];
  areas: number[];
}

function edgesOf(t: Triangles): Edges {
  const normals: Point[] = [];
  const areas: number[] = [];
  const byEdge = new Map<string, number>();
  const beside: number[][] = [];
  const corner = (i: number) => [0, 1, 2].map((k) => Math.round(t[i + k]! * CORNER)).join();
  for (let i = 0; i < t.length; i += 9) {
    const n = i / 9;
    const u: Point = [t[i + 3]! - t[i]!, t[i + 4]! - t[i + 1]!, t[i + 5]! - t[i + 2]!];
    const v: Point = [t[i + 6]! - t[i]!, t[i + 7]! - t[i + 1]!, t[i + 8]! - t[i + 2]!];
    const out = cross(u, v);
    const size = Math.hypot(...out);
    normals.push(size ? [out[0] / size, out[1] / size, out[2] / size] : [0, 0, 0]);
    areas.push(size / 2);
    beside.push([]);
    const corners = [corner(i), corner(i + 3), corner(i + 6)];
    corners.forEach((a, k) => {
      const b = corners[(k + 1) % 3]!;
      const other = byEdge.get(`${b} ${a}`);
      if (other === undefined) byEdge.set(`${a} ${b}`, n);
      else {
        beside[n]!.push(other);
        beside[other]!.push(n);
      }
    });
  }
  return { beside, normals, areas };
}

/** Triangles taken together for as long as the next one still belongs. */
function gather({ beside, normals, areas }: Edges, belongs: (from: number, to: number, first: number) => boolean): { patches: Patch[]; of: Int32Array } {
  const of = new Int32Array(areas.length).fill(-1);
  const patches: Patch[] = [];
  areas.forEach((size, first) => {
    if (of[first]! >= 0 || !size) return;
    const patch: Patch = { triangles: [first], normal: normals[first]!, area: size };
    of[first] = patches.length;
    for (const from of patch.triangles)
      for (const to of beside[from]!) {
        if (of[to]! >= 0 || !areas[to] || !belongs(from, to, first)) continue;
        of[to] = patches.length;
        patch.triangles.push(to);
        patch.area += areas[to]!;
      }
    patches.push(patch);
  });
  return { patches, of };
}

/** Turns the part so that this direction is up. */
function lookAlong(look: Point): Matrix {
  const x = unit(cross(Math.abs(look[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], look));
  const y = cross(look, x);
  return [...x, ...y, ...look] as unknown as Matrix;
}

/** Tells whether spots on the part are in the open, seen from a direction. */
function viewer(triangles: Triangles) {
  const box = boxOf(triangles);
  const cell = Math.max(r.finestCell, Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / r.cells);
  const seen = new Map<string, { view: Matrix; tops: HeightMap }>();
  return (spots: Point[], look: Point): boolean => {
    const key = look.map((v) => v.toFixed(5)).join();
    let own = seen.get(key);
    if (!own) {
      const view = lookAlong(look);
      const tops = new HeightMap(turnBox(view, box), cell);
      tops.h.set(partTops(move(triangles, view), tops));
      seen.set(key, (own = { view, tops }));
    }
    const { view, tops } = own;
    const open = spots.filter((p) => {
      const [x, y, z] = apply(view, ...p);
      const beside = x < tops.x0 || y < tops.y0 || x > tops.x0 + tops.nx * cell || y > tops.y0 + tops.ny * cell;
      return beside || tops.at(x, y) <= z + cell;
    });
    return open.length >= spots.length * r.open;
  };
}

/**
 * Directions, other than those of the mill's own sides, from which a flat tool leaves a slanted face flat or goes straight into a hole.
 * Faces of a curve are left out: they only look flat because the file is made of triangles.
 */
export function angledLooks(triangles: Triangles, own: Point[]): AngledLooks {
  const edges = edgesOf(triangles);
  const { normals, areas, beside } = edges;
  const sees = viewer(triangles);
  const middle = (n: number): Point => [0, 1, 2].map((k) => (triangles[n * 9 + k]! + triangles[n * 9 + 3 + k]! + triangles[n * 9 + 6 + k]!) / 3) as Point;
  const looks: Angled[] = [];
  let down = 0;
  const add = (look: Point, why: Slanted) => {
    const known = looks.find((l) => dot(l.look, look) > SAME_WAY);
    if (known) known.for.push(why);
    else looks.push({ look: Math.abs(look[2]) < LEVEL ? unit([look[0], look[1], 0]) : look, for: [why] });
  };

  // a hole is a smooth hollow that goes all around one line
  const inHole = new Set<number>();
  for (const { triangles: all, area } of gather(edges, (from, to) => dot(normals[from]!, normals[to]!) > SMOOTH).patches) {
    if (all.length < r.leastFacets) continue;
    const first = normals[all[0]!]!;
    const square = all.map((n) => cross(first, normals[n]!)).reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a));
    if (Math.hypot(...square) < 0.5) continue;
    const line = unit(square);
    if (all.some((n) => Math.abs(dot(line, normals[n]!)) > r.straight)) continue;
    const around = all.reduce((sum, n): Point => [0, 1, 2].map((k) => sum[k]! + normals[n]![k]! * areas[n]!) as Point, [0, 0, 0] as Point);
    if (Math.hypot(...around) > area * r.allAround) continue;
    const centre = all.reduce((sum, n): Point => [0, 1, 2].map((k) => sum[k]! + (middle(n)[k]! * areas[n]!) / area) as Point, [0, 0, 0] as Point);
    const radius = -all.reduce((sum, n) => sum + (dot(middle(n), normals[n]!) - dot(centre, normals[n]!)) * areas[n]!, 0) / area;
    if (radius <= 0) continue; // it bulges out
    all.forEach((n) => inHole.add(n));
    if (isAlong(line, own) || isAlong(flip(line), own)) continue;
    const spots = all.map((n) => {
      const m = middle(n);
      const out = normals[n]!;
      return [0, 1, 2].map((k) => m[k]! + (out[k]! * radius) / 2) as Point;
    });
    const ways = [line, flip(line)].filter((way) => sees(spots, way));
    const way = ways.filter((w) => w[2] > -LEVEL).sort((a, b) => b[2] - a[2])[0];
    if (way) add(way, { kind: 'hole', diameter: 2 * radius });
    else if (ways.length) down++;
  }

  const { patches, of } = gather(edges, (_, to, first) => dot(normals[first]!, normals[to]!) > SAME_WAY);
  for (const { triangles: all, area, normal } of patches) {
    if (area < r.leastArea || isAlong(normal, own) || normal[2] < -UP || all.some((n) => inHole.has(n))) continue;
    const curved = all.some((n) => beside[n]!.some((o) => of[o] !== of[n] && dot(normals[o]!, normal) > SMOOTH && patches[of[o]!]!.area > area * r.likeNeighbour));
    if (curved) continue;
    const spots = all.map((n) => middle(n));
    if (!sees(spots, normal)) continue; // a wall of something narrow
    // an upright wall in the open is cut clean from above already
    if (Math.abs(normal[2]) < LEVEL && sees(spots.map((p): Point => [p[0] + normal[0] * r.beside, p[1] + normal[1] * r.beside, p[2]]), [0, 0, 1])) continue;
    if (normal[2] < -LEVEL) down++;
    else add(normal, { kind: 'face', area });
  }
  const size = (l: Angled) => l.for.reduce((sum, w) => sum + (w.kind === 'hole' ? r.holeFirst : w.area), 0);
  return { looks: looks.sort((a, b) => size(b) - size(a)).slice(0, r.most), down };
}
