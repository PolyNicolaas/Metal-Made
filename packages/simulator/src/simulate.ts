import { boxOf, gridFor } from '@metal-made/toolpath';
import { Blank } from './blank';
import { Flex } from './flex';
import { judge } from './judge';
import { Log } from './log';
import { Mover, type Axes } from './mover';
import { turnedOver } from './over';
import { linesOf, readLine } from './read-line';
import { UnreadableSum } from './sums';
import { inUpright } from './solids';
import type { Simulation, SimulatorInput } from './types';

/** What this reader understands. A code must also be one that the mill knows. */
const KNOWN_G = new Set([0, 1, 4, 17, 20, 21, 40, 43, 49, 53, 54, 55, 56, 57, 58, 59, 61, 64, 90, 93, 94]);
const KNOWN_M = new Set([0, 1, 2, 3, 5, 6, 30]);
const MM_PER_INCH = 25.4;
const FIRST_POSITION = 5420; // where LinuxCNC keeps X, followed by the other axes in order
const TRAVEL_SLACK = 0.006;
const FEED_SLACK = 0.5;
const STRAIGHT = ['x', 'y', 'z'] as const;
const TURNING_LETTERS = ['A', 'B', 'C', 'U', 'V', 'W'];

/** What a controller remembers from line to line, as it is when a program starts. */
const fresh = () => ({
  cutting: false,
  inverse: false,
  feed: 0,
  speed: 0,
  unit: null as number | null,
  /** Number of the tool whose length is applied. */
  lengthOf: null as number | null,
  /** The tool that the next change loads. */
  next: null as number | null,
  ended: false,
});

/**
 * Runs finished gcode on a simple copy of the mill. It reads only the text of the program and knows
 * nothing of the plan behind it, so a mistake in planning or writing shows up here.
 * The work offset is taken as the mill's centre, as the program asks for.
 */
