import type { Side } from '@metal-made/toolpath';
import type { GcodeJob } from './types';
import words from './words.json';
import { short, startProgram, toolWords } from './writer';

export interface ChangeTest {
  /** The side that turns the table square to the tool. */
  side: Side;
  /** Where every tip must stop, above the table. */
  height: number;
  /** How far above that the slow part starts. */
  approach: number;
  feed: number;
}

/**
 * A program that cuts nothing. It loads each tool and brings its tip to the same height with the spindle off,
 * so the person can see that the mill waits at a change and then uses the length of the new tool.
 */
export function writeChangeTest(job: GcodeJob, { side, height, approach, feed }: ChangeTest): string {
  const p = startProgram(job);
  const { out, number, comment } = p;
  const z = height - job.tableOffset;
  p.open();
  comment(words.test.title, { mill: job.mill.name });
  comment(words.test.empty);
  for (const tool of job.tools) comment(words.tool, toolWords(tool));
  p.zero();
  p.begin();
  for (const tool of job.tools) {
    p.load(tool);
    p.turnTable(side);
    p.useOffsets(tool);
    p.checkPosition(tool, side);
    out.push(`G0 X${number(0)} Y${number(0)}`, `Z${number(z + approach)}`, `G1 Z${number(z)} F${feed.toFixed(0)}`);
    p.message(words.test.look, { number: tool.number, height: short(height) });
    p.pause();
    p.pullBack();
  }
  return p.finish();
}
