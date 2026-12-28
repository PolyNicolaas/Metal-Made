import type { Mill } from '@metal-made/catalog';
import type { Move, Plan, Side } from '@metal-made/toolpath';
import words from './words.json';

export interface GcodeTool {
  number: number;
  name: string;
  stickOut: number;
  cutting: { spindle: number; feed: number; plunge: number };
}

export interface GcodeJob {
  /** Name of the part, as the person knows it. */
  part: string;
  mill: Mill;
  materialName: string;
  tools: GcodeTool[];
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

/** What every program for this mill has in common. The mill's catalog file says how each step is written. */
function startProgram({ mill }: GcodeJob) {
  const { program, toolChange } = mill.controller;
  const number = (v: number) => decimal(v, program.decimals);
  const out: string[] = [];
  const add = (lines: string[], values: Record<string, string | number> = {}) => out.push(...lines.map((l) => fill(l, values)));
  const comment = (text: string, values: Record<string, string | number> = {}) => out.push(fill(program.comment, { comment: plain(fill(text, values)) }));
  const message = (text: string, values: Record<string, string | number>) => out.push(fill(program.message, { message: plain(fill(text, values)) }));
  const { x, y, z } = mill.safePosition;
  const pullBack = () => {
    add(program.spindleOff);
    add(program.retract, { safeX: number(x.value), safeY: number(y.value), safeZ: number(z.value) });
  };
  return {
    out,
    number,
    comment,
    message,
    pullBack,
    pause: () => add(program.stop),
    spindleOn: (spindle: number) => add(program.spindleOn, { spindle: Math.round(spindle) }),
    useOffsets: (tool: GcodeTool) => add(program.useOffsets, { tool: tool.number }),
    begin() {
      add(program.modes);
      pullBack();
    },
    /** Call it pulled back. The program stops by itself, because not every mill waits at a tool change. */
    load(tool: GcodeTool) {
      message(words.fit, toolWords(tool));
      add(program.loadTool, { tool: tool.number });
      add([toolChange.stopCode]);
    },
    turnTable: ({ angles }: Side) => add(program.turnTable, Object.fromEntries(mill.turning.map(({ letter }, i) => [letter, number(angles[i]!)]))),
    /** What the person must set on the mill, and where the program measures from. */
    zero() {
      const { x, y } = mill.centre;
      const middle = mill.turning.length ? words.zero.turning : words.zero.still;
      comment(x.value || y.value ? words.zero.offset : words.zero.none, { middle, x: number(x.value), y: number(y.value) });
    },
    finish() {
      pullBack();
      add(program.end);
      return out.join('\n') + '\n';
    },
    open: () => add(program.start),
  };
}
const toolWords = ({ number, name, stickOut }: GcodeTool) => ({ number, tool: name, stickOut: short(stickOut) });

/** Writes a plan as gcode, with a stop for the person at every tool change and turn of the table. */
export function writeGcode(plan: Plan, job: GcodeJob): string {
  if (!plan.usable) throw new Error('A plan with problems must not become gcode');
  const { mill, stock } = job;
  const tools = job.tools.filter((t) => plan.sides.some((s) => s.tool === t.number));
  const p = startProgram(job);
  const { out, number, comment } = p;

  p.open();
  comment(words.title, { part: job.part, mill: mill.name });
  comment(words.untested);
  if (job.guesses) comment(words.guesses, { n: job.guesses });
  const [w, d, h] = stock.size.map(short) as [string, string, string];
  comment(words.stock, { x: w, y: d, z: h, material: job.materialName });
  comment(words.heights, { underside: short(stock.top - stock.size[2]), top: short(stock.top) });
  if (mill.turning.length) comment(words.rotation, { offset: short(job.tableOffset) });
  comment(words.centre, { x: short(stock.centre[0]), y: short(stock.centre[1]) });
  for (const tool of tools) comment(words.tool, toolWords(tool));
  if (plan.post) {
    const [x0, y0, z0, x1, y1] = plan.post;
    comment(words.post, { x: short(x1 - x0), y: short(y1 - y0), z: short(plan.part[2] - z0) });
  }
  const turns = new Set(plan.sides.filter((s) => s.side.between).map((s) => s.side.id)).size;
  if (turns) comment(words.steps, { n: turns });
  p.zero();
  p.begin();

  let looked = false; // whether the person has seen the table turned to a level side
  let loaded: number | null = null;
  for (const { side, path, tool: toolNumber } of plan.sides) {
    const tool = tools.find((t) => t.number === toolNumber)!;
    if (loaded !== toolNumber) {
      if (loaded !== null) p.pullBack();
      p.load(tool);
      loaded = toolNumber;
    }
    comment(words.side, { side: side.name });
    p.pullBack();
    p.turnTable(side);
    // a small step from a side that was right is right too, and a stop at each would take all day
    if (!side.between || !looked) {
      if (side.between) p.message(words.checkTurn, { side: side.name });
      else p.message(words.check, { side: side.name.toLowerCase() });
      p.pause();
    }
    looked ||= side.pose[8] === 0;
    p.spindleOn(tool.cutting.spindle);
    p.useOffsets(tool);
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
        const line = moveLine(item.kind, at, last, code, feed, tool.cutting);
        if (!line) continue;
        out.push(line.text);
        ({ code, feed } = line);
      }
      last = at;
    }
  }
  return p.finish();
}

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
    out.push(`G0 X${number(0)} Y${number(0)}`, `Z${number(z + approach)}`, `G1 Z${number(z)} F${feed.toFixed(0)}`);
    p.message(words.test.look, { number: tool.number, height: short(height) });
    p.pause();
    p.pullBack();
  }
  return p.finish();
}

type Spot = { x: string; y: string; z: string };
/** Only what changed since the last line. */
function moveLine(kind: Move['kind'], at: Spot, last: Spot, code: string, feed: number, cutting: GcodeTool['cutting']) {
  const words = (['x', 'y', 'z'] as const).filter((a) => at[a] !== last[a]).map((a) => a.toUpperCase() + at[a]);
  if (!words.length) return null;
  const nextCode = kind === 'rapid' ? 'G0' : 'G1';
  const nextFeed = kind === 'rapid' ? feed : kind === 'plunge' ? cutting.plunge : cutting.feed;
  if (nextCode !== code) words.unshift(nextCode);
  if (nextFeed !== feed) words.push(`F${nextFeed.toFixed(0)}`);
  return { text: words.join(' '), code: nextCode, feed: nextFeed };
}
