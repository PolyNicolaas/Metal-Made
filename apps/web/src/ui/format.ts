import type { Amount, Range, Unit } from '@metal-made/catalog';
import text from '../config/text.json';

const BYTES_PER_MEGABYTE = 1e6;
const FULL_TURN = 360;
const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const labels: Partial<Record<Unit, string>> = text.units;

export const showNumber = (value: number, decimals: number) =>
  new Intl.NumberFormat('en', { maximumFractionDigits: decimals }).format(value);
/** Always the same number of decimals, for a number that keeps changing. */
export const showSteady = (value: number, decimals: number) =>
  new Intl.NumberFormat('en', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, signDisplay: 'negative' }).format(value);
export const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? '');

/** The names behind some ids, as a list in words. */
export const namesOf = (entries: { id: string; name: string }[], ids: string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(entries.filter((e) => ids.includes(e.id)).map((e) => e.name));

export const unitLabel = (unit: Unit | 'in') => (unit === 'in' ? unit : (labels[unit] ?? unit));

function withUnit(shown: string, unit: Unit) {
  const label = unitLabel(unit);
  return label === '' || label.startsWith('°') ? shown + label : `${shown} ${label}`;
}

export function showAmount({ value, unit }: Amount): string {
  if (unit === 'byte') return fill(text.megabytes, { n: number.format(value / BYTES_PER_MEGABYTE) });
  return withUnit(number.format(value), unit);
}

export function showRange({ min, max, unit }: Range): string {
  // an axis that can pass a full turn both ways never runs out in practice
  if (unit === 'deg' && min < -FULL_TURN && max > FULL_TURN) return text.noLimit;
  return withUnit(fill(text.range, { min: number.format(min), max: number.format(max) }), unit);
}
