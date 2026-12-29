import type { Mill } from '@metal-made/catalog';
import { turnBox, type AroundPlan, type Box, type Move, type PathItem, type Plan, type Side } from '@metal-made/toolpath';
import rules from './rules.json';
import words from './words.json';

export interface GcodeTool {
  number: number;
  name: string;
  stickOut: number;
  /** The length offset that the mill must have for it. */
  offset: number;
  /** `link` is for going back over cleared ground. */
  cutting: { spindle: number; feed: number; plunge: number; link?: number };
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
  /** Whether nobody has cut this material with these paths yet. */
  beta?: boolean;
  /** Which of two programs this is, when the part is also cut from below. The blank is turned over between them. */
  half?: 'under' | 'turned';
}

const CUT_OFF = '...';
const COMMENT_DECIMALS = 3;
const PER_MINUTE_DECIMALS = 3;
const SECONDS_PER_MINUTE = 60;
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
  const { program, toolChange, maxLineLength } = mill.controller;
  const number = (v: number) => decimal(v, program.decimals);
  const out: string[] = [];
  const add = (lines: string[], values: Record<string, string | number> = {}) => out.push(...lines.map((l) => fill(l, values)));
  /** Words for the person, cut off where the controller would refuse the line. The name of a part can be that long. */
  const say = (template: string, place: string, words: string) => {
    const room = maxLineLength.value - fill(template, { [place]: '' }).length;
    const own = plain(words);
    out.push(fill(template, { [place]: own.length > room ? own.slice(0, room - CUT_OFF.length) + CUT_OFF : own }));
  };
  const comment = (text: string, values: Record<string, string | number> = {}) => say(program.comment, 'comment', fill(text, values));
  const message = (text: string, values: Record<string, string | number>) => say(program.message, 'message', fill(text, values));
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
    /** Call it pulled back, with the table turned and the offsets of the tool in use. */
    checkPosition(tool: GcodeTool, { angles }: Side) {
      if (!program.checkPosition.length) return;
      message(words.checkPosition, { number: tool.number });
      const turned = Object.fromEntries(mill.turning.map(({ letter }, i) => [letter, number(angles[i]!)]));
      add(program.checkPosition, {
        slack: rules.positionSlack,
        X: number(x.value - mill.centre.x.value),
        Y: number(y.value - mill.centre.y.value),
        Z: number(z.value - tool.offset),
        ...turned,
      });
    },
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
    /** Lets the cuts turn the table until it is called again to end it. */
    turnWhileCutting: (on: boolean) => add(program.turnWhileCutting![on ? 'start' : 'end']),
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

/** The corner of the blank where the person can best see if the tool is in the right place, or null when the mill can't get there. */
function cornerToSee([x0, y0, , x1, y1]: Box, { pose }: Side, start: { x: number; y: number }, { travel, centre }: Mill): [number, number] | null {
  // as far from the table as it gets, then as near to the start
  const rank = ([x, y]: [number, number]) => [pose[2]! * x + pose[5]! * y, -Math.hypot(x - start.x, y - start.y)] as const;
  const within = (v: number, { min, max }: { min: number; max: number }) => v >= min && v <= max;
  const corners = ([[x0, y0], [x0, y1], [x1, y0], [x1, y1]] as [number, number][]).filter(([x, y]) => within(x + centre.x.value, travel.x) && within(y + centre.y.value, travel.y));
  corners.sort((a, b) => {
    const [p, q] = [rank(a), rank(b)];
    return Math.abs(q[0] - p[0]) > 1e-6 ? q[0] - p[0] : q[1] - p[1];
  });
  return corners[0] ?? null;
}

