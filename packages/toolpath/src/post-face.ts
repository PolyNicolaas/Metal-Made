import { boxOf, type Point, type Triangles } from './geometry';
import rules from './rules.json';

const r = rules.postOnFace;
const SAME_PLANE = rules.postFace.samePlane; // mm
const SAME_WAY = Math.cos((r.sameWay * Math.PI) / 180);
const STEEPEST = Math.cos((r.steepest * Math.PI) / 180);
const FILLED = rules.postFace.filled;
const HALVINGS = rules.postFace.halvings;

type Spot = { centre: [number, number]; width: number; top: number };
interface Face {
  normal: Point;
  /** Where its plane lies along the normal. */
  at: number;
  /** Area seen from below. */
  area: number;
  triangles: number[];
}

/** The slanted flat faces that look down, the largest first. */
function facesBelow(t: Triangles): Face[] {
  const faces: Face[] = [];
  for (let i = 0; i < t.length; i += 9) {
    const [ux, uy, uz, vx, vy, vz] = [t[i + 3]! - t[i]!, t[i + 4]! - t[i + 1]!, t[i + 5]! - t[i + 2]!, t[i + 6]! - t[i]!, t[i + 7]! - t[i + 1]!, t[i + 8]! - t[i + 2]!];
    const n: Point = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const size = Math.hypot(...n);
    if (!size || n[2] / size > -STEEPEST) continue;
    const normal = n.map((v) => v / size) as Point;
    const at = normal[0] * t[i]! + normal[1] * t[i + 1]! + normal[2] * t[i + 2]!;
    let own = faces.find((f) => Math.abs(f.at - at) < SAME_PLANE && f.normal[0] * normal[0] + f.normal[1] * normal[1] + f.normal[2] * normal[2] > SAME_WAY);
    if (!own) faces.push((own = { normal, at, area: 0, triangles: [] }));
    own.area -= n[2] / 2;
    own.triangles.push(i);
  }
  return faces.sort((a, b) => b.area - a.area);
}

/** The piece of a triangle inside a box, which has no end below. */
function pieceIn(t: Triangles, i: number, low: [number, number], high: Point): Point[] {
  let polygon = [0, 3, 6].map((k): Point => [t[i + k]!, t[i + k + 1]!, t[i + k + 2]!]);
  const cut = (axis: 0 | 1 | 2, sign: 1 | -1, limit: number) => {
    const inside = (p: Point) => sign * (limit - p[axis]);
    polygon = polygon.flatMap((a, k) => {
      const b = polygon[(k + 1) % polygon.length]!;
      const [da, db] = [inside(a), inside(b)];
      const out = da >= 0 ? [a] : [];
      if (da * db < 0) out.push([0, 1, 2].map((q) => a[q]! + ((b[q]! - a[q]!) * da) / (da - db)) as Point);
      return out;
    });
  };
  for (const axis of [0, 1] as const) {
    cut(axis, -1, low[axis]);
    cut(axis, 1, high[axis]);
  }
  cut(2, 1, high[2]);
  return polygon;
}
const flatArea = (p: Point[]) => p.reduce((sum, a, k) => sum + a[0] * p[(k + 1) % p.length]![1] - p[(k + 1) % p.length]![0] * a[1], 0) / 2;

/** The middle of what the part weighs, seen from above. */
function middleOfMass(t: Triangles): [number, number] {
  let [volume, x, y] = [0, 0, 0];
  for (let i = 0; i < t.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = Array.from(t.subarray(i, i + 9)) as [number, number, number, number, number, number, number, number, number];
    const v = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    volume += v;
    x += (v * (ax + bx + cx)) / 4;
    y += (v * (ay + by + cy)) / 4;
  }
  return [x / volume, y / volume];
}

/**
 * Room for a square post under one slanted flat face, away from its edges, so that one saw cut along the face takes the
 * post off. It touches nothing else of the part, and stands as near to under the middle of its weight as it can.
 * Of a width up to `needed`, the widest there is room for. Null when there is none.
 */
export function roomOnFace(triangles: Triangles, needed: number, least: number): Spot | null {
  const b = boxOf(triangles);
  const middle = middleOfMass(triangles);
  let best: Spot | null = null;
  for (const { normal, at, triangles: own } of facesBelow(triangles).slice(0, r.faces)) {
    const mine = new Set(own);
    const [x0, y0, x1, y1] = own.reduce((c, i) => [0, 3, 6].reduce((d, k) => [Math.min(d[0]!, triangles[i + k]!), Math.min(d[1]!, triangles[i + k + 1]!), Math.max(d[2]!, triangles[i + k]!), Math.max(d[3]!, triangles[i + k + 1]!)], c), [Infinity, Infinity, -Infinity, -Infinity]) as [number, number, number, number];
    const heightAt = (x: number, y: number) => (at - normal[0] * x - normal[1] * y) / normal[2];
    const fits = ([x, y]: [number, number], width: number): Spot | null => {
      const half = width / 2;
      const edge = half + r.fromEdge;
      if (x - edge < x0 || x + edge > x1 || y - edge < y0 || y + edge > y1) return null;
      // the top of the post ends just inside the part, at the highest corner
      const top = heightAt(x, y) + half * (Math.abs(normal[0] / normal[2]) + Math.abs(normal[1] / normal[2]));
      if (top + r.cover > b[5]) return null;
      const [low, high]: [[number, number], Point] = [[x - edge, y - edge], [x + edge, y + edge, top + r.cover]];
      let covered = 0;
      for (let i = 0; i < triangles.length; i += 9) {
        const [ax, bx, cx, ay, by, cy] = [triangles[i]!, triangles[i + 3]!, triangles[i + 6]!, triangles[i + 1]!, triangles[i + 4]!, triangles[i + 7]!];
        if (Math.max(ax, bx, cx) <= low[0] || Math.min(ax, bx, cx) >= high[0] || Math.max(ay, by, cy) <= low[1] || Math.min(ay, by, cy) >= high[1]) continue;
        const piece = pieceIn(triangles, i, low, mine.has(i) ? [high[0], high[1], Infinity] : high);
        if (piece.length < 3) continue;
        if (!mine.has(i)) return null;
        covered -= flatArea(piece);
      }
      return covered >= (2 * edge) ** 2 * FILLED ? { centre: [x, y], width, top } : null;
    };
    const spots: [number, number][] = [middle];
    for (let i = 0; i <= r.spots; i++) for (let j = 0; j <= r.spots; j++) spots.push([x0 + ((x1 - x0) * i) / r.spots, y0 + ((y1 - y0) * j) / r.spots]);
    const away = ([x, y]: [number, number]) => Math.hypot(x - middle[0], y - middle[1]);
    spots.sort((p, q) => away(p) - away(q));
    const place = (width: number) => {
      for (const spot of spots) {
        const found = fits(spot, width);
        if (found) return found;
      }
      return null;
    };
    const most = Math.min(needed, x1 - x0, y1 - y0);
    if (most <= Math.max(least, best?.width ?? 0)) continue;
    let found = place(most);
    if (!found) {
      let [low, high] = [Math.max(least, best?.width ?? 0), most];
      found = place(low);
      for (let i = 0; found && i < HALVINGS; i++) {
        const width = (low + high) / 2;
        const wider = place(width);
        if (wider) [found, low] = [wider, width];
        else high = width;
      }
    }
    if (found && found.width > (best?.width ?? 0)) best = found;
    if (best && best.width >= needed) break;
  }
  return best;
}
