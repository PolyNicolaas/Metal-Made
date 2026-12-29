import { expect, it } from 'vitest';
import { read, shippedCode } from './project';

/** Numbers that nobody would ever tune: units, geometry, the layout of a file and what rounding leaves. Anything else is a setting. */
const FACTS = new Set([
  ...['MM_PER_INCH', 'MM3_PER_CM3', 'PERCENT', 'SECONDS', 'SECONDS_PER_MINUTE', 'BYTES_PER_MEGABYTE'],
  ...['ROUND', 'FULL', 'FULL_TURN', 'QUARTER', 'SHEAR', 'POSE', 'LENS', 'TRY'],
  ...['HEADER', 'RECORD', 'NORMAL', 'SPARE', 'DECIMALS', 'COMMENT_DECIMALS', 'PER_MINUTE_DECIMALS', 'STEPS_PER_MM'],
  ...['LEVEL', 'UP', 'UPWARD', 'FLAT', 'OPPOSITE', 'SAME', 'SAME_SPOT', 'SAME_POINT', 'SAME_HEIGHT', 'CORNER', 'ROUNDING', 'SLACK', 'EPSILON', 'TIE', 'NUDGE'],
  ...['NOTHING', 'NEAREST', 'BEHIND', 'BUCKET', 'ROW', 'SIDES', 'IN_FRONT', 'BESIDE_NORMAL'],
]);
/** Names at the top of a file that are given a number, or a list of them, right there. */
const numbersIn = (code: string) => [...code.matchAll(/^(?:export )?const ([A-Z][A-Z0-9_]*)(?:: number(?:\[\])?)? = \[?-?\d[\d_.e, -]*\]?;/gm)].map((m) => m[1]!);

it('notices a number that is given in code', () => {
  expect(numbersIn('const GAP = 2; // mm\nexport const DEPTHS = [1, 0.5];\nconst ROOM = rules.room;')).toEqual(['GAP', 'DEPTHS']);
});

it.each(shippedCode())('%s takes its settings from a settings file', (file) => {
  expect(numbersIn(read(file)).filter((name) => !FACTS.has(name))).toEqual([]);
});