/** A plan in pieces that each start and end with the tool clear of the blank. */
function inPieces(sides: Plan['sides'], count: number): Piece[][] {
  const isMove = (item: PathItem): item is Move => item.kind !== 'stage';
  const total = sides.reduce((n, s) => n + s.path.length, 0);
  const pieces: Piece[][] = [[]];
  let gone = 0;
  for (const side of sides) {
    const clear = side.path.reduce((top, item) => (isMove(item) ? Math.max(top, item.z) : top), -Infinity);
    let from = 0;
    let stage: PathItem | null = null;
    const take = (to: number, open: PathItem | null) => {
      const path = side.path.slice(from, to);
      if (path.some(isMove)) pieces.at(-1)!.push({ ...side, path: open ? [open, ...path] : path, goesOn: from > 0 });
    };
    let open: PathItem | null = null;
    side.path.forEach((item, i) => {
      const last = side.path[i - 1];
      // the tool is up, and this move takes it to where it comes down next
      if (gone >= (total * pieces.length) / count && item.kind === 'rapid' && item.z >= clear && (!last || (isMove(last) && last.z >= clear))) {
        take(i, open);
        [from, open] = [i, stage];
        pieces.push([]);
      }
      if (item.kind === 'stage') stage = item;
      gone++;
    });
    take(side.path.length, open);
  }
  return pieces.filter((piece) => piece.length);
}
/** `goesOn` says that a file before this one cut part of the same side. */
type Piece = Plan['sides'][number] & { goesOn?: boolean };

/**
 * Writes a plan as gcode, in as many files as the mill needs to accept their size. They run one after the other with the
 * blank left where it is, and each one checks the setup again.
 */
export function writeFiles(plan: Plan, job: GcodeJob): string[] {
  const most = job.mill.controller.maxFileSize.value;
  const whole = writeProgram(plan, job, plan.sides);
  for (let count = Math.ceil(whole.length / (most * FILL)); whole.length > most && count <= MOST_FILES; count++) {
    const pieces = inPieces(plan.sides, count);
    const files = pieces.map((sides, i) => writeProgram(i + 1 < pieces.length ? { ...plan, around: null } : plan, job, sides, { file: i + 1, files: pieces.length }));
    if (files.every((f) => f.length <= most)) return files;
  }
  return [whole];
}
const FILL = 0.95;
const MOST_FILES = 60;

/** Writes a plan as one program, whatever its size. */
export const writeGcode = (plan: Plan, job: GcodeJob): string => writeProgram(plan, job, plan.sides);

