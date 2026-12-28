import { apply, gridFor, HeightMap, move, partTops, type Box, type Point } from '@metal-made/toolpath';
import { Collider, type Pose } from './collide';
import { compare } from './compare';
import { poseOf } from './pose';
import { cornersOf, inBox } from './solids';
import type { Issue, Simulation, SimulatorInput, Step, View } from './types';

const KNOWN_G = new Set([0, 1, 4, 17, 20, 21, 40, 43, 49, 53, 54, 55, 56, 57, 58, 59, 61, 64, 90, 94]);
const KNOWN_M = new Set([0, 1, 2, 3, 5, 6, 30]);
const MM_PER_INCH = 25.4;
const TRAVEL_SLACK = 0.006;
const FACET_SLACK = 0.02;
const MAX_GOUGE = 0.06;
const TURN_STEP = 2; // degrees
const FEED_STEP = 1.5;
const RAPID_STEP = 0.75;
const MAX_LOAD = 1.3; // the grid makes a full-width cut look up to a tenth heavier than it is
const MAX_LEFT = 0.5;

interface Axes {
  x: number;
  y: number;
  z: number;
  a: number;
  b: number;
}
const AXES = ['x', 'y', 'z', 'a', 'b'] as const;
const WORD = /([A-Z])([-+]?(?:\d+\.?\d*|\.\d+))/g;

interface Line {
  g: number[];
  m: number[];
  values: Partial<Record<string, number>>;
}
/** The words of one line, or null when some of it makes no sense. Comments are dropped. */
function readLine(raw: string): Line | null {
  const code = raw
    .replace(/\([^)]*\)/g, '')
    .replace(/;.*/, '')
    .replace(/\s+/g, '')
    .toUpperCase();
  const line: Line = { g: [], m: [], values: {} };
  if (code === '%') return line;
  const words = [...code.matchAll(WORD)];
  if (words.map((w) => w[0]).join('') !== code) return null;
  for (const [, letter, number] of words) {
    if (letter === 'G') line.g.push(Number(number));
    else if (letter === 'M') line.m.push(Number(number));
    else line.values[letter!] = Number(number);
  }
  return line;
}

/**
 * Runs finished gcode on a simple copy of the mill. It reads only the text of the program and knows
 * nothing of the plan behind it, so a mistake in planning or writing shows up here.
 * Work offsets are taken as zero, as the program asks for.
 */
