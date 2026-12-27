import type { Point } from '@metal-made/toolpath';
import { missesOf } from './lens';
import { emptySquare, fitStep, size, squares, uncertainty } from './linear';
import { flatToPicture, nudge, poseOfFlat } from './pose';
import rules from './rules.json';
import { board, boardLine, boardMarkers, matchesOf, type PrintScale } from './sheets';
import { CameraProblem, type Lens, type Markers, type Matches, type Pose } from './types';

export interface Calibration {
  lens: Lens;
  /** How much larger the sheet was printed than drawn. The cards on the same paper share it. */
  print: PrintScale;
  /** Average miss in pixels. */
  miss: number;
  pictures: number;
}

const LENS = 6; // unknowns of the lens
const POSE = 6; // unknowns of each picture
const NUDGE = 1e-5;
const nudgeLens = (l: Lens, by: number[]): Lens => ({
  ...l,
  focusX: l.focusX * (1 + by[0]!),
  focusY: l.focusY * (1 + by[1]!),
  centreX: l.centreX + 1000 * by[2]!,
  centreY: l.centreY + 1000 * by[3]!,
  bend: l.bend + by[4]!,
  bendMore: l.bendMore + by[5]!,
});

/** A first guess of the focal length, with the lens centred on the picture. */
function guessFocus(views: Matches[], width: number, height: number): number {
  let top = 0;
  let bottom = 0;
  for (const { points, pixels } of views) {
    const h = flatToPicture(points, pixels.map(([x, y]) => [x - width / 2, y - height / 2]));
    const x: Point = [h[0], h[3], h[6]];
    const y: Point = [h[1], h[4], h[7]];
    const n = size(x) * size(y);
    // the sheet's two directions are square to each other and equally long
    const square = (x[0] * y[0] + x[1] * y[1]) / n;
    const squareDepth = (-x[2] * y[2]) / n;
    const equal = (x[0] ** 2 + x[1] ** 2 - y[0] ** 2 - y[1] ** 2) / n;
    const equalDepth = (y[2] ** 2 - x[2] ** 2) / n;
    top += square ** 2 + equal ** 2;
    bottom += square * squareDepth + equal * equalDepth;
  }
  const focus = Math.sqrt(top / bottom);
  return focus > 0.4 * width && focus < 4 * width ? focus : 1.1 * width;
}

/** Works out the lens, and where the sheet was in every picture, all together. */
export function fitLens(views: Matches[], width: number, height: number): { lens: Lens; miss: number; focalError: number } {
  const focus = guessFocus(views, width, height);
  let lens: Lens = { width, height, focusX: focus, focusY: focus, centreX: width / 2, centreY: height / 2, bend: 0, bendMore: 0 };
  let poses: Pose[] = views.map((v) => poseOfFlat(lens, v));
  let misses = views.map((v, i) => missesOf(lens, poses[i]!, v));
  const total = (list: number[][]) => list.reduce((s, m) => s + squares(m), 0);
  let cost = total(misses);
  let damping = 1e-3;
  const unknowns = LENS + POSE * views.length;
  let normal: number[][] = [];
  for (let round = 0; round < 60; round++) {
    normal = emptySquare(unknowns);
    const slope = new Array<number>(unknowns).fill(0);
    views.forEach((view, i) => {
      const at = (j: number) => (j < LENS ? j : LENS + POSE * i + j - LENS);
      const slopes = Array.from({ length: LENS + POSE }, (_, j) => {
        const seen = (amount: number) => {
          const by = new Array<number>(6).fill(0);
          by[j % 6] = amount;
          return j < LENS ? missesOf(nudgeLens(lens, by), poses[i]!, view) : missesOf(lens, nudge(poses[i]!, by), view);
        };
        const down = seen(-NUDGE);
        return seen(NUDGE).map((v, q) => (v - down[q]!) / (2 * NUDGE));
      });
      slopes.forEach((a, x) => {
        slopes.forEach((b, y) => (normal[at(x)]![at(y)]! += a.reduce((s, v, q) => s + v * b[q]!, 0)));
        slope[at(x)]! -= a.reduce((s, v, q) => s + v * misses[i]![q]!, 0);
      });
    });
    const found = fitStep(normal, slope, cost, damping, 10, (step) => {
      const l = nudgeLens(lens, step);
      const p = poses.map((pose, i) => nudge(pose, step, LENS + POSE * i));
      const m = views.map((v, i) => missesOf(l, p[i]!, v));
      return { value: { l, p, m }, cost: total(m) };
    });
    if (!found) break;
    const small = cost - found.next.cost < 1e-9 * cost;
    ({ l: lens, p: poses, m: misses } = found.next.value);
    ({ cost } = found.next);
    ({ damping } = found);
    if (small) break;
  }
  const count = misses.reduce((s, m) => s + m.length, 0);
  const spread = uncertainty(normal);
  return {
    lens,
    miss: Math.sqrt((2 * cost) / count),
    focalError: spread ? 2 * Math.sqrt((cost / Math.max(1, count - unknowns)) * spread[0]!) : Infinity,
  };
}

