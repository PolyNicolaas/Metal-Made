import type { Mill } from '@metal-made/catalog';
import { expect, it } from 'vitest';
import { reachOf, withinReach, withinReachAsLaid } from './reach';

const range = (min: number, max: number) => ({ min, max, unit: 'mm' as const, from: 'x' });
const at = (value: number) => ({ value, unit: 'mm' as const, from: 'x' });
const mill = { travel: { x: range(-20, 30), y: range(-50, 40), z: range(-60, 0) }, centre: { x: at(0), y: at(0) } } as Mill;

it('counts only what the mill reaches on both sides of the middle', () => {
  expect(reachOf(mill)).toEqual([40, 80, 60]);
  expect(reachOf({ ...mill, centre: { x: at(5), y: at(-5) } })).toEqual([50, 90, 60]);
});
it('tries every way of laying the part down', () => {
  expect(withinReach([80, 40, 60], mill)).toBe(true);
  expect(withinReach([60, 80, 40], mill)).toBe(true);
  expect(withinReach([61, 61, 10], mill)).toBe(false);
  expect(withinReach([81, 1, 1], mill)).toBe(false);
});
it('can also go by the way the part lies', () => {
  expect(withinReachAsLaid([40, 80, 60], mill)).toBe(true);
  expect(withinReachAsLaid([80, 40, 60], mill)).toBe(false);
});
