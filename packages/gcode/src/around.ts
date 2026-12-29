import type { Mill } from '@metal-made/catalog';
import type { AroundPlan } from '@metal-made/toolpath';
import rules from './rules.json';
import type { GcodeTool } from './types';
import words from './words.json';
import { decimal, short, type Writer } from './writer';

const PER_MINUTE_DECIMALS = 3;
const SECONDS_PER_MINUTE = 60;

/** The last pass, where the table turns as the tool cuts. The tool of the last side is still in the spindle. */
export function writeAround(p: Writer, { side, axis, to, spindle, path }: AroundPlan, tool: GcodeTool, mill: Mill): void {
  const { out, number, comment } = p;
  const { letter } = mill.turning[axis]!;
  const [first, ...rest] = path;
  const from = side.angles[axis]!;
  comment(words.around.title);
  p.pullBack();
  p.turnTable(side);
  p.message(words.around.check, { letter, from: short(from), to: short(to), number: tool.number });
  p.pause();
  p.useOffsets(tool);
  p.checkPosition(tool, side);
  out.push(`G0 X${number(first!.x)} Y${number(first!.y)}`, `G1 Z${number(first!.z)} F${rules.firstApproachFeed}`);
  // a full turn there and back with the spindle off, so the person sees what could catch before anything cuts
  p.message(words.around.look, { number: tool.number });
  p.pause();
  out.push(`G0 ${letter}${number(to)}`, `G0 ${letter}${number(from)}`);
  p.message(words.around.start, {});
  p.pause();
  p.spindleOn(spindle);
  p.turnWhileCutting(true);
  let last = { x: number(first!.x), y: number(first!.y), z: number(first!.z), turn: number(from) };
  for (const m of rest) {
    const at = { x: number(m.x), y: number(m.y), z: number(m.z), turn: number(m.turn) };
    const changed = [...(['x', 'y', 'z'] as const).filter((a) => at[a] !== last[a]).map((a) => a.toUpperCase() + at[a]), ...(at.turn !== last.turn ? [letter + at.turn] : [])];
    if (changed.length) out.push(`G1 ${changed.join(' ')} F${decimal(Math.min(rules.mostPerMinute, SECONDS_PER_MINUTE / m.seconds), PER_MINUTE_DECIMALS)}`);
    last = at;
  }
  p.turnWhileCutting(false);
}