/** Whether a length measured on the printed sheet can be right. */
export const isLineLikely = (mm: number) => mm >= boardLine * rules.sheet.minLine && mm <= boardLine * rules.sheet.maxLine;

/** Works out the lens from pictures of the printed sheet. The two measured lines correct for the printer. */
export function calibrate(pictures: Markers[], measured: [across: number, down: number], width: number, height: number): Calibration {
  const r = rules.sheet;
  if (!measured.every(isLineLikely)) throw new CameraProblem('lines-wrong', boardLine);
  if (pictures.length < r.minPictures) throw new CameraProblem('too-few-sheet-pictures', r.minPictures);
  const print: PrintScale = [measured[0] / boardLine, measured[1] / boardLine];
  const { lens, miss, focalError } = fitLens(pictures.map((m) => matchesOf(m, board, print)), width, height);
  if (!(miss <= r.maxMiss && focalError <= r.maxFocalError)) throw new CameraProblem('sheet-unclear', miss);
  return { lens, print, miss, pictures: pictures.length };
}

/** What to tell the person who holds the sheet in front of the camera. */
export type SheetView = 'not-seen' | 'moving' | 'same' | 'good';

/** Whether a picture of the sheet adds something new. `before` is the picture just before it. */
export function judgeSheet(markers: Markers, before: Markers | null, taken: Markers[], width: number): SheetView {
  const r = rules.sheet;
  const ids = boardMarkers(markers);
  if (ids.length < r.minMarkers) return 'not-seen';
  const movedFrom = (other: Markers) =>
    ids.filter((id) => other[id]).map((id): [number, number] => [markers[id]![0]![0] - other[id]![0]![0], markers[id]![0]![1] - other[id]![0]![1]]);
  if (!before || movedFrom(before).some(([x, y]) => Math.hypot(x, y) > width * r.steady)) return 'moving';
  const isNew = taken.every((other) => {
    const d = movedFrom(other);
    if (d.length < r.minMarkers / 2) return true;
    const x = d.reduce((s, v) => s + v[0], 0) / d.length;
    const y = d.reduce((s, v) => s + v[1], 0) / d.length;
    const uneven = Math.sqrt(d.reduce((s, v) => s + (v[0] - x) ** 2 + (v[1] - y) ** 2, 0) / d.length);
    return Math.hypot(x, y) > width * r.newPlace || uneven > width * r.newTilt;
  });
  return isNew ? 'good' : 'same';
}

/** Pictures of the sheet to aim for. */
export const sheetPictures = rules.sheet.pictures;

const LENS_VALUES = ['width', 'height', 'focusX', 'focusY', 'centreX', 'centreY', 'bend', 'bendMore'] as const satisfies (keyof Lens)[];
/** A calibration that was kept as text. Null when anything about it is off. */
export function readCalibration(text: string | null): Calibration | null {
  try {
    const { lens, print, miss, pictures } = JSON.parse(text ?? 'null') as Calibration;
    const numbers = [...LENS_VALUES.map((k) => lens[k]), print[0], print[1], miss, pictures];
    return numbers.every(Number.isFinite) ? { lens, print, miss, pictures } : null;
  } catch {
    return null;
  }
}
