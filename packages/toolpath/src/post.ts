import { areaOf, climbLoops, covers, grow, type Shape, type XY } from './flat';
import { boxOf, move, type Box, type Matrix, type Triangles } from './geometry';
import rules from './rules.json';
import { shadowsAt } from './slices';

/** How far the post reaches into the part, so the two are one piece. What the part covers this low holds the post. */
const JOIN = 0.1;
const UPSIDE_DOWN: Matrix = [1, 0, 0, 0, -1, 0, 0, 0, -1];
const CLOSE = 0.05;
const ALONG_EDGE = [-1, -0.5, 0, 0.5, 1];

/** The most a part may move under the tool before the app warns, in mm. */
export const mostBend = rules.mostBend;

/** How far the underside of the part must stand above the jaws, for the holder to pass over them while the tool cuts below the part. */
export const postHeight = ({ diameter, holderRadius }: { diameter: number; holderRadius: number }) => holderRadius + rules.holderGap + diameter / 2 + rules.postSlack;

function middleOf(shape: Shape): XY {
  const [loop] = climbLoops(shape).sort((a, b) => b.length - a.length);
  const xs = loop!.map((p) => p[0]);
  const ys = loop!.map((p) => p[1]);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

/** The largest halving that still works, between nothing and `most`. */
function largest(most: number, works: (v: number) => boolean): number {
  let low = 0;
  let high = most;
  while (high - low > CLOSE) {
    const middle = (low + high) / 2;
    if (works(middle)) low = middle;
    else high = middle;
  }
  return low;
}

/** The widest square post that stays within the underside of the part, and where its middle goes. */
export function widestPost(triangles: Triangles): { centre: XY; width: number } {
  const b = boxOf(triangles);
  const centre: XY = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2];
  const height = -b[2] - JOIN;
  const under = shadowsAt(move(triangles, UPSIDE_DOWN), [height]).get(height)!.map((p) => p.map(({ X, Y }) => ({ X, Y: -Y })).reverse());
  const most = Math.max(b[3] - b[0], b[4] - b[1]);
  if (areaOf(under) < rules.smallestFlat) return { centre, width: 0 };
  const fits = ([x, y]: XY) => largest(most, (w) => ALONG_EDGE.every((f) => [-1, 1].every((s) => covers(under, x + (f * w) / 2, y + (s * w) / 2) && covers(under, x + (s * w) / 2, y + (f * w) / 2))));
  // the middle of the part is the best place, unless there is much more room elsewhere
  const roomiest = middleOf(grow(under, -Math.max(0, largest(most / 2, (d) => grow(under, -d).length > 0) - CLOSE)));
  const [own, other] = [fits(centre), fits(roomiest)];
  return own >= other * rules.postInMiddle ? { centre, width: own } : { centre: roomiest, width: other };
}

/** The post under a part that is in its place, down to the lowest height the tool may cut. Null when there is no room for one. */
export function postUnder(placed: Triangles, bottom: number, width: number): Box | null {
  const { centre, width: widest } = widestPost(placed);
  const half = Math.min(width, widest) / 2;
  const top = boxOf(placed)[2];
  return half > 0 && top > bottom ? [centre[0] - half, centre[1] - half, bottom, centre[0] + half, centre[1] + half, top + JOIN] : null;
}

/** A piece of what holds the part up, with its resistance to bending in mm to the fourth power. */
export interface Section {
  from: number;
  to: number;
  inertia: number;
}
/** How far the top of a part moves, in mm, when the tool pushes there. Only counts what bends in these sections. */
export function bendOf(sections: Section[], top: number, { force, stiffness }: { force: number; stiffness: number }): number {
  return (force / stiffness) * sections.reduce((sum, { from, to, inertia }) => sum + ((top - from) ** 3 - (top - to) ** 3) / 3 / inertia, 0);
}

/** The thinnest square post that is stiff enough and not too slender. */
export function postWidth(height: number, partHeight: number, push: { force: number; stiffness: number }): number {
  // a square's inertia is its width to the fourth power, over twelve
  const bend = bendOf([{ from: 0, to: height, inertia: 1 }], height + partHeight, push);
  return Math.max(height * rules.postSlender, rules.thinnestPost, ((12 * bend) / rules.mostBend) ** 0.25);
}
