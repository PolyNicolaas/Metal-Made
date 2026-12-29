import { expect, it } from 'vitest';
import text from '../config/text.json';
import { reasonsFor } from './LieOffer';

const t = text.plan.lieOffer;
const same = { turn: [1, 0, 0, 0, 1, 0, 0, 0, 1] as [number, number, number, number, number, number, number, number, number], sides: [], left: 5, leftNow: 5, stepped: 0.1, steppedNow: 0.1, bend: 0.2, bendNow: 0.2, intoPart: 0, intoPartNow: 0, fitsNow: true };

it('names only what changes, and what it asks for in return', () => {
  expect(reasonsFor(same)).toEqual([]);
  const [left, byHand, ...rest] = reasonsFor({ ...same, leftNow: 53, intoPart: 6.5 });
  expect(rest).toEqual([]);
  expect(left).toContain('53');
  expect(byHand).toContain('6.5');
});
it('says first when the part does not fit, or nothing holds it', () => {
  expect(reasonsFor({ ...same, fitsNow: false, bendNow: Infinity, leftNow: 90 }).slice(0, 2)).toEqual([t.fits, t.holds]);
  expect(reasonsFor({ ...same, bendNow: 1.8 })).toEqual([t.steadier]);
  expect(reasonsFor({ ...same, intoPartNow: 3 })).toEqual([t.noByHand]);
});
