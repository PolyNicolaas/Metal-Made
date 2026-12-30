import { expect, it } from 'vitest';
import { zonesOf } from './range';

const kinds = (zones: ReturnType<typeof zonesOf>) => zones.map((z) => z.kind);

it('runs from fine to what could stop the job', () => {
  const zones = zonesOf({ now: 1, suggested: 1, limit: { warns: 1.5, stops: 1.8, bad: 'above' } });
  expect(kinds(zones)).toEqual(['fine', 'warns', 'stops']);
  expect(zones.map((z) => z.from)).toEqual([0, 1.5, 1.8]);
});
it('turns around for a value that is wrong when it is too low, and shows what can’t be entered', () => {
  expect(kinds(zonesOf({ now: 10, suggested: 10, max: 10, limit: { warns: 10, stops: 6, bad: 'below' } }))).toEqual(['stops', 'warns', 'none']);
  expect(kinds(zonesOf({ now: 17, suggested: 17, min: 2, limit: { warns: 17, stops: null, bad: 'below' } }))).toEqual(['none', 'warns', 'fine']);
});
it('has no gaps, and always has room for the value', () => {
  for (const now of [0.1, 1, 3, 50])
    for (const stops of [null, 0.5, 2, 100]) {
      const zones = zonesOf({ now, suggested: 1, limit: { warns: 1.5, stops, bad: 'above' } });
      zones.forEach((z, i) => expect(z.from).toBe(i ? zones[i - 1]!.to : 0));
      expect(zones.at(-1)!.to).toBeGreaterThan(now);
    }
});
