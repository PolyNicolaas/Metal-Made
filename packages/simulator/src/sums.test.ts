import { expect, it } from 'vitest';
import { readWords } from './sums';

const read = (code: string) => readWords(code, (n) => n / 1000);

it('reads plain words', () => {
  expect(read('G1X-1.5Y.25F200')).toEqual([['G', 1], ['X', -1.5], ['Y', 0.25], ['F', 200]]);
  expect(read('')).toEqual([]);
});
it('works out sums', () => {
  expect(read('P[0.05-ABS[#5420-[-1.]]]')).toEqual([['P', expect.closeTo(-6.37, 9)]]);
  expect(read('X[2+3*4-6/2]')).toEqual([['X', 11]]);
  expect(read('X[10-4-3]A90')).toEqual([['X', 3], ['A', 90]]);
});
it.each(['X', 'X1..2', '12', 'X[1', 'X[1+]', 'X1]', 'P[1GT0]', 'X=1', 'XABS1'])('refuses %s', (code) => {
  expect(() => read(code)).toThrow();
});
