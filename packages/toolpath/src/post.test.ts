import { expect, it } from 'vitest';
import { bendOf, canCarry, growsInto, mostBend, move, needsPost, postWidth, trianglesOf, turnAbout, widestPost, type Box, type Triangles } from './index';
import { roundTriangles } from './geometry';

const blocks = (...boxes: Box[]): Triangles => new Float32Array(boxes.flatMap((b) => [...trianglesOf(b)]));

it('fits the widest post under the part, in the middle when that has room', () => {
  const { centre, width } = widestPost(blocks([0, 0, 5, 20, 12, 9]));
  expect(centre).toEqual([10, 6]);
  expect(width).toBeGreaterThan(11.8);
  expect(width).toBeLessThanOrEqual(12);
});
it('goes under the foot of a part that hangs over, on the right side of it', () => {
  const { centre, width } = widestPost(blocks([0, 0, 0, 6, 8, 10], [6, 0, 6, 30, 20, 10]));
  expect(centre[0]).toBeCloseTo(3, 1);
  expect(centre[1]).toBeGreaterThan(2.8);
  expect(centre[1]).toBeLessThan(5.2);
  expect(width).toBeGreaterThan(5.7);
});
it('closes a hollow underside with a round post, but not one on loose feet', () => {
  const frame = blocks([0, 0, 0, 20, 2, 5], [0, 18, 0, 20, 20, 5], [0, 2, 0, 2, 18, 5], [18, 2, 0, 20, 18, 5]);
  expect(widestPost(frame).width).toBeLessThan(4); // a round one would leave the corners of a square frame hanging
  const feet = blocks([0, 0, 0, 2, 2, 5], [18, 0, 0, 20, 2, 5], [0, 18, 0, 2, 20, 5], [18, 18, 0, 20, 20, 5], [0, 0, 5, 20, 20, 8]);
  expect(widestPost(feet)).toMatchObject({ round: false });
  expect(canCarry(widestPost(feet))).toBe(false);
});
it('bends like a beam that is held at one end', () => {
  const inertia = 10 ** 4 / 12;
  expect(bendOf([{ from: 0, to: 50, inertia }], 50, { force: 10, stiffness: 1000 })).toBeCloseTo((10 * 50 ** 3) / (3 * 1000 * inertia), 6);
});
it('asks for a post that is just stiff enough', () => {
  const push = { force: 6, stiffness: 300 };
  const width = postWidth(12, 30, push);
  expect(bendOf([{ from: 0, to: 12, inertia: width ** 4 / 12 }], 42, push)).toBeCloseTo(mostBend, 6);
  expect(postWidth(12, 30, { force: 1, stiffness: 1e6 })).toBe(6); // stiff enough, but never this slender
});
it('stands under one slanted face of a tilted part, clear of its edges', () => {
  const tilted = move(blocks([0, 0, 0, 30, 30, 20]), turnAbout([1, 0, 0], 35));
  const post = widestPost(tilted, 10);
  expect([needsPost(post), growsInto(post), post.slanted, post.round]).toEqual([true, false, true, false]);
  expect(post.width).toBe(10);
  // the edge it stands on is at Y 0, and the end of the post follows the slope of the face
  expect(post.centre[1] - 5).toBeGreaterThanOrEqual(0.5);
  expect(post.rise).toBeCloseTo((post.centre[1] + 5) * Math.tan((35 * Math.PI) / 180) + 0.1, 3);
  // as near to under the middle of its weight as it can
  const middle = 15 * Math.cos((35 * Math.PI) / 180) - 10 * Math.sin((35 * Math.PI) / 180);
  expect(Math.abs(post.centre[1] - middle)).toBeLessThan(2);
});
it('stays out of a pocket above the slanted face', () => {
  const block = blocks([0, 0, 0, 30, 30, 4], [0, 0, 4, 30, 6, 20], [0, 24, 4, 30, 30, 20], [0, 6, 4, 6, 24, 20], [24, 6, 4, 30, 24, 20]);
  const post = widestPost(move(block, turnAbout([1, 0, 0], 35)), 12);
  expect(post.slanted && post.rise > 20).toBeFalsy();
});
it('grows into a round side, no further than it has to', () => {
  const rod = move(roundTriangles([-10, -10, 0, 10, 10, 30]), turnAbout([1, 0, 0], 90));
  const [thin, wide] = [widestPost(rod, 5), widestPost(rod, 10)];
  expect([growsInto(thin), thin.round, growsInto(widestPost(blocks([0, 0, 0, 20, 20, 20])))]).toEqual([true, false, false]);
  expect(thin.width).toBeGreaterThanOrEqual(5);
  expect(wide.width).toBeGreaterThanOrEqual(10);
  expect(thin.rise).toBeLessThan(1.5);
  expect(wide.rise).toBeGreaterThan(thin.rise);
});
it('never comes out of the top of a thin part that leans over', () => {
  const plate = move(blocks([0, 0, 0, 30, 30, 2]), turnAbout([1, 0, 0], 45));
  expect(canCarry(widestPost(plate))).toBe(false);
});
