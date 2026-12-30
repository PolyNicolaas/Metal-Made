import { areaOf, climbLoops, covers, grow, overlap, point, type Shape, type XY } from './flat';
import { boxOf, move, roundTriangles, trianglesOf, type Box, type Matrix, type Triangles } from './geometry';
import { roomOnFace } from './post-face';
import rules from './rules.json';
import { shadowsAt } from './slices';

/** How far the post reaches into the part, so the two are one piece. What the part covers this low holds the post. */
const JOIN = rules.post.join;
const UPSIDE_DOWN: Matrix = [1, 0, 0, 0, -1, 0, 0, 0, -1];
const CLOSE = rules.post.close;
const AROUND = rules.post.around;
const ALONG_EDGE = rules.post.alongEdge;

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

/** What stays under a part to hold it: a square post, or a round one under a part that is hollow in the middle, such as a ring. */
export interface Post {
  box: Box;
  round: boolean;
}
export const postSolid = ({ box, round }: Post): Triangles => (round ? roundTriangles(box) : trianglesOf(box));

export interface PostRoom {
  centre: XY;
  width: number;
  round: boolean;
  /** How far the post reaches above the bottom of the part. */
  rise: number;
  /** Whether it stands under one slanted face, which it follows. */
  slanted?: boolean;
}
/** Whether the part stands on an edge, a corner or a round side, so that its post has to grow into it. */
export const growsInto = ({ rise, slanted }: PostRoom) => !slanted && rise > JOIN;
/** Whether the part has no level underside, so that only a post holds it. */
export const needsPost = ({ rise }: PostRoom) => rise > JOIN;
/** Whether there is room for a post that can hold the part. */
export const canCarry = ({ width }: PostRoom) => width >= rules.thinnestPost;

/** The widest round post under a part with a hole in its underside. It closes the hole from below, so the whole rim stands on it. */
function widestRound(under: Shape, centre: XY, most: number): number {
  const filled = under.filter((loop) => areaOf([loop]) > 0);
  if (filled.length !== 1 || filled.length === under.length) return 0;
  const width = largest(most, (w) => Array.from({ length: AROUND }, (_, i) => (2 * Math.PI * i) / AROUND).every((a) => covers(filled, centre[0] + (Math.cos(a) * w) / 2, centre[1] + (Math.sin(a) * w) / 2)));
  // a rim that mostly hangs over is not held
  const [x, y] = centre;
  const disc = [Array.from({ length: AROUND }, (_, i) => point(x + (Math.cos((2 * Math.PI * i) / AROUND) * width) / 2, y + (Math.sin((2 * Math.PI * i) / AROUND) * width) / 2))];
  return areaOf(overlap(under, disc)) >= areaOf(under) * rules.rimHeld ? width : 0;
}

/** What the part covers up to each height, seen from below. Heights must run from low to high. */
function undersides(triangles: Triangles, heights: number[]): Shape[] {
  const seen = shadowsAt(move(triangles, UPSIDE_DOWN), heights.map((z) => -z));
  return heights.map((z) => seen.get(-z)!.map((p) => p.map(({ X, Y }) => ({ X, Y: -Y })).reverse()));
}

/** The widest square that stays within a shape, and where its middle goes. */
function widestSquare(under: Shape, centre: XY, most: number): Pick<PostRoom, 'centre' | 'width'> {
  if (areaOf(under) < rules.smallestFlat) return { centre, width: 0 };
  const fits = ([x, y]: XY) => largest(most, (w) => ALONG_EDGE.every((f) => [-1, 1].every((s) => covers(under, x + (f * w) / 2, y + (s * w) / 2) && covers(under, x + (s * w) / 2, y + (f * w) / 2))));
  // the middle of the part is the best place, unless there is much more room elsewhere
  const roomiest = middleOf(grow(under, -Math.max(0, largest(most / 2, (d) => grow(under, -d).length > 0) - CLOSE)));
  const [own, other] = [fits(centre), fits(roomiest)];
  return own >= other * rules.postInMiddle ? { centre, width: own } : { centre: roomiest, width: other };
}

