import type { Mill } from '@metal-made/catalog';
import type { Move, Plan } from '@metal-made/toolpath';
import words from './words.json';

export interface GcodeJob {
  /** Name of the part, as the person knows it. */
  part: string;
  mill: Mill;
  materialName: string;
  tool: { number: number; name: string; stickOut: number };
  cutting: { spindle: number; feed: number; plunge: number };
  stock: { size: [number, number, number]; centre: [number, number]; top: number };
  tableOffset: number;
  /** How many measurements nobody has made yet. */
  guesses: number;
}

const COMMENT_DECIMALS = 3;
/** Controllers read plain text only, and brackets or percent signs would end a comment or the program. */
const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .replace(/[()%;{}]/g, '');
const fill = (template: string, values: Record<string, string | number>) => template.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key]));
const short = (v: number) => String(+v.toFixed(COMMENT_DECIMALS));

/** Always with a decimal point, because some controllers read a bare whole number as thousandths. */
function decimal(value: number, decimals: number): string {
  const fixed = value.toFixed(Math.max(1, decimals));
  return +fixed === 0 ? '0.' : fixed.replace(/0+$/, '');
}

/** Writes a plan as gcode for one tool. The mill's catalog file says how each step is written. */
export function writeGcode(plan: Plan, job: GcodeJob): string {
  if (!plan.usable) throw new Error('A plan with problems must not become gcode');
  const { mill, tool, cutting, stock } = job;
  const { program, toolChange } = mill.controller;
  const number = (v: number) => decimal(v, program.decimals);
  const out: string[] = [];
  const add = (lines: string[], values: Record<string, string | number> = {}) => out.push(...lines.map((l) => fill(l, values)));
  const comment = (text: string, values: Record<string, string | number> = {}) => out.push(fill(program.comment, { comment: plain(fill(text, values)) }));
  const { x, y, z } = mill.safePosition;
  const retract = () => add(program.retract, { safeX: number(x.value), safeY: number(y.value), safeZ: number(z.value) });

  add(program.start);
  comment(words.title, { part: job.part, mill: mill.name });
  comment(words.untested);
  if (job.guesses) comment(words.guesses, { n: job.guesses });
  const [w, d, h] = stock.size.map(short) as [string, string, string];
  comment(words.stock, { x: w, y: d, z: h, material: job.materialName });
  comment(words.heights, { underside: short(stock.top - stock.size[2]), top: short(stock.top), offset: short(job.tableOffset) });
  comment(words.centre, { x: short(stock.centre[0]), y: short(stock.centre[1]) });
  comment(words.tool, { number: tool.number, tool: tool.name, stickOut: short(tool.stickOut) });
  comment(words.zero);
  add(program.modes);
  retract();
  add(program.loadTool, { tool: tool.number });
  add([toolChange.stopCode]);

  for (const { side, path } of plan.sides) {
    const { name } = mill.sides.find((s) => s.id === side.id)!;
    comment(words.side, { side: name });
    add(program.spindleOff);
    retract();
    add(program.turnTable, { tilt: number(side.tilt), turn: number(side.turn) });
    out.push(fill(program.message, { message: plain(fill(words.check, { side: name.toLowerCase() })) }));
    add(program.stop);
    add(program.spindleOn, { spindle: Math.round(cutting.spindle) });
    add(program.useOffsets, { tool: tool.number });
    let last: { x: string; y: string; z: string } | null = null;
    let code = '';
    let feed = 0;
    for (const item of path) {
      if (item.kind === 'stage') {
        comment(words.stages[item.stage]);
        continue;
      }
      const at = { x: number(item.x), y: number(item.y), z: number(item.z) };
      if (!last) {
        // over the start first, then down
        out.push(`G0 X${at.x} Y${at.y}`, `Z${at.z}`);
        code = 'G0';
      } else {
        const line = moveLine(item.kind, at, last, code, feed, cutting);
        if (!line) continue;
        out.push(line.text);
        ({ code, feed } = line);
      }
      last = at;
    }
  }
  add(program.spindleOff);
  retract();
  add(program.end);
  return out.join('\n') + '\n';
}

type Spot = { x: string; y: string; z: string };
/** Only what changed since the last line. */
function moveLine(kind: Move['kind'], at: Spot, last: Spot, code: string, feed: number, cutting: GcodeJob['cutting']) {
  const words = (['x', 'y', 'z'] as const).filter((a) => at[a] !== last[a]).map((a) => a.toUpperCase() + at[a]);
  if (!words.length) return null;
  const nextCode = kind === 'rapid' ? 'G0' : 'G1';
  const nextFeed = kind === 'rapid' ? feed : kind === 'plunge' ? cutting.plunge : cutting.feed;
  if (nextCode !== code) words.unshift(nextCode);
  if (nextFeed !== feed) words.push(`F${nextFeed.toFixed(0)}`);
  return { text: words.join(' '), code: nextCode, feed: nextFeed };
}
