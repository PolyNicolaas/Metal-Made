import { expect, it } from 'vitest';
import settings from '../config/viewer.json';
import { colourOf } from './difference';

const hex = (off: number) => `#${colourOf(off).getHexString()}`;
const { difference, colours } = settings;

it('follows the scale, and stops at its ends', () => {
  for (const { at, colour } of difference) expect(hex(at)).toBe(colour);
  expect(hex(-9)).toBe(difference[0]!.colour);
  expect(hex(9)).toBe(difference.at(-1)!.colour);
  expect(hex(0)).toBe(difference[2]!.colour);
});

it('leaves what is still in the vise the colour of the blank', () => {
  expect(hex(NaN)).toBe(colours.blank);
});
