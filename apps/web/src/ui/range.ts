import { type Limit } from '@metal-made/job';
import settings from '../config/viewer.json';

const { past: PAST, beyond: BEYOND, furthest: FURTHEST } = settings.range;

export type ZoneKind = 'fine' | 'warns' | 'stops' | 'none';
export interface Zone {
  kind: ZoneKind;
  from: number;
  to: number;
}
export interface RangeOf {
  now: number;
  suggested: number;
  limit: Limit;
  /** What can be entered at all. */
  min?: number | undefined;
  max?: number | undefined;
}

/** What each stretch of a setting means, from nothing to a bit past where it goes wrong. */
export function zonesOf({ now, suggested, limit: { warns, stops, bad }, min = 0, max = Infinity }: RangeOf): Zone[] {
  const known = Math.max(warns, suggested);
  // where it stops is shown unless it is so far off that the rest would become too small to see
  const seen = bad === 'above' && stops !== null ? Math.min(stops, known * FURTHEST) * BEYOND : 0;
  const end = Math.max(known * PAST, seen, now * BEYOND);
  const [low, high] = [Math.min(min, end), Math.min(max, end)];
  const between = (v: number) => Math.min(high, Math.max(low, v));
  const stop = between(stops ?? (bad === 'above' ? Infinity : 0));
  const warn = bad === 'above' ? Math.min(stop, between(warns)) : Math.max(stop, between(warns));
  const inside: [ZoneKind, number, number][] = bad === 'above' ? [['fine', low, warn], ['warns', warn, stop], ['stops', stop, high]] : [['stops', low, stop], ['warns', stop, warn], ['fine', warn, high]];
  return ([['none', 0, low], ...inside, ['none', high, end]] as [ZoneKind, number, number][]).filter(([, from, to]) => to > from).map(([kind, from, to]) => ({ kind, from, to }));
}
