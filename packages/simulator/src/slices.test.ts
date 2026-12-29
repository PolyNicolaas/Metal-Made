import { trianglesOf, type Box } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { giveAt, Slices } from './slices';

const block: Box = [-6, -6, 0, 6, 6, 20];
const made = (inside: (x: number, y: number, z: number) => boolean) => new Slices(block, 0.25, 0.5, inside, trianglesOf(block), () => false);
const top = 20;

it('gives like a beam held at one end', () => {
  const slices = made((x, y) => Math.abs(x) < 2 && Math.abs(y) < 3);
  const piece = slices.nearest(slices.count - 1, 0, 0)!;
  expect(giveAt(piece.give!, top) / (top ** 3 / 3 / ((6 * 4 ** 3) / 12))).toBeCloseTo(1, 3);
  expect(slices.thicknessOf(piece)).toBeCloseTo(4);
});

it('lets each prong of a fork bend by itself, and two legs share the push', () => {
  const prong = (x: number) => Math.abs(Math.abs(x) - 4) < 1;
  const fork = made((x, _, z) => z < 10 || prong(x));
  const alone = made((x, _, z) => z < 10 || (prong(x) && x > 0));
  const at = (s: Slices) => giveAt(s.nearest(s.count - 1, 4, 0)!.give!, top);
  expect(at(fork)).toBeCloseTo(at(alone), 6);
  const legs = (both: boolean) => giveAt(made((x, _, z) => z > 10 || (prong(x) && (both || x > 0))).nearest(39, 0, 0)!.give!, top);
  expect(legs(true) / legs(false)).toBeCloseTo(0.5, 1);
});

it('knows what hangs from above from what nothing holds', () => {
  // a mushroom whose rim hangs down around its stem
  const rim = (x: number, z: number) => Math.abs(x) > 4 && z > 8;
  const slices = made((x, _, z) => Math.abs(x) < 2 || z > 15 || rim(x, z));
  expect(slices.nearest(slices.sliceAt(9), 5, 0)!.give).not.toBeNull();
  expect(slices.loose()).toBe(0);
  slices.take((_x, _y, z) => z > 11 && z < 12, 11, 12);
  expect(slices.loose()).toBeGreaterThan(500);
});
