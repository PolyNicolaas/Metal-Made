import { expect, it } from 'vitest';
import { readNumber } from './read-number';

it.each([
  ['12.5', 12.5],
  [' 12,5 ', 12.5],
  ['-3', -3],
  ['−68,1', -68.1],
  ['–3', -3],
  ['', null],
  ['-', null],
  ['1.2.3', null],
  ['12 mm', null],
])('reads "%s" as %s', (typed, expected) => expect(readNumber(typed)).toBe(expected));