/** The lowest place inside the part that is wide enough for a post, or else the widest one low in the part. The post fills what is open below it. */
function widestInside(triangles: Triangles, centre: XY, most: number, needed: number): PostRoom {
  const [, , bottom, , , top] = boxOf(triangles);
  const step = ((top - bottom) * rules.postIntoPart) / rules.postIntoPartSteps;
  const heights = Array.from({ length: rules.postIntoPartSteps }, (_, i) => bottom + (i + 1) * step);
  const below = undersides(triangles, heights);
  // the end of the post must not come out of the top of a thin part
  const above = shadowsAt(triangles, [...heights].reverse());
  let best: PostRoom = { centre, width: 0, round: false, rise: JOIN };
  for (const [i, z] of heights.entries()) {
    const found = widestSquare(overlap(below[i]!, above.get(z)!), centre, most);
    if (found.width > best.width + CLOSE) best = { ...found, round: false, rise: z - bottom };
    if (best.width >= needed) break;
  }
  return best;
}

function underFace(triangles: Triangles, needed: number): PostRoom | null {
  const face = roomOnFace(triangles, needed, rules.thinnestPost);
  return face && { centre: face.centre, width: face.width, round: false, rise: face.top - boxOf(triangles)[2] + JOIN, slanted: true };
}

/** The best post for a part that asks for one this stiff. A little thinner is worth it under one face, because a post that grows in leaves an edge to shape by hand. */
export function bestPost(triangles: Triangles, stiff: number): PostRoom {
  const room = widestPost(triangles, stiff);
  const face = growsInto(room) ? underFace(triangles, stiff) : null;
  return face && face.width >= stiff * rules.postOnFace.enough ? face : room;
}

/**
 * The widest post under a part, and where its middle goes. It stays within the underside of the part. A part that stands
 * on an edge or a corner gets it under one slanted face, clear of the edges, so that one saw cut takes it off. Without
 * room there, or on a round side, it grows into the part, no further than it takes to be as wide as needed.
 */
export function widestPost(triangles: Triangles, needed: number = rules.thinnestPost): PostRoom {
  const b = boxOf(triangles);
  const centre: XY = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2];
  const most = Math.max(b[3] - b[0], b[4] - b[1]);
  const [under] = undersides(triangles, [b[2] + JOIN]) as [Shape];
  const square: PostRoom = { ...widestSquare(under, centre, most), round: false, rise: JOIN };
  if (canCarry(square)) return square;
  // a round post must not stick up into the hole of the part
  const round: PostRoom = { centre, width: widestRound(under, centre, most), round: true, rise: 0 };
  if (canCarry(round)) return round;
  const slanted = underFace(triangles, needed);
  if (slanted && slanted.width >= needed) return slanted;
  const inside = widestInside(triangles, centre, most, needed);
  if (slanted && slanted.width >= inside.width) return slanted;
  return canCarry(inside) ? inside : square;
}

/** The post under a part whose underside is at `top`, down to the lowest height the tool may cut. Null when there is no room for one. */
export function postUnder(top: number, bottom: number, width: number, { centre, width: widest, round, rise }: PostRoom): Post | null {
  // a thinner round post would not reach the rim
  const half = (round ? widest : Math.min(width, widest)) / 2;
  if (!(half > 0 && top > bottom)) return null;
  return { box: [centre[0] - half, centre[1] - half, bottom, centre[0] + half, centre[1] + half, top + rise], round };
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

type Beside = { diameter: number; holderRadius: number };
/** How much of a post is cut thin. Lower down the holder has no room beside it, so the blank stays wide there. */
export const cutThin = (height: number, { diameter, holderRadius }: Beside) => Math.max(0, height - holderRadius - rules.holderGap + diameter / 2);
/** How much of what is under the part bends. The foot of the part counts as well. What to add for that comes from comparing with the simulator. */
export const thinHeight = (height: number, beside: Beside) => cutThin(height, beside) + rules.postFoot;

/** How far the top of a part moves on a post, as a share of the most it may move. `deep` is how wide the post is the other way. */
export function postBend({ width, round }: Pick<PostRoom, 'width' | 'round'>, deep: number, thin: number, partHeight: number, push: { force: number; stiffness: number }): number {
  const inertia = round ? (Math.PI * width ** 4) / 64 : (width ** 3 * Math.max(width, deep)) / 12;
  return width > 0 ? bendOf([{ from: 0, to: thin, inertia }], thin + partHeight, push) / rules.mostBend : Infinity;
}

/** The thinnest square post that is stiff enough and not too slender. */
export function postWidth(height: number, partHeight: number, push: { force: number; stiffness: number }): number {
  // a square's inertia is its width to the fourth power, over twelve
  const bend = bendOf([{ from: 0, to: height, inertia: 1 }], height + partHeight, push);
  return Math.max(height * rules.postSlender, rules.thinnestPost, ((12 * bend) / rules.mostBend) ** 0.25);
}