/** With a stop for the person at every tool change and turn of the table. */
function writeProgram(plan: Plan, job: GcodeJob, sides: Piece[], part?: { file: number; files: number }): string {
  if (!plan.usable) throw new Error('A plan with problems must not become gcode');
  const { mill, stock } = job;
  const tools = job.tools.filter((t) => sides.some((s) => s.tool === t.number));
  const p = startProgram(job);
  const { out, number, comment } = p;

  p.open();
  comment(words.title, { part: job.part, mill: mill.name });
  if (part) comment(part.file > 1 ? words.nextFile : words.firstFile, { ...part, before: part.file - 1 });
  if (job.half) comment(words[job.half].title);
  comment(words.untested);
  if (job.beta) comment(words.beta, { material: job.materialName });
  if (job.guesses) comment(words.guesses, { n: job.guesses });
  const [w, d, h] = stock.size.map(short) as [string, string, string];
  comment(words.stock, { x: w, y: d, z: h, material: job.materialName });
  comment(words.heights, { underside: short(stock.top - stock.size[2]), top: short(stock.top) });
  if (mill.turning.length) comment(words.rotation, { offset: short(job.tableOffset) });
  comment(words.centre, { x: short(stock.centre[0]), y: short(stock.centre[1]) });
  for (const tool of tools) comment(words.tool, toolWords(tool));
  if (plan.post) {
    const [x0, y0, z0, x1, y1] = plan.post.box;
    comment(plan.post.round ? words.roundPost : words.post, { x: short(x1 - x0), y: short(y1 - y0), z: short(plan.part[2] - z0) });
  }
  const turns = new Set(sides.filter((s) => s.side.between).map((s) => s.side.id)).size;
  if (turns) comment(words.steps, { n: turns });
  const tilts = new Set(sides.filter((s) => s.side.angled).map((s) => s.side.id)).size;
  if (tilts) comment(words.angled, { n: tilts });
  if (plan.around) comment(words.around.caution);
  p.zero();
  p.begin();
  // both programs count on the same measurements, so the way the blank goes in matters as much as the tool
  if (job.half && !(part && part.file > 1)) {
    p.message(words[job.half].fit, {});
    p.pause();
  }

  let looked = false; // whether the person has seen the table turned to a level side
  let loaded: number | null = null;
  for (const { side: turned, path, tool: toolNumber, goesOn } of sides) {
    const side = job.half === 'under' ? { ...turned, name: words.under.side } : turned;
    const tool = tools.find((t) => t.number === toolNumber)!;
    const first = loaded !== toolNumber; // the person has not seen this tool come down yet
    if (first) {
      if (loaded !== null) p.pullBack();
      p.load(tool);
      loaded = toolNumber;
    }
    // at an angle the holder comes nearer to the vise, so the person sees every tool come down on every such side
    const slow = first || side.angled === true;
    comment(words.side, { side: side.name });
    p.pullBack();
    p.turnTable(side);
    // a small step from a side that was right is right too, and a stop at each would take all day
    if (!side.between || !looked || first) {
      const check = side.angled ? fill(words.checkAngled, { side: side.name }) : side.between ? fill(words.checkTurn, { side: side.name }) : fill(words.check, { side: side.name.toLowerCase() });
      p.message(slow ? words.slowly : '{check}', { check, number: tool.number });
      p.pause();
    }
    looked ||= side.pose[8] === 0;
    if (!slow) p.spindleOn(tool.cutting.spindle);
    p.useOffsets(tool);
    if (slow) p.checkPosition(tool, side);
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
        if (slow) {
          // a wrong length or a blank in another place shows here, before anything moves fast near it
          const corner = side.between || side.angled || goesOn ? null : cornerToSee(turnBox(side.pose, plan.stock), side, item, mill);
          const over = corner ? { x: number(corner[0]), y: number(corner[1]) } : at;
          feed = rules.firstApproachFeed;
          out.push(`G0 X${over.x} Y${over.y}`, `G1 Z${at.z} F${feed}`);
          p.message(corner ? words.above : side.angled ? words.aboveAngled : words.aboveTurned, { number: tool.number, height: short(item.z - turnBox(side.pose, plan.stock)[5]), side: side.name.toLowerCase() });
          p.pause();
          p.spindleOn(tool.cutting.spindle);
          if (corner) out.push(`G0 X${at.x} Y${at.y}`);
          code = corner ? 'G0' : 'G1';
        } else {
          // over the start first, then down
          out.push(`G0 X${at.x} Y${at.y}`, `Z${at.z}`);
          code = 'G0';
        }
      } else {
        const line = moveLine(item.kind, at, last, code, feed, tool.cutting);
        if (!line) continue;
        out.push(line.text);
        ({ code, feed } = line);
      }
      last = at;
    }
  }
  if (plan.around) writeAround(p, plan.around, tools.find((t) => t.number === plan.around!.tool)!, mill);
  return p.finish();
}

/** The last pass, where the table turns as the tool cuts. The tool of the last side is still in the spindle. */
function writeAround(p: ReturnType<typeof startProgram>, { side, axis, to, spindle, path }: AroundPlan, tool: GcodeTool, mill: Mill): void {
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

type Spot = { x: string; y: string; z: string };
/** Only what changed since the last line. */
function moveLine(kind: Move['kind'], at: Spot, last: Spot, code: string, feed: number, cutting: GcodeTool['cutting']) {
  const words = (['x', 'y', 'z'] as const).filter((a) => at[a] !== last[a]).map((a) => a.toUpperCase() + at[a]);
  if (!words.length) return null;
  const nextCode = kind === 'rapid' ? 'G0' : 'G1';
  const nextFeed = kind === 'rapid' ? feed : kind === 'plunge' ? cutting.plunge : kind === 'link' ? (cutting.link ?? cutting.feed) : cutting.feed;
  if (nextCode !== code) words.unshift(nextCode);
  if (nextFeed !== feed) words.push(`F${nextFeed.toFixed(0)}`);
  return { text: words.join(' '), code: nextCode, feed: nextFeed };
}
