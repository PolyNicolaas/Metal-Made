import type { Mill } from '@metal-made/catalog';
import { turnBox, type Box, type Move, type Plan, type Side } from '@metal-made/toolpath';
import { writeAround } from './around';
import type { Piece } from './pieces';
import rules from './rules.json';
import type { GcodeJob, GcodeTool } from './types';
import words from './words.json';
import { fill, short, startProgram, toolWords, type Writer } from './writer';

/** With a stop for the person at every tool change and turn of the table. */
export function writeProgram(plan: Plan, job: GcodeJob, sides: Piece[], part?: FileNumber): string {
  if (!plan.usable) throw new Error('A plan with problems must not become gcode');
  const tools = job.tools.filter((t) => sides.some((s) => s.tool === t.number));
  const p = startProgram(job);
  p.open();
  describe(p, plan, job, sides, tools, part);
  p.zero();
  p.begin();
  // both programs count on the same measurements, so the way the blank goes in matters as much as the tool
  if (job.half && !(part && part.file > 1)) {
    p.message(words[job.half].fit, {});
    p.pause();
  }

  let looked = false; // whether the person has seen the table turned to a level side
  let loaded: number | null = null;
  for (const piece of sides) {
    const tool = tools.find((t) => t.number === piece.tool)!;
    const first = loaded !== tool.number; // the person has not seen this tool come down yet
    if (first) {
      if (loaded !== null) p.pullBack();
      p.load(tool);
      loaded = tool.number;
    }
    writeSide(p, plan, job, piece, tool, { first, looked });
    looked ||= piece.side.pose[8] === 0;
  }
  if (plan.around) writeAround(p, plan.around, tools.find((t) => t.number === plan.around!.tool)!, job.mill);
  return p.finish();
}

/** Which of several files this is. */
interface FileNumber {
  file: number;
  files: number;
}

/** What the person should know before running the program, in comments at its top. */
function describe({ comment }: Writer, plan: Plan, job: GcodeJob, sides: Piece[], tools: GcodeTool[], part?: FileNumber): void {
  const { mill, stock } = job;
  comment(words.title, { part: job.part, mill: mill.name });
  if (part) comment(part.file > 1 ? words.nextFile : words.firstFile, { ...part, before: part.file - 1 });
  if (job.half) comment(words[job.half].title);
  if (job.practice) comment(words.practice);
  comment(words.untested);
  if (job.beta) comment(words.beta, { material: job.materialName });
  if (job.guesses) comment(words.guesses, { n: job.guesses });
  const [w, d, h] = stock.size.map(short) as [string, string, string];
  if (plan.bar) comment(words.bar, { x: w, z: h, material: job.materialName });
  else comment(words.stock, { x: w, y: d, z: h, material: job.materialName });
  comment(plan.bar ? words.barTop : words.heights, { underside: short(stock.top - stock.size[2]), top: short(stock.top) });
  if (mill.turning.length) comment(words.rotation, { offset: short(job.tableOffset) });
  comment(words.centre, { x: short(stock.centre[0]), y: short(stock.centre[1]) });
  for (const tool of tools) comment(words.tool, toolWords(tool));
  if (job.practice) return;
  if (plan.post) {
    const [x0, y0, z0, x1, y1] = plan.post.box;
    comment(plan.post.round ? words.roundPost : words.post, { x: short(x1 - x0), y: short(y1 - y0), z: short(plan.part[2] - z0) });
  }
  const count = (which: (side: Side) => boolean | undefined) => new Set(sides.filter((s) => which(s.side)).map((s) => s.side.id)).size;
  const [turns, tilts] = [count((s) => s.between), count((s) => s.angled)];
  if (turns) comment(words.steps, { n: turns });
  if (tilts) comment(words.angled, { n: tilts });
  if (plan.around) comment(words.around.caution);
}