export function simulate(gcode: string, input: SimulatorInput): Simulation {
  const { mill, tools, stock } = input;
  const cell = gridFor([stock[3] - stock[0], stock[4] - stock[1], stock[5] - stock[2]]);
  const limits = { x: mill.travel.x, y: mill.travel.y, z: mill.travel.z, a: mill.tilt, b: mill.turn };
  const maxFeed = mill.maxFeed.value;
  const steps: Step[] = [];
  const views: (View & { id: string; at: Pose; box: Box; slack: HeightMap; cut: boolean })[] = [];
  const colliders = tools.map((tool) => new Collider(input, tool, views, cell));
  const issues = new Map<string, Issue>();

  let time = 0;
  let lineNumber = 0;
  const report = (level: Issue['level'], code: Issue['code'], more: Partial<Issue> = {}, when = time) => {
    const key = [code, more.moving, more.obstacle, more.detail].join('|');
    const seen = issues.get(key);
    if (seen) seen.count++;
    else issues.set(key, { level, code, line: lineNumber, time: when, count: 1, ...more });
  };

  const viewAt = (tilt: number, turn: number): number => {
    const id = `${tilt}|${turn}`;
    const known = views.findIndex((v) => v.id === id);
    if (known >= 0) return known;
    const pose = poseOf(tilt, turn);
    const box: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const c of cornersOf(stock)) {
      const [x, y, z] = [0, 3, 6].map((r) => pose[r]! * c[0] + pose[r + 1]! * c[1] + pose[r + 2]! * c[2]) as Point;
      [x, y, z].forEach((v, k) => {
        box[k] = Math.min(box[k]!, v);
        box[k + 3] = Math.max(box[k + 3]!, v);
      });
    }
    return views.push({ id, pose, box, at: colliders[0]!.poseFor(pose, tilt), heights: new HeightMap(box, cell), slack: new HeightMap(box, cell), cut: false }) - 1;
  };

  // what the controller remembers from line to line
  let at: Axes = { x: 0, y: 0, z: 0, a: 0, b: 0 };
  let view = viewAt(0, 0);
  let cutting = false; // G1 rather than G0
  let unit: number | null = null;
  let lengthOf: number | null = null; // tool whose length is applied
  let feed = 0;
  let speed = 0;
  let spinning = false;
  let loaded: number | null = null;
  let next: number | null = null;
  let ended = false;
  let using = 0; // which of the job's tools is in the spindle
  let waited = true; // for the person to change the tool

  // how hard the tool works, over stretches as long as the tool is wide
  const load = { share: 0, time: 0 };
  let stretch = { volume: 0, length: 0, seconds: 0 };
  /** Stock a cut really takes away. What other sides already took from under it doesn't count. */
  const taken = (own: (typeof views)[number]) => {
    let volume = 0;
    const count = (k: number, from: number, to: number) => {
      const [x, y] = own.heights.middleOf(k);
      for (let z = to + cell / 2; z < from; z += cell) {
        const p = apply(own.at.back, x, y, z);
        if (!inBox(stock, ...p)) continue;
        const stands = views.every((v) => {
          if (v === own || !v.cut) return true;
          const q = apply(v.pose, ...p);
          return v.heights.at(q[0], q[1]) > q[2];
        });
        if (stands) volume += cell ** 3;
      }
    };
    return { count, volume: () => volume };
  };
  const work = (volume: number, length: number, seconds: number) => {
    stretch = { volume: stretch.volume + volume, length: stretch.length + length, seconds: stretch.seconds + seconds };
    const { diameter, advised } = tools[using]!;
    if (stretch.length < diameter) return;
    const share = ((stretch.volume / stretch.seconds) * 60) / (diameter * advised.depthPerPass * advised.feed);
    if (share > load.share) Object.assign(load, { share, time });
    if (share > MAX_LOAD) report('warning', 'overloaded', { value: share });
    stretch = { volume: 0, length: 0, seconds: 0 };
  };

  const offsetOf = (number: number | null) => tools.find((t) => t.number === number)?.offset ?? 0;
  const tipOf = (p: Axes): Point => [p.x, p.y, p.z - tools[using]!.offset];
  const record = (kind: Step['kind']) => steps.push({ time, kind, line: lineNumber, tip: tipOf(at), tilt: at.a, turn: at.b, tool: using, view });

  const meets = (collider: Collider, pose: Pose, tip: Point) => {
    let found = collider.tipInStock(pose, tip);
    collider.contacts(pose, tip, () => (found = true));
    return found;
  };
  /** What the tool in the spindle runs into. */
  const feel = (pose: Pose, tip: Point, kind: 'turn' | 'rapid' | 'feed', when: number) => {
    const collider = colliders[using]!;
    collider.contacts(pose, tip, (moving, obstacle) => {
      const guessed = obstacle === 'vise' && input.vise.guessed;
      report(guessed ? 'warning' : 'problem', guessed ? 'hits-guessed-vise' : 'hits', { moving, obstacle }, when);
    });
    if (kind === 'feed' && spinning) return;
    if (!collider.isClear(pose, tip) && collider.tipInStock(pose, tip))
      report('problem', kind === 'feed' ? 'cuts-with-spindle-off' : kind === 'turn' ? 'turns-inside-stock' : 'rapid-through-stock', {}, when);
  };

  const go = (to: Axes) => {
    const collider = colliders[using]!;
    const radius = tools[using]!.diameter / 2;
    const from = at;
    const a = tipOf(from);
    const b = tipOf(to);
    const between = (f: number): Point => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const angle = Math.max(Math.abs(to.a - from.a), Math.abs(to.b - from.b));
    const kind = angle > 0 ? 'turn' : cutting ? 'feed' : 'rapid';
    const rate = kind === 'feed' ? Math.max(1, Math.min(feed, maxFeed)) : maxFeed;
    const seconds = Math.max((distance / rate) * 60, angle / mill.maxTurnRate.value);
    at = to;
    time += seconds;
    if (kind === 'turn') {
      const n = Math.ceil(angle / TURN_STEP);
      for (let i = 1; i <= n; i++) {
        const f = i / n;
        const tilt = from.a + (to.a - from.a) * f;
        feel(collider.poseFor(poseOf(tilt, from.b + (to.b - from.b) * f), tilt), between(f), kind, time - seconds * (1 - f));
      }
      view = viewAt(to.a, to.b);
      record(kind);
      return;
    }
    record(kind);
    const v = views[view]!;
    if (!collider.isClear(v.at, a) || !collider.isClear(v.at, b)) {
      const n = Math.max(1, Math.ceil(distance / (kind === 'feed' ? FEED_STEP : RAPID_STEP)));
      for (let i = 0; i <= n; i++) feel(v.at, between(i / n), kind, time - seconds * (1 - i / n));
    }
    if (Math.min(a[2], b[2]) < v.box[5]) {
      v.cut = true;
      const { count, volume } = taken(v);
      v.heights.cut(...a, ...b, radius, count);
      if (kind === 'feed') work(volume(), distance, seconds);
      v.slack.cut(...a, ...b, radius - FACET_SLACK);
    }
  };

  record('start');
  for (const raw of gcode.split(/\r?\n/)) {
    if (ended) break;
    lineNumber++;
    const line = readLine(raw);
    if (!line) {
      report('problem', 'unreadable-line');
      continue;
    }
    const { g, m, values } = line;
    for (const c of g) if (!KNOWN_G.has(c)) report('problem', 'unknown-code', { detail: `G${c}` });
    for (const c of m) if (!KNOWN_M.has(c)) report('problem', 'unknown-code', { detail: `M${c}` });
    if (g.includes(20)) unit = MM_PER_INCH;
    if (g.includes(21)) unit = 1;
    if (g.includes(0)) cutting = false;
    if (g.includes(1)) cutting = true;
    if (g.includes(49)) lengthOf = null;
    if (values.F !== undefined) feed = values.F * (unit ?? 1);
    if (values.S !== undefined) speed = values.S;
    if (values.T !== undefined) next = values.T;
    if (m.includes(6)) {
      if (next === null) report('problem', 'change-without-number');
      else loaded = next;
      if (spinning) report('problem', 'change-while-turning');
      using = Math.max(0, tools.findIndex((t) => t.number === loaded));
      waited = false;
      // the person needs room to put any of the tools in
      const v = views[view]!;
      if (tools.some((t, i) => at.z - t.offset < v.box[5] || meets(colliders[i]!, v.at, [at.x, at.y, at.z - t.offset]))) report('problem', 'change-too-low');
      record('change');
    }
    if (m.includes(3)) {
      spinning = true;
      if (speed < mill.spindle.min || speed > mill.spindle.max) report('problem', 'spindle-speed', { value: speed });
      if (!tools.some((t) => t.number === loaded)) report('problem', 'wrong-tool');
      if (!waited) report('problem', 'change-without-pause');
    }
    if (m.includes(5)) spinning = false;
    if (g.includes(43)) {
      lengthOf = values.H ?? loaded;
      if (lengthOf !== loaded) report('problem', 'wrong-tool');
    }
    if (g.includes(4)) {
      time += values.P ?? 0;
      continue;
    }
    if (m.includes(0) || m.includes(1)) {
      record('pause');
      waited = true;
      if (spinning) report('warning', 'pause-while-turning');
    }
    const moved = AXES.filter((k) => values[k.toUpperCase()] !== undefined);
    if (moved.length) {
      if (unit === null) {
        report('problem', 'no-units');
        unit = 1;
      }
      const machine = g.includes(53);
      const to = { ...at };
      for (const k of moved) {
        const v = values[k.toUpperCase()]!;
        const linear = k !== 'a' && k !== 'b';
        to[k] = linear ? v * unit + (k === 'z' && !machine ? offsetOf(lengthOf) : 0) : v;
      }
      // the length of the tool before stays in force until the next G43
      if (!machine && (lengthOf === null || lengthOf !== loaded) && values.Z !== undefined) report('problem', 'no-tool-length');
      for (const k of AXES) if (Math.max(limits[k].min - to[k], to[k] - limits[k].max) > TRAVEL_SLACK) report('problem', 'past-travel', { detail: k.toUpperCase() });
      if (cutting && !(feed > 0)) report('problem', 'no-feed');
      if (cutting && feed > maxFeed + 0.5) report('problem', 'feed-too-fast', { value: feed });
      go(to);
    }
    if (m.includes(2) || m.includes(30)) ended = true;
  }
  if (!ended) report('warning', 'no-end');

  lineNumber = 0;
  for (const v of views) {
    if (!v.cut) continue;
    const deep = partTops(move(input.part, v.pose), v.slack).reduce((worst, z, i) => Math.max(worst, z - v.slack.h[i]!), 0);
    if (deep > MAX_GOUGE) report('problem', 'cuts-into-part', { value: deep, detail: v.id });
  }
  const comparison = compare(input.part, stock, views.filter((v) => v.cut), cell);
  // a program that only tests the mill leaves the blank as it was
  if (views.some((v) => v.cut) && comparison.most > MAX_LEFT) report('warning', 'unfinished', { value: comparison.most });
  return {
    steps,
    views: views.map(({ pose, box }) => ({ pose, box })),
    cell,
    seconds: time,
    issues: [...issues.values()].sort((a, b) => a.level.localeCompare(b.level)),
    load,
    comparison,
  };
}
