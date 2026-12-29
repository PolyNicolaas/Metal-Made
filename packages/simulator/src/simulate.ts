import { apply, boxOf, gridFor, HeightMap, move, partTops, postSolid, type Box, type Point, type Triangles } from '@metal-made/toolpath';
import { Collider, type Pose } from './collide';
import { Barrel } from './barrel';
import { bend } from './bend';
import { compare } from './compare';
import { turnedOver } from './over';
import { poseOf } from './pose';
import { rub } from './rub';
import { cornersOf, inBox } from './solids';
import { readWords, UnreadableSum } from './sums';
import { WidthGauge } from './width';
import type { Issue, Moving, Simulation, SimulatorInput, Step, View } from './types';

/** What this reader understands. A code must also be one that the mill knows. */
const KNOWN_G = new Set([0, 1, 4, 17, 20, 21, 40, 43, 49, 53, 54, 55, 56, 57, 58, 59, 61, 64, 90, 93, 94]);
const KNOWN_M = new Set([0, 1, 2, 3, 5, 6, 30]);
const MM_PER_INCH = 25.4;
const FIRST_POSITION = 5420; // where LinuxCNC keeps X, followed by the other axes in order
const TRAVEL_SLACK = 0.006;
const FACET_SLACK = 0.02;
const MAX_GOUGE = 0.06;
const TURN_STEP = 2; // degrees
const AROUND_STEP = 4;
const ROUNDED = 0.02;
const FEED_STEP = 1.5;
const RAPID_STEP = 0.75;
const MAX_LOAD = 1.3; // the grid makes a full-width cut look up to a tenth heavier than it is
const WIDE = 2; // times the advised width. Where a strip meets a wall or a corner it is wider for a moment
const WIDE_FOR = 0.1; // of the tool's diameter, which a cut may go on being that wide
const MAX_WIDTH = 3; // never, however short
const HIGHER = [0.35]; // of the deepest pass
const MAX_LEFT = 0.5;
/** How near each piece may pass, in mm. About as far off as a hand measurement and a simple shape can be together. The tip works closer to the jaws than the rest. */
const NEAR: { of: Moving[]; gap: number }[] = [
  { of: ['tool', 'shank'], gap: 1 },
  { of: ['holder', 'spindle'], gap: 2 },
];
const FAR_BENT = 2; // times the most it may bend. The estimate is rough, so a little more only warns
const MAX_THICK = 0.1; // share of the surface
const FINE_CELL = 0.1;
const MOST_FINE_CELLS = 4e6;
const BARREL_CELL = 0.15;
const BARREL_STEP = 0.5; // degrees

interface Axes {
  x: number;
  y: number;
  z: number;
  angles: number[];
}
const STRAIGHT = ['x', 'y', 'z'] as const;
const TURNING_LETTERS = ['A', 'B', 'C', 'U', 'V', 'W'];

interface Line {
  g: number[];
  m: number[];
  values: Partial<Record<string, number>>;
}
/** The words of one line, or null when some of it makes no sense. Comments are dropped. */
function readLine(raw: string, parameter: (number: number) => number): Line | null {
  const code = raw
    .replace(/\([^)]*\)/g, '')
    .replace(/;.*/, '')
    .replace(/\s+/g, '')
    .toUpperCase();
  const line: Line = { g: [], m: [], values: {} };
  if (code === '%') return line;
  try {
    for (const [letter, number] of readWords(code, parameter)) {
      if (letter === 'G') line.g.push(number);
      else if (letter === 'M') line.m.push(number);
      else if (line.values[letter] !== undefined) return null; // controllers refuse a letter that comes twice
      else line.values[letter] = number;
    }
  } catch (error) {
    if (error instanceof UnreadableSum) return null;
    throw error;
  }
  return line;
}

/**
 * Runs finished gcode on a simple copy of the mill. It reads only the text of the program and knows
 * nothing of the plan behind it, so a mistake in planning or writing shows up here.
 * The work offset is taken as the mill's centre, as the program asks for.
 */
