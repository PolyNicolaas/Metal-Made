import { expect, it } from 'vitest';
import { failureFrom } from './failure';

it.each([
  ['RangeError', 'Array buffer allocation failed'],
  ['RangeError', 'Out of memory'],
  ['RangeError', 'Invalid array length'],
  ['RangeError', 'Invalid typed array length: 4000000000'],
  ['RangeError', 'Maximum call stack size exceeded.'],
  ['RangeError', 'length out of range of buffer'],
])('takes %s: %s for too little memory', (name, message) => {
  expect(failureFrom(Object.assign(new Error(message), { name }), { doing: 'gcode' })).toEqual({ kind: 'memory', during: { doing: 'gcode' }, detail: `${name}: ${message}` });
});

it('keeps the words of any other fault', () => {
  expect(failureFrom(new TypeError("Cannot read properties of undefined (reading 'x')"), { doing: 'advice' })).toMatchObject({ kind: 'other', detail: "TypeError: Cannot read properties of undefined (reading 'x')" });
});
