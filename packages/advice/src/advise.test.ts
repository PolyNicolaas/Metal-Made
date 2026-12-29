import { boxOf, move, roundTriangles, turnAbout, trianglesOf, type Box, type Point, type Triangles } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { advise, stepFor, waysFor, type AdviceInput } from './index';

const blocks = (...boxes: Box[]): Triangles => new Float32Array(boxes.flatMap((b) => [...trianglesOf(b)]));
const sides: { id: string; look: Point }[] = [
  { id: 'near', look: [0, -1, 0] },
  { id: 'far', look: [0, 1, 0] },
  { id: 'right', look: [1, 0, 0] },
];
const tool = (diameter: number) => ({ id: `t${diameter}`, diameter, cuttingLength: 20 });
const input = (triangles: Triangles, more: Partial<AdviceInput> = {}): AdviceInput => ({
  drawn: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  triangles,
  sides,
  reach: { belowTop: 60, aboveBottom: 0, belowFace: 60, pastMiddle: 60 },
  chosen: [],
  between: [],
  canTurn: true,
  tools: [tool(3)],
  allTools: [tool(3), tool(1)],
  holderRadius: 5,
  carry: { height: 8, thin: 5, force: 5, stiffness: 2000 },
  post: false,
  room: [60, 60, 60],
  ...more,
});
/** A block with a slot that opens to the near side only, under a roof. */
const slot = (width: number) => blocks([0, 0, 0, 20, 20, 8], [0, 0, 8, 10 - width / 2, 20, 14], [10 + width / 2, 0, 8, 20, 20, 14], [10 - width / 2, 10, 8, 10 + width / 2, 20, 14], [0, 0, 14, 20, 20, 20]);

it('asks for the side that sees a slot, and is content once it is chosen', () => {
  const { addSides, details, post } = advise(input(slot(6)));
  expect(addSides).toEqual(['near']);
  expect(details.hidden.count).toBe(1);
  expect(details.hidden.volume / (6 * 10 * 6)).toBeCloseTo(1, 1);
  expect(post).toBe(false); // the slot is higher than the holder is wide
  const after = advise(input(slot(6), { chosen: ['near'] }));
  expect(after.addSides).toEqual([]);
  expect(after.details.hidden.count).toBe(0);
});
it('finds a slot that is too narrow, and the tool that fits', () => {
  const { details, tool: better } = advise(input(slot(2), { chosen: ['near'] }));
  expect(details.tight.count).toBe(1);
  expect(details.tightTool).toBe('t1');
  expect(better?.id).toBe('t1');
  expect(details.hidden.count).toBe(0);
});
it('lays a part so that its pocket points up', () => {
  const { lie } = advise(input(slot(6), { sides: [] }));
  expect(lie!.left).toBeLessThan(lie!.leftNow / 4);
  // the turn brings the near side up
  expect([lie!.turn[2], lie!.turn[5], lie!.turn[8]].length).toBe(3);
  expect(-lie!.turn[7]).toBe(1);
});
it('asks for a post when the holder would come down to the vise', () => {
  expect(advise(input(slot(6), { holderRadius: 12 })).post).toBe(true);
});
describe('a part that hides nothing from above, but is taller than the tool reaches', () => {
  // a round drum on a wider round foot
  const drum = new Float32Array([...roundTriangles([-11, -11, 0, 11, 11, 4]), ...roundTriangles([-7, -7, 4, 7, 7, 30])]);
  const of = (belowTop: number) => advise(input(drum, { reach: { belowTop, aboveBottom: 0, belowFace: 60, pastMiddle: 60 } }));
  it('needs a post and small turns, because the sides cut its foot', () => {
    const { addSides, post, step } = of(25);
    expect(addSides.length).toBeGreaterThan(0);
    expect(post).toBe(true);
    expect(step).not.toBeNull();
  });
  it('needs neither when the tool gets all the way down', () => {
    expect(of(60)).toMatchObject({ addSides: [], post: false, step: null });
  });
});
it('needs no small turns for a square part', () => {
  expect(stepFor(slot(6), sides.map((s) => s.look))).toBeNull();
});
it('never offers a thicker tool, or another way to lie, that leaves more', () => {
  // the thinner tool clears the slot, the thicker one all but a few mm³ of it
  const { tool: better, lie } = advise(input(slot(6), { chosen: ['near'], tools: [tool(1)], allTools: [tool(3), tool(1)] }));
  if (better) expect(better.left).toBeLessThanOrEqual(better.leftNow + 1);
  if (lie) expect(lie.left).toBeLessThanOrEqual(lie.leftNow + 1);
});
it('lays a block that was drawn askew flat, and square to the mill', () => {
  const askew = move(blocks([0, 0, 0, 30, 20, 10]), turnAbout([0.6, 0, 0.8], 33));
  const { lie } = advise(input(askew));
  const size = boxOf(move(askew, lie!.turn));
  const sides = [0, 1, 2].map((k) => size[k + 3]! - size[k]!).sort((a, b) => a - b);
  [10, 20, 30].forEach((v, i) => expect(sides[i]).toBeCloseTo(v, 3));
  expect(lie!.stepped).toBe(0);
  expect(lie!.steppedNow).toBeGreaterThan(0.5);
});
it('does not offer a way to lie in which the part would move too much', () => {
  // the same part in a stiff material and in a soft one
  const of = (stiffness: number) => input(slot(6), { carry: { height: 8, thin: 5, force: 5, stiffness } });
  const [stiff, soft] = [2000, 0.02].map((v) => waysFor(of(v)).map((w) => w.held())) as [ReturnType<ReturnType<typeof waysFor>[number]['held']>[], ReturnType<ReturnType<typeof waysFor>[number]['held']>[]];
  soft.forEach((w, i) => expect(w.cost).toBeGreaterThanOrEqual(stiff[i]!.cost));
  expect(soft.some((w) => w.bend > 1)).toBe(true);
  const lie = advise(of(0.02)).lie;
  expect(!lie || lie.bend <= 1 || lie.bend < lie.bendNow).toBe(true);
});
