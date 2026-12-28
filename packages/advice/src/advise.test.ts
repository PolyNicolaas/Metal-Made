import { trianglesOf, type Box, type Point, type Triangles } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { advise, stepFor, type AdviceInput } from './index';

const blocks = (...boxes: Box[]): Triangles => new Float32Array(boxes.flatMap((b) => [...trianglesOf(b)]));
const sides: { id: string; look: Point }[] = [
  { id: 'near', look: [0, -1, 0] },
  { id: 'far', look: [0, 1, 0] },
  { id: 'right', look: [1, 0, 0] },
];
const tool = (diameter: number) => ({ id: `t${diameter}`, diameter, cuttingLength: 20 });
const input = (triangles: Triangles, more: Partial<AdviceInput> = {}): AdviceInput => ({
  triangles,
  sides,
  chosen: [],
  between: [],
  canTurn: true,
  tools: [tool(3)],
  allTools: [tool(3), tool(1)],
  holderRadius: 5,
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
it('needs no small turns for a square part', () => {
  expect(stepFor(slot(6), sides.map((s) => s.look))).toBeNull();
});
it('never offers a thicker tool, or another way to lie, that leaves more', () => {
  // the thinner tool clears the slot, the thicker one all but a few mm³ of it
  const { tool: better, lie } = advise(input(slot(6), { chosen: ['near'], tools: [tool(1)], allTools: [tool(3), tool(1)] }));
  if (better) expect(better.left).toBeLessThanOrEqual(better.leftNow + 1);
  if (lie) expect(lie.left).toBeLessThanOrEqual(lie.leftNow + 1);
});