export function simulate(gcode: string | readonly string[], input: SimulatorInput): Simulation {
  const { mill, tools, stock } = input;
  const { turning, controller, spindle } = mill;
  // as fine as the part needs, however much of the blank is below it
  const cell = gridFor([stock[3] - stock[0], stock[4] - stock[1], stock[5] - boxOf(input.part)[2]]);
  const log = new Log();
  const blank = new Blank(mill, stock, cell, input.bar);
  const flex = new Flex(input, blank, input.before ? turnedOver(input.before, stock) : [], (x, y, z) => inUpright(stock, input.bar, x, y, z), log);
  const mover = new Mover(input, blank, cell, log, flex);

  const known = new Set(controller.codes);
  const letters = turning.map((t) => t.letter);
  const strangers = TURNING_LETTERS.filter((l) => !letters.includes(l));
  const centre = { x: mill.centre.x.value, y: mill.centre.y.value };
  const maxFeed = mill.maxFeed.value;

  // what a program can change. The mill keeps the last three when the next file starts
  let mode = fresh();
  let spinning = false;
  let loaded: number | null = null;
  let waited = true; // for the person to change the tool

  const offsetOf = (number: number | null) => tools.find((t) => t.number === number)?.offset ?? 0;
  /** From where a program counts, to where the axes of the machine stand. */
  const originOf = (axis: (typeof STRAIGHT)[number]) => (axis === 'z' ? offsetOf(mode.lengthOf) : centre[axis]);

  /** What a program can ask the controller: where it stands, in the program's own units and with every offset counted. */
  const parameter = (number: number): number => {
    const axis = number - FIRST_POSITION;
    const straight = STRAIGHT[axis];
    if (straight) return (mover.at[straight] - originOf(straight)) / (mode.unit ?? 1);
    const turned = letters.indexOf(TURNING_LETTERS[axis - STRAIGHT.length] ?? '');
    if (turned < 0) throw new UnreadableSum();
    return mover.at.angles[turned]!;
  };
  const changeTool = () => {
    if (mode.next === null) log.report('problem', 'change-without-number');
    else loaded = mode.next;
    if (spinning) log.report('problem', 'change-while-turning');
    waited = false;
    if (!mover.change(loaded)) log.report('problem', 'change-too-low');
  };
  const startSpindle = () => {
    spinning = true;
    if (mode.speed < spindle.min || mode.speed > spindle.max) log.report('problem', 'spindle-speed', { value: mode.speed });
    if (!tools.some((t) => t.number === loaded)) log.report('problem', 'wrong-tool');
    if (!waited) log.report('problem', 'change-without-pause');
  };
  const checkTravel = (to: Axes) => {
    const within = (letter: string, v: number, { min, max }: { min: number; max: number }) => {
      if (Math.max(min - v, v - max) > TRAVEL_SLACK) log.report('problem', 'past-travel', { detail: letter });
    };
    for (const k of STRAIGHT) within(k.toUpperCase(), to[k], mill.travel[k]);
    turning.forEach((t, i) => within(t.letter, to.angles[i]!, t));
  };
  /** Moves the axes that a line names. With `machine` it counts from the machine's own zero. */
  const move = (values: Partial<Record<string, number>>, machine: boolean) => {
    const moved = STRAIGHT.filter((k) => values[k.toUpperCase()] !== undefined);
    if (!moved.length && !letters.some((l) => values[l] !== undefined)) return;
    if (mode.unit === null) {
      log.report('problem', 'no-units');
      mode.unit = 1;
    }
    const to = { ...mover.at };
    for (const k of moved) to[k] = values[k.toUpperCase()]! * mode.unit + (machine ? 0 : originOf(k));
    to.angles = mover.at.angles.map((v, i) => values[letters[i]!] ?? v);
    // the length of the tool before stays in force until the next G43
    if (!machine && (mode.lengthOf === null || mode.lengthOf !== loaded) && values.Z !== undefined) log.report('problem', 'no-tool-length');
    checkTravel(to);
    const { cutting, inverse, feed, speed } = mode;
    if (cutting && !((inverse ? values.F : feed)! > 0)) log.report('problem', 'no-feed');
    if (cutting && !inverse && feed > maxFeed + FEED_SLACK) log.report('problem', 'feed-too-fast', { value: feed });
    mover.go(to, { cutting, inverse, feed, speed, spinning });
  };

  // every file is a program of its own, and the mill forgets its settings in between
  for (const { raw, starts } of linesOf(gcode)) {
    log.line++;
    if (starts) {
      if (!mode.ended) log.report('warning', 'no-end');
      if (spinning) log.report('problem', 'change-while-turning');
      mode = fresh();
    }
    if (mode.ended) continue;
    if (raw.length > controller.maxLineLength.value) log.report('problem', 'line-too-long');
    const line = readLine(raw, parameter);
    if (!line) {
      log.report('problem', 'unreadable-line');
      continue;
    }
    const { g, m, values } = line;
    for (const c of g) if (!KNOWN_G.has(c) || !known.has(`G${c}`)) log.report('problem', 'unknown-code', { detail: `G${c}` });
    for (const c of m) if (!KNOWN_M.has(c) || !known.has(`M${c}`)) log.report('problem', 'unknown-code', { detail: `M${c}` });
    for (const l of strangers) if (values[l] !== undefined) log.report('problem', 'unknown-code', { detail: l });
    if (g.includes(20)) mode.unit = MM_PER_INCH;
    if (g.includes(21)) mode.unit = 1;
    if (g.includes(0)) mode.cutting = false;
    if (g.includes(1)) mode.cutting = true;
    if (g.includes(94)) [mode.inverse, mode.feed] = [false, 0];
    if (g.includes(93)) mode.inverse = true;
    if (g.includes(49)) mode.lengthOf = null;
    if (values.F !== undefined) mode.feed = values.F * (mode.inverse ? 1 : (mode.unit ?? 1));
    if (values.S !== undefined) mode.speed = values.S;
    if (values.T !== undefined) mode.next = values.T;
    if (m.includes(6)) changeTool();
    if (m.includes(3)) startSpindle();
    if (m.includes(5)) spinning = false;
    if (g.includes(43)) {
      mode.lengthOf = values.H ?? loaded;
      if (mode.lengthOf !== loaded) log.report('problem', 'wrong-tool');
    }
    if (g.includes(4)) {
      // a controller refuses to wait for less than nothing, which is how a program can make it stop
      if (values.P === undefined || values.P < 0) {
        log.report('problem', 'stops-itself');
        mode.ended = true;
      } else log.time += values.P / (controller.waitsIn === 'seconds' ? 1 : 1000);
      continue;
    }
    if (m.includes(0) || m.includes(1)) {
      mover.record('pause');
      waited = true;
      if (spinning) log.report('warning', 'pause-while-turning');
    }
    move(values, g.includes(53));
    if (m.includes(2) || m.includes(30)) mode.ended = true;
  }
  if (!mode.ended) log.report('warning', 'no-end');

  flex.look();
  log.line = 0;
  const { comparison, bend } = judge(input, blank, flex, cell, log);
  return {
    steps: mover.steps,
    views: blank.views.map(({ pose, box }) => ({ pose, box })),
    cell,
    seconds: log.time,
    issues: log.all(),
    load: mover.load.hardest,
    widest: mover.widest,
    comparison,
    bend,
    weakest: input.checksThin === false ? null : flex.part,
    left: blank.views.filter((v) => v.cut).map(({ pose, heights, fine, box }) => ({ pose, heights, fine, box })),
  };
}
