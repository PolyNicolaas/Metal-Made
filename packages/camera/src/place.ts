import { apply, inverse, multiply, type Matrix } from '@metal-made/toolpath';
import { missesOf } from './lens';
import { add, axisOf, emptySquare, fit, leastStretched, middle, size, solve, squares } from './linear';
import { nudge, poseOfFlat, type FlatPose } from './pose';
import rules from './rules.json';
import { still } from './sheets';
import { CameraProblem, type Lens, type Markers, type Matches, type Pose } from './types';

/** The card in one picture, with the angles the mill stood at. */
export interface Sighting {
  /** One per turning axis. */
  angles: number[];
  /** From the table to the machine at those angles. */
  table: Matrix;
  card: Matches;
}
/** Where the camera and the card are. */
export interface Standing {
  /** From the machine to the camera. The machine's zero is its centre of rotation. */
  camera: Pose;
  /** From the card to the table. */
  card: Pose;
}

const DEGREES = 180 / Math.PI;
export const nudgeStanding = ({ camera, card }: Standing, by: number[]): Standing => ({ camera: nudge(camera, by, 0), card: nudge(card, by, 6) });

/** From the table to the camera, with the mill at these angles. */
export const tableSeen = (camera: Pose, table: Matrix): Pose => ({ turn: multiply(camera.turn, table), shift: camera.shift });

export function cardMisses(l: Lens, { camera, card }: Standing, sightings: Sighting[], out: number[] = [], weight = 1): number[] {
  for (const s of sightings) {
    const table = tableSeen(camera, s.table);
    missesOf(l, { turn: multiply(table.turn, card.turn), shift: add(apply(table.turn, ...card.shift), table.shift) }, s.card, out, weight);
  }
  return out;
}

/** Whether enough of the card can be read to tell how it lies. */
export const isCardClear = (card: Matches) => card.points.length >= rules.blank.minCorners;

const turned = (m: Matrix) => size(axisOf(m));

/**
 * Finds where the camera stands from pictures of a card that rides on the table. The card can be stuck on
 * anywhere: the known angles of the mill are what ties it to the centre of rotation.
 */
export function findCamera(l: Lens, sightings: Sighting[]): Standing {
  const r = rules.blank;
  const unclear = sightings.findIndex((s) => !isCardClear(s.card));
  if (unclear >= 0) throw new CameraProblem('card-unclear', unclear);
  const spread = (_: number, axis: number) => Math.max(...sightings.map((s) => s.angles[axis]!)) - Math.min(...sightings.map((s) => s.angles[axis]!));
  if (sightings.length < r.minPictures || sightings[0]!.angles.map(spread).filter((by) => by >= r.minTurn).length < 2) throw new CameraProblem('too-few-angles', r.minPictures);

  const seen = sightings.map((s) => poseOfFlat(l, s.card));
  const poses: FlatPose[] = [...seen];
  const angles = sightings.map((s) => s.table);
  /** How far a picture's turn is from what the typed angles say, going by all the other pictures. */
  const disagreement = (m: Matrix, i: number) =>
    middle(
      sightings.flatMap((_, j) =>
        j === i ? [] : [Math.abs(turned(multiply(m, inverse(poses[j]!.turn))) - turned(multiply(angles[i]!, inverse(angles[j]!))))],
      ),
    );
  // where a flat card has two possible poses, keep the one that agrees with the other pictures
  for (let round = 0; round < 2; round++)
    seen.forEach(({ other, ...own }, i) => {
      if (!other) return;
      const [now, alternative] = poses[i] === other ? [other, own] : [poses[i]!, other];
      if (disagreement(alternative.turn, i) < disagreement(now.turn, i)) poses[i] = alternative;
    });
  const off = poses.map((p, i) => disagreement(p.turn, i) * DEGREES);

  // the turn that lines up the mill's axes with how the pictures turned (Horn's method)
  const sums = new Array<number>(9).fill(0);
  for (let i = 0; i < poses.length; i++)
    for (let j = 0; j < i; j++) {
      const a = axisOf(multiply(angles[i]!, inverse(angles[j]!)));
      const b = axisOf(multiply(poses[i]!.turn, inverse(poses[j]!.turn)));
      if (size(a) > 3.05) continue; // near half a turn the axis can point either way
      for (let x = 0; x < 3; x++) for (let y = 0; y < 3; y++) sums[x * 3 + y]! += a[x]! * b[y]!;
    }
  const [a, b, c, d, e, f, g, h, i] = sums as unknown as Matrix;
  const quaternion = [
    [a + e + i, f - h, g - c, b - d],
    [f - h, a - e - i, b + d, c + g],
    [g - c, b + d, e - a - i, f + h],
    [b - d, c + g, f + h, i - a - e],
  ].map((row) => row.map((v) => -v));
  const q = leastStretched(quaternion);
  const n = Math.hypot(...q);
  const [w, x, y, z] = q.map((v) => v / n) as [number, number, number, number];
  const cameraTurn: Matrix = [
    1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
    2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
    2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
  ];

  // with the turns known, both places follow from a plain set of equations
  const left = emptySquare(6);
  const right = new Array<number>(6).fill(0);
  poses.forEach((pose, k) => {
    const m = multiply(cameraTurn, angles[k]!);
    for (let row = 0; row < 3; row++) {
      const line = [m[row * 3]!, m[row * 3 + 1]!, m[row * 3 + 2]!, ...[0, 1, 2].map((v) => (v === row ? 1 : 0))];
      line.forEach((u, p) => {
        line.forEach((o, s) => (left[p]![s]! += u * o));
        right[p]! += u * pose.shift[row]!;
      });
    }
  });
  const places = solve(left, right) ?? [0, 0, 0, ...poses[0]!.shift];
  const start: Standing = {
    camera: { turn: cameraTurn, shift: [places[3]!, places[4]!, places[5]!] },
    card: { turn: multiply(inverse(multiply(cameraTurn, angles[0]!)), poses[0]!.turn), shift: [places[0]!, places[1]!, places[2]!] },
  };
  const found = fit(start, 12, nudgeStanding, (s) => cardMisses(l, s, sightings));
  const miss = Math.sqrt((2 * found.cost) / found.misses.length);
  if (!(miss <= r.maxMiss)) {
    const each = sightings.map((s) => squares(cardMisses(l, found.value, [s])));
    const wrongTurn = off.findIndex((v) => v > r.maxAngleOff);
    throw new CameraProblem('angles-disagree', wrongTurn < 0 ? each.indexOf(Math.max(...each)) : wrongTurn);
  }
  return found.value;
}

/** How far the marker on the fixed part of the machine moved, in pixels. Null when either picture lacks it. */
export function movedBetween(a: Markers, b: Markers): number | null {
  const from = a[still.firstMarker];
  const to = b[still.firstMarker];
  return from && to ? Math.max(...from.map((p, i) => Math.hypot(p[0] - to[i]![0], p[1] - to[i]![1]))) : null;
}
export const isBumped = (pixels: number, width: number) => pixels > (rules.bumped.pixels * width) / rules.bumped.atWidth + rules.bumped.plus;