/** Turns the table to one side and cuts it. `first` is for a tool that just went in, and `looked` says that the person saw a level side before. */
function writeSide(p: Writer, plan: Plan, job: GcodeJob, { side: turned, path, goesOn }: Piece, tool: GcodeTool, { first, looked }: { first: boolean; looked: boolean }): void {
  const { comment, out } = p;
  const side = job.half === 'under' ? { ...turned, name: words.under.side } : turned;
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
  if (!slow) p.spindleOn(tool.cutting.spindle);
  p.useOffsets(tool);
  if (slow) p.checkPosition(tool, side);
  let last: Spot | null = null;
  let mode: Mode = { code: 'G0', feed: 0 };
  for (const item of path) {
    if (item.kind === 'stage') {
      comment(words.stages[item.stage]);
      continue;
    }
    const at = { x: p.number(item.x), y: p.number(item.y), z: p.number(item.z) };
    if (last) {
      const line = moveLine(item.kind, at, last, mode, tool.cutting);
      if (!line) continue;
      out.push(line.text);
      mode = line;
    } else if (slow) mode = approachSlowly(p, plan, job, { side, goesOn }, tool, item, at);
    else out.push(`G0 X${at.x} Y${at.y}`, `Z${at.z}`); // over the start first, then down
    last = at;
  }
}

/** Brings the tool down slowly and stops. A wrong length or a blank in another place shows here, before anything moves fast near it. */
function approachSlowly(p: Writer, plan: Plan, { mill }: GcodeJob, { side, goesOn }: { side: Side; goesOn: boolean | undefined }, tool: GcodeTool, start: Move, at: Spot): Mode {
  const blank = turnBox(side.pose, plan.stock);
  const corner = side.between || side.angled || goesOn ? null : cornerToSee(blank, plan.bar, side, start, mill);
  const over = corner ? { x: p.number(corner[0]), y: p.number(corner[1]) } : at;
  const feed = rules.firstApproachFeed;
  p.out.push(`G0 X${over.x} Y${over.y}`, `G1 Z${at.z} F${feed}`);
  p.message(corner ? (plan.bar ? words.aboveBar : words.above) : side.angled ? words.aboveAngled : words.aboveTurned, { number: tool.number, height: short(start.z - blank[5]), side: side.name.toLowerCase() });
  p.pause();
  p.spindleOn(tool.cutting.spindle);
  if (!corner) return { code: 'G1', feed };
  p.out.push(`G0 X${at.x} Y${at.y}`);
  return { code: 'G0', feed };
}

/** The corner of the blank, or the middle of an edge of a bar, where the person can best see if the tool is in the right place, or null when the mill can't get there. */
function cornerToSee([x0, y0, , x1, y1]: Box, bar: boolean, { pose }: Side, start: { x: number; y: number }, { travel, centre }: Mill): [number, number] | null {
  // as far from the table as it gets, then as near to the start
  const rank = ([x, y]: [number, number]) => [pose[2]! * x + pose[5]! * y, -Math.hypot(x - start.x, y - start.y)] as const;
  const within = (v: number, { min, max }: { min: number; max: number }) => v >= min && v <= max;
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  let spots: [number, number][] = bar ? [[x0, my], [x1, my], [mx, y0], [mx, y1]] : [[x0, y0], [x0, y1], [x1, y0], [x1, y1]];
  // from beside a bar, only its free end has an edge to look along
  if (bar && Math.hypot(pose[2]!, pose[5]!) > 0.5) spots = [spots.reduce((a, b) => (rank(b)[0] > rank(a)[0] ? b : a))];
  const corners = spots.filter(([x, y]) => within(x + centre.x.value, travel.x) && within(y + centre.y.value, travel.y));
  corners.sort((a, b) => {
    const [p, q] = [rank(a), rank(b)];
    return Math.abs(q[0] - p[0]) > 1e-6 ? q[0] - p[0] : q[1] - p[1];
  });
  return corners[0] ?? null;
}

type Spot = { x: string; y: string; z: string };
/** What the controller remembers from the last line. */
interface Mode {
  code: 'G0' | 'G1';
  feed: number;
}
/** Only what changed since the last line. */
function moveLine(kind: Move['kind'], at: Spot, last: Spot, { code, feed }: Mode, cutting: GcodeTool['cutting']): (Mode & { text: string }) | null {
  const words = (['x', 'y', 'z'] as const).filter((a) => at[a] !== last[a]).map((a) => a.toUpperCase() + at[a]);
  if (!words.length) return null;
  const nextCode = kind === 'rapid' ? 'G0' : 'G1';
  const nextFeed = kind === 'rapid' ? feed : kind === 'plunge' ? cutting.plunge : kind === 'link' ? (cutting.link ?? cutting.feed) : cutting.feed;
  if (nextCode !== code) words.unshift(nextCode);
  if (nextFeed !== feed) words.push(`F${nextFeed.toFixed(0)}`);
  return { text: words.join(' '), code: nextCode, feed: nextFeed };
}
