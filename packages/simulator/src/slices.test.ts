import { trianglesOf, type Box } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { giveAt } from './frame';
import { Slices } from './slices';

const block: Box = [-6, -6, 0, 6, 6, 20];
const made = (inside: (x: number, y: number, z: number) => boolean) => new Slices(block, 0.25, 0.5, inside, trianglesOf(block), () => false);
const top = 20;

it('gives like a beam held at one end', () => {
  const slices = made((x, y) => Math.abs(x) < 2 && Math.abs(y) < 3);
  const piece = slices.nearest(slices.count - 1, 0, 0)!;
  expect(giveAt(piece, [0, 0, top]) / (top ** 3 / 3 / ((6 * 4 ** 3) / 12))).toBeCloseTo(1.03, 2); // the sideways give adds 3%
  expect(slices.thicknessOf(piece)).toBeCloseTo(4);
});

it('lets each prong of a fork bend by itself, and two legs share the push', () => {
  const prong = (x: number) => Math.abs(Math.abs(x) - 4) < 1;
  const fork = made((x, _, z) => z < 10 || prong(x));
  const alone = made((x, _, z) => z < 10 || (prong(x) && x > 0));
  const at = (s: Slices) => giveAt(s.nearest(s.count - 1, 4, 0)!, [4, 0, top]);
  expect(at(fork) / at(alone)).toBeCloseTo(1, 1);
});

// how far tables on four legs move, worked out with small cubes (finite elements) outside the app: mm for one newton and a stiffness of one
it.each([
  [0.5, 111.7],
  [1, 77.6],
  [2, 49.6],
  [4, 43],
  [8, 44.7],
])('lets legs under a top of %s mm brace each other, and stays on the safe side', (slab, known) => {
  const box: Box = [0, 0, 0, 15, 15, 25 + slab];
  const leg = (x: number) => x < 3 || x > 12;
  const table = new Slices(box, 0.25, 0.5, (x, y, z) => z < 5 || z > 25 || (leg(x) && leg(y)), trianglesOf(box), () => false);
  const give = giveAt(table.nearest(table.count - 1, 7.5, 7.5)!, [7.5, 7.5, box[5]]) / known;
  expect(give).toBeGreaterThan(1);
  expect(give).toBeLessThan(1.3);
  // halfway up, a leg is held at both ends
  const beside = giveAt(table.nearest(table.sliceAt(15), 1.5, 1.5)!, [1.5, 1.5, 15]);
  const alone = new Slices(box, 0.25, 0.5, (x, y, z) => z < 5 || (x < 3 && y < 3), trianglesOf(box), () => false);
  expect(beside).toBeLessThan(giveAt(alone.nearest(alone.sliceAt(15), 1.5, 1.5)!, [1.5, 1.5, 15]));
});

it('knows that a leaning prong is longer and thinner than its level slices', () => {
  const lean = (slope: number) => {
    const s = made((x, _, z) => Math.abs(x - (z - top / 2) * slope) < 1);
    return giveAt(s.nearest(s.count - 1, 0, 0)!, [0, 0, top]);
  };
  // the book says 1 / cos^4 for a push the way it leans
  expect(lean(0.4) / lean(0)).toBeGreaterThan((1 + 0.4 ** 2) ** 2 * 0.95);
  expect(lean(0.4) / lean(0)).toBeLessThan((1 + 0.4 ** 2) ** 2 * 1.1);
});

it('sees that what stands right on three of four legs is held by them, however thin the slab is that joins all four', () => {
  const box: Box = [0, 0, 0, 15, 15, 25];
  const leg = (x: number) => x < 3 || x > 12;
  const half = new Slices(box, 0.25, 0.5, (x, y, z) => z < 5 || z > 21 || (z > 11 && z < 12) || (leg(x) && leg(y)) || (z > 12 && (x > 4 || y > 4)), trianglesOf(box), () => false);
  // finite elements outside the app say 6.1
  const give = giveAt(half.nearest(half.count - 1, 7.5, 7.5)!, [7.5, 7.5, 25]) / 6.1;
  expect(give).toBeGreaterThan(1);
  expect(give).toBeLessThan(4);
});

it('does not mind bits of waste that stand close around a thick post', () => {
  const post = (x: number, y: number) => Math.hypot(x, y) < 4;
  const plain = made((x, y, z) => z < 4 || post(x, y));
  const messy = made((x, y, z) => z < 4 || post(x, y) || (z < 5 && x > 4.5 && Math.abs(y) > 1));
  const at = (s: Slices) => giveAt(s.nearest(s.count - 1, 0, 0)!, [0, 0, top]);
  expect(at(messy) / at(plain)).toBeCloseTo(1, 1);
});

it('copes with more pieces than it lets brace each other', () => {
  const comb = made((x, y, z) => z < 5 || z > 15 || (Math.floor(x) % 2 === 0 && Math.floor(y) % 2 === 0));
  for (const z of [1, 10, 19]) expect(giveAt(comb.nearest(comb.sliceAt(z), 0, 0)!, [0, 0, z])).toBeGreaterThan(0);
  expect(giveAt(comb.nearest(comb.sliceAt(10), 0, 0)!, [0, 0, 10])).toBeLessThan(1e4);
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
