import type { Material } from '@metal-made/catalog';
import { stopsAt } from '@metal-made/simulator';
import { postBend } from '@metal-made/toolpath';
import { cuttingValues, type CuttingValue } from './job';

/** Which values of a setting are fine, so that the app can show it while the person chooses. */
export interface Limit {
  /** The last value without a warning. */
  warns: number;
  /** From here the simulator is likely to stop the job. Null when it never does so for this setting. An estimate: Simulate has the last word. */
  stops: number | null;
  /** On which side of these values it goes wrong. */
  bad: 'above' | 'below';
}
type Values = Record<CuttingValue, number>;

const beyond = (value: number, limit: number, bad: Limit['bad']) => (bad === 'above' ? value > limit : value < limit);
export const isPast = (value: number, { warns, bad }: Limit) => beyond(value, warns, bad);
export const mayStop = (value: number, { stops, bad }: Limit) => stops !== null && beyond(value, stops, bad);

/**
 * The limits of every cutting value. `advised` holds the most that is advised of each. How deep and how wide a pass may
 * be before the tool works too hard depends on the other values, because its work is all of them multiplied.
 */
export function limitsOf({ narrow }: Material, now: Values, advised: Values): Record<CuttingValue, Limit> {
  // a wide pass counts as wide as the tool, because the first one through whole material always is
  const wider = narrow ? now.sidewaysStep / narrow.width.value : 1;
  const faster = now.feed / advised.feed;
  const stops: Partial<Values> = { depthPerPass: (advised.depthPerPass * stopsAt.load) / (wider * faster) };
  if (narrow) stops.sidewaysStep = narrow.width.value * Math.min(stopsAt.width, (stopsAt.load * advised.depthPerPass) / (now.depthPerPass * faster));
  return Object.fromEntries(cuttingValues.map((k) => [k, { warns: advised[k], stops: stops[k] ?? null, bad: 'above' }])) as Record<CuttingValue, Limit>;
}

/** The width of a square post under which the part moves too far. The stiffness of a post goes with its width to the fourth power. */
export const leastPostWidth = (thin: number, partHeight: number, push: { force: number; stiffness: number }) => (postBend({ width: 1, round: false }, 1, thin, partHeight, push) / stopsAt.bend) ** 0.25;