export function simulate(gcode: string | readonly string[], input: SimulatorInput): Simulation {
  const { mill, tools, stock } = input;
  // as fine as the part needs, however much of the blank is below it
  const cell = gridFor([stock[3] - stock[0], stock[4] - stock[1], stock[5] - boxOf(input.part)[2]]);
  const { turning } = mill;
  const known = new Set(mill.controller.codes);
  const letters = turning.map((t) => t.letter);
  const strangers = TURNING_LETTERS.filter((l) => !letters.includes(l));
  const centre = { x: mill.centre.x.value, y: mill.centre.y.value };
  const maxFeed = mill.maxFeed.value;
  const steps: Step[] = [];
  const views: (View & { id: string; at: Pose; box: Box; slack: HeightMap; fine: HeightMap; cut: boolean; gauge: WidthGauge })[] = [];
  const barrels: Barrel[] = [];
  const cuts = { views, barrels };
  const colliders = tools.map((tool) => new Collider(input, tool, cuts, cell));
  // the same tools with every piece a little bigger, to find what only just misses
  const near = NEAR.map(({ of, gap }) => ({ gap, colliders: tools.map((tool) => new Collider(input, tool, cuts, cell, { of, gap })) }));
  const issues = new Map<string, Issue>();

  let time = 0;
  let lineNumber = 0;
  const report = (level: Issue['level'], code: Issue['code'], more: Partial<Issue> = {}, when = time) => {
    const key = [code, more.moving, more.obstacle, more.detail].join('|');
    const seen = issues.get(key);
    if (seen) seen.count++;
    else issues.set(key, { level, code, line: lineNumber, time: when, count: 1, ...more });
  };

  /** Only for measuring the result, so it can be finer than what every move is checked with. */
  const fineCell = (b: Box) => Math.max(FINE_CELL, Math.sqrt(((b[3] - b[0]) * (b[4] - b[1])) / MOST_FINE_CELLS));
  const viewAt = (angles: number[]): number => {
    const id = angles.join('|');
    const seen = views.findIndex((v) => v.id === id);
    if (seen >= 0) return seen;
    const pose = poseOf(mill, angles);
    const box: Box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (const c of cornersOf(stock)) {
      const [x, y, z] = [0, 3, 6].map((r) => pose[r]! * c[0] + pose[r + 1]! * c[1] + pose[r + 2]! * c[2]) as Point;
      [x, y, z].forEach((v, k) => {
        box[k] = Math.min(box[k]!, v);
        box[k + 3] = Math.max(box[k + 3]!, v);
      });
    }
    return views.push({ id, pose, box, at: colliders[0]!.poseFor(pose, angles), heights: new HeightMap(box, cell), slack: new HeightMap(box, cell), fine: new HeightMap(box, fineCell(box)), cut: false, gauge: new WidthGauge() }) - 1;
  };

  // what the controller remembers from line to line
  let at: Axes = { x: 0, y: 0, z: 0, angles: turning.map(() => 0) };
  let view = viewAt(at.angles);
  let cutting = false; // G1 rather than G0
  let unit: number | null = null;
  let lengthOf: number | null = null; // tool whose length is applied
  let feed = 0;
  let inverse = false; // G93: F says how many of the move fit in a minute
  let speed = 0;
  let spinning = false;
  let loaded: number | null = null;
  let next: number | null = null;
  let ended = false;
  let using = 0; // which of the job's tools is in the spindle
  let waited = true; // for the person to change the tool

  // how hard the tool works, over stretches as long as the tool is wide
  const load = { share: 0, time: 0 };
  let widest: Simulation['widest'] = null;
  let wideFor = 0;
  let stretch = { volume: 0, length: 0, seconds: 0 };
  /** Whether a spot in one view still holds stock, going by what the other sides took. */
  const standsFor = (own: (typeof views)[number]) => (x: number, y: number, z: number) => {
    const p = apply(own.at.back, x, y, z);
    if (!inBox(stock, ...p)) return false;
    return views.every((v) => {
      if (v === own || !v.cut) return true;
      const q = apply(v.pose, ...p);
      return v.heights.at(q[0], q[1]) > q[2];
    });
  };
  /** Stock a cut really takes away. What other sides already took from under it doesn't count. */
  const taken = (own: (typeof views)[number]) => {
    let volume = 0;
    const stands = standsFor(own);
    const count = (k: number, from: number, to: number) => {
      const [x, y] = own.heights.middleOf(k);
      for (let z = to + cell / 2; z < from; z += cell) if (stands(x, y, z)) volume += cell ** 3;
    };
    return { count, volume: () => volume };
  };
  const work = (volume: number, length: number, seconds: number) => {
    stretch = { volume: stretch.volume + volume, length: stretch.length + length, seconds: stretch.seconds + seconds };
    const { diameter, advised } = tools[using]!;
    if (stretch.length < diameter) return;
    const share = ((stretch.volume / stretch.seconds) * 60) / ((advised.narrow?.width ?? diameter) * advised.depthPerPass * advised.feed);
    if (share > load.share) Object.assign(load, { share, time });
    if (share > MAX_LOAD) report('problem', 'overloaded', { value: share });
    stretch = { volume: 0, length: 0, seconds: 0 };
  };

  const offsetOf = (number: number | null) => tools.find((t) => t.number === number)?.offset ?? 0;
  const tipOf = (p: Axes): Point => [p.x - centre.x, p.y - centre.y, p.z - tools[using]!.offset];
  const record = (kind: Step['kind']) => steps.push({ time, kind, line: lineNumber, tip: tipOf(at), angles: at.angles, tool: using, view });

  const meets = (collider: Collider, pose: Pose, tip: Point) => {
    let found = collider.tipInStock(pose, tip);
    collider.contacts(pose, tip, () => (found = true));
    return found;
  };
  /** What the tool in the spindle runs into. */
  const feel = (pose: Pose, tip: Point, kind: 'turn' | 'rapid' | 'feed' | 'around', when: number) => {
    const collider = colliders[using]!;
    const hit = new Set<string>();
    collider.contacts(pose, tip, (moving, obstacle, detail) => {
      const guessed = obstacle === 'vise' && input.vise.guessed;
      hit.add(moving + obstacle);
      report(guessed ? 'warning' : 'problem', guessed ? 'hits-guessed-vise' : 'hits', { moving, obstacle, ...(detail && { detail }) }, when);
    });
    for (const { gap, colliders } of near)
      colliders[using]!.contacts(pose, tip, (moving, obstacle, detail) => {
        if (hit.has(moving + obstacle)) return;
        report('warning', 'passes-close', { moving, obstacle, value: gap, ...(detail && { detail }) }, when);
      });
    if (kind === 'around' || (kind === 'feed' && spinning)) return;
    if (!collider.isClear(pose, tip) && collider.tipInStock(pose, tip))
      report('problem', kind === 'feed' ? 'cuts-with-spindle-off' : kind === 'turn' ? 'turns-inside-stock' : 'rapid-through-stock', {}, when);
  };

  const poses = new Map<string, Pose>();
  const poseNear = (angles: number[]): Pose => {
    const id = angles.map((v) => Math.round(v)).join('|');
    if (!poses.has(id)) poses.set(id, colliders[0]!.poseFor(poseOf(mill, angles), angles));
    return poses.get(id)!;
  };
  /** Cuts while the table turns. False when this simulator can't follow such a move, or when it must not cut. */
  const goAround = (from: Axes, to: Axes, seconds: number, distance: number): boolean => {
    const axis = to.angles.findIndex((v, i) => v !== from.angles[i]);
    if (!spinning || !inverse || to.angles.some((v, i) => i !== axis && v !== from.angles[i])) return false;
    let barrel = barrels.find((b) => b.holds(axis, to.angles));
    if (!barrel) {
      const made = Barrel.around(mill, axis, to.angles, stock, Math.max(...tools.map((t) => t.diameter / 2)), BARREL_CELL, BARREL_STEP);
      if (!made) return false;
      barrels.push((barrel = made));
    }
    const { diameter, round, advised, cuttingLength } = tools[using]!;
    if (round) return false; // the barrel only knows flat ends
    const [a, b] = [tipOf(from), tipOf(to)];
    let felt = -Infinity;
    const start = time - seconds;
    const swing = Math.abs(to.angles[axis]! - from.angles[axis]!);
    const kept = barrel.cut(a, from.angles[axis]!, b, to.angles[axis]!, diameter / 2, (f) => {
      if ((f - felt) * swing < AROUND_STEP && f < 1) return;
      felt = f;
      const when = start + seconds * f;
      const tip = a.map((v, k) => v + (b[k]! - v) * f) as Point;
      const pose = poseNear(from.angles.map((v, i) => v + (to.angles[i]! - v) * f));
      feel(pose, tip, 'around', when);
      const collider = colliders[using]!;
      if (collider.stockAbove(pose, tip, advised.depthPerPass * MAX_LOAD)) report('problem', 'overloaded', { value: MAX_LOAD }, when);
      if (collider.stockAbove(pose, tip, cuttingLength + 0.5)) report('problem', 'shank-rubs', { value: 0.5 }, when);
      const quick = (Math.hypot(distance, ((swing * Math.PI) / 180) * Math.hypot(tip[2], diameter / 2)) / seconds) * 60;
      const bite = quick / Math.max(speed, 1) / advised.bite;
      if (bite > MAX_LOAD) report('problem', 'bites-too-much', { value: bite }, when);
    });
    return kept;
  };
  const go = (to: Axes) => {
    const collider = colliders[using]!;
    const radius = tools[using]!.diameter / 2;
    const { round } = tools[using]!;
    const from = at;
    const a = tipOf(from);
    const b = tipOf(to);
    const between = (f: number): Point => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const swings = to.angles.map((v, i) => Math.abs(v - from.angles[i]!));
    const angle = Math.max(0, ...swings);
    const kind = angle > 0 ? 'turn' : cutting ? 'feed' : 'rapid';
    const timed = inverse && cutting && feed > 0 ? 60 / feed : null;
    const rate = kind === 'feed' ? Math.max(1, Math.min(timed ? (distance / timed) * 60 : feed, maxFeed)) : maxFeed;
    const quickest = Math.max((distance / rate) * 60, ...swings.map((v, i) => v / turning[i]!.maxRate.value));
    const seconds = Math.max(quickest, timed ?? 0);
    // the mill would slow down by itself, so the program doesn't know what it asks for
    if (timed && timed < Math.max((distance / maxFeed) * 60, ...swings.map((v, i) => v / turning[i]!.maxRate.value)) * (1 - ROUNDED)) report('problem', 'feed-too-fast', { value: (distance / timed) * 60 });
    at = to;
    time += seconds;
    if (kind === 'turn' && timed && goAround(from, to, seconds, distance)) {
      record('around');
      return;
    }
    // whatever this can't follow could be a cut that nobody checked
    if (kind === 'turn' && cutting) report('problem', 'turns-inside-stock');
    if (kind === 'turn') {
      const n = Math.ceil(angle / TURN_STEP);
      for (let i = 1; i <= n; i++) {
        const f = i / n;
        const angles = to.angles.map((v, k) => from.angles[k]! + (v - from.angles[k]!) * f);
        feel(collider.poseFor(poseOf(mill, angles), angles), between(f), kind, time - seconds * (1 - f));
      }
      view = viewAt(to.angles);
      record(kind);
      return;
    }
    view = viewAt(to.angles);
    record(kind);
    const v = views[view]!;
    if ([collider, ...near.map((n) => n.colliders[using]!)].some((c) => !c.isClear(v.at, a) || !c.isClear(v.at, b))) {
      const n = Math.max(1, Math.ceil(distance / (kind === 'feed' ? FEED_STEP : RAPID_STEP)));
      for (let i = 0; i <= n; i++) feel(v.at, between(i / n), kind, time - seconds * (1 - i / n));
    }
    if (Math.min(a[2], b[2]) < v.box[5]) {
      v.cut = true;
      const { narrow } = tools[using]!.advised;
      if (narrow) {
        // where another side cut under this one, what stands higher up can be wider than what stands at the tip
        const higher = views.some((o) => o !== v && o.cut) ? HIGHER.map((share) => share * tools[using]!.advised.depthPerPass) : [];
        const width = kind === 'feed' ? v.gauge.widest(a, b, radius, narrow.shallow, higher, standsFor(v)) : 0;
        if (width > (widest?.width ?? 0)) widest = { width, share: width / (2 * radius), time };
        wideFor = width > narrow.width * WIDE ? wideFor + distance : 0;
        if (wideFor > WIDE_FOR * 2 * radius || width > narrow.width * MAX_WIDTH) report('problem', 'cuts-too-wide', { value: Math.round((width / (2 * radius)) * 100) });
        v.gauge.add(a, b, radius);
      }
      const { count, volume } = taken(v);
      v.heights.cut(...a, ...b, radius, { round, lowered: count });
      if (kind === 'feed') {
        const removed = volume();
        work(removed, distance, seconds);
        if (removed > 0) {
          const { bite, plunge } = tools[using]!.advised;
          const harder = [rate / Math.max(speed, 1) / bite, (((a[2] - b[2]) / seconds) * 60) / plunge] as const;
          if (harder[0] > MAX_LOAD) report('problem', 'bites-too-much', { value: harder[0] });
          if (harder[1] > MAX_LOAD) report('problem', 'plunges-too-fast', { value: harder[1] });
        }
      }
      const { cuttingLength, shankDiameter, diameter } = tools[using]!;
      const rubbed = shankDiameter <= diameter ? rub(v.heights, a, b, shankDiameter / 2, cuttingLength, standsFor(v)) : 0;
      if (rubbed) report('problem', 'shank-rubs', { value: rubbed });
      v.slack.cut(...a, ...b, radius - FACET_SLACK, { round });
      v.fine.cut(...a, ...b, radius, { round });
    }
  };

  /** What a program can ask the controller: where it stands, in the program's own units and with every offset counted. */
  const parameter = (number: number): number => {
    const axis = number - FIRST_POSITION;
    const straight = STRAIGHT[axis];
    if (straight) return (at[straight] - (straight === 'z' ? offsetOf(lengthOf) : centre[straight])) / (unit ?? 1);
    const turned = letters.indexOf(TURNING_LETTERS[axis - STRAIGHT.length] ?? '');
    if (turned < 0) throw new UnreadableSum();
    return at.angles[turned]!;
  };

  record('start');
  // every file is a program of its own, and the mill forgets its settings in between
  const lines = [gcode].flat().flatMap((file, i, all) => file.split(/\r?\n/).slice(0, i + 1 < all.length ? -1 : undefined).map((raw, k) => ({ raw, starts: k === 0 && i > 0 })));
  for (const { raw, starts } of lines) {
    lineNumber++;
    if (starts) {
      if (!ended) report('warning', 'no-end');
      if (spinning) report('problem', 'change-while-turning');
      [ended, cutting, inverse, unit, lengthOf, feed, speed, next] = [false, false, false, null, null, 0, 0, null];
    }
    if (ended) continue;
    if (raw.length > mill.controller.maxLineLength.value) report('problem', 'line-too-long');
    const line = readLine(raw, parameter);
    if (!line) {
      report('problem', 'unreadable-line');
      continue;
    }
    const { g, m, values } = line;
    for (const c of g) if (!KNOWN_G.has(c) || !known.has(`G${c}`)) report('problem', 'unknown-code', { detail: `G${c}` });
    for (const c of m) if (!KNOWN_M.has(c) || !known.has(`M${c}`)) report('problem', 'unknown-code', { detail: `M${c}` });
    for (const l of strangers) if (values[l] !== undefined) report('problem', 'unknown-code', { detail: l });
    if (g.includes(20)) unit = MM_PER_INCH;
    if (g.includes(21)) unit = 1;
    if (g.includes(0)) cutting = false;
    if (g.includes(1)) cutting = true;
    if (g.includes(94)) [inverse, feed] = [false, 0];
    if (g.includes(93)) inverse = true;
    if (g.includes(49)) lengthOf = null;
    if (values.F !== undefined) feed = values.F * (inverse ? 1 : (unit ?? 1));
    if (values.S !== undefined) speed = values.S;
    if (values.T !== undefined) next = values.T;
    if (m.includes(6)) {
      if (next === null) report('problem', 'change-without-number');
      else loaded = next;
      if (spinning) report('problem', 'change-while-turning');
      using = Math.max(0, tools.findIndex((t) => t.number === loaded));
      waited = false;
      stretch = { volume: 0, length: 0, seconds: 0 }; // too short to judge the old tool by, and not the new one's work
      // the person needs room to put any of the tools in
      const v = views[view]!;
      if (tools.some((t, i) => at.z - t.offset < v.box[5] || meets(colliders[i]!, v.at, [at.x - centre.x, at.y - centre.y, at.z - t.offset]))) report('problem', 'change-too-low');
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
      // a controller refuses to wait for less than nothing, which is how a program can make it stop
      if (values.P === undefined || values.P < 0) {
        report('problem', 'stops-itself');
        ended = true;
        continue;
      }
      time += values.P / (mill.controller.waitsIn === 'seconds' ? 1 : 1000);
      continue;
    }
    if (m.includes(0) || m.includes(1)) {
      record('pause');
      waited = true;
      if (spinning) report('warning', 'pause-while-turning');
    }
    const moved = STRAIGHT.filter((k) => values[k.toUpperCase()] !== undefined);
    if (moved.length || letters.some((l) => values[l] !== undefined)) {
      if (unit === null) {
        report('problem', 'no-units');
        unit = 1;
      }
      const machine = g.includes(53);
      const to = { ...at };
      for (const k of moved) {
        const v = values[k.toUpperCase()]!;
        to[k] = v * unit + (machine ? 0 : k === 'z' ? offsetOf(lengthOf) : centre[k]);
      }
      to.angles = at.angles.map((v, i) => values[letters[i]!] ?? v);
      // the length of the tool before stays in force until the next G43
      if (!machine && (lengthOf === null || lengthOf !== loaded) && values.Z !== undefined) report('problem', 'no-tool-length');
      const within = (letter: string, v: number, { min, max }: { min: number; max: number }) => {
        if (Math.max(min - v, v - max) > TRAVEL_SLACK) report('problem', 'past-travel', { detail: letter });
      };
      for (const k of STRAIGHT) within(k.toUpperCase(), to[k], mill.travel[k]);
      turning.forEach((t, i) => within(t.letter, to.angles[i]!, t));
      if (cutting && !((inverse ? values.F : feed)! > 0)) report('problem', 'no-feed');
      if (cutting && !inverse && feed > maxFeed + 0.5) report('problem', 'feed-too-fast', { value: feed });
      go(to);
    }
    if (m.includes(2) || m.includes(30)) ended = true;
  }
  if (!ended) report('warning', 'no-end');

  lineNumber = 0;
  for (const v of views) {
    if (!v.cut) continue;
    const deepIn = (solid: Triangles) => partTops(move(solid, v.pose), v.slack).reduce((worst, z, i) => Math.max(worst, z - v.slack.h[i]!), 0);
    const deep = deepIn(input.part);
    if (deep > MAX_GOUGE) report('problem', 'cuts-into-part', { value: deep, detail: v.id });
    const intoPost = input.post ? deepIn(postSolid(input.post)) : 0;
    if (intoPost > MAX_GOUGE) report('problem', 'cuts-into-post', { value: intoPost, detail: v.id });
  }
  for (const barrel of barrels) {
    const deep = barrel.gouge(input.part, FACET_SLACK);
    if (deep > MAX_GOUGE) report('problem', 'cuts-into-part', { value: deep, detail: turning[barrel.axis]!.letter });
    const intoPost = input.post ? barrel.gouge(postSolid(input.post), FACET_SLACK) : 0;
    if (intoPost > MAX_GOUGE) report('problem', 'cuts-into-post', { value: intoPost, detail: turning[barrel.axis]!.letter });
  }
  const own = views.filter((v) => v.cut);
  const left = { views: [...own, ...(input.before ? turnedOver(input.before, stock) : [])], barrels };
  const comparison = compare(input.part, stock, left, cell, input.post);
  // a program that only tests the mill leaves the blank as it was
  if (!input.goesOn && (own.length || barrels.length)) {
    if (comparison.most > MAX_LEFT) report('warning', 'unfinished', { value: comparison.most });
    if (comparison.thick > MAX_THICK) report('warning', 'not-to-size', { value: Math.round(comparison.thick * 100), detail: String(comparison.tooThick) });
  }
  const bent = bend(input, left, cell);
  if (bent === Infinity) report('problem', 'cut-loose');
  else if (bent > input.mostBend) report(bent > input.mostBend * FAR_BENT ? 'problem' : 'warning', 'bends', { value: bent });
  return {
    steps,
    views: views.map(({ pose, box }) => ({ pose, box })),
    cell,
    seconds: time,
    issues: [...issues.values()].sort((a, b) => a.level.localeCompare(b.level)),
    load,
    widest,
    comparison,
    bend: bent,
    left: own.map(({ pose, heights, fine, box }) => ({ pose, heights, fine, box })),
  };
}
