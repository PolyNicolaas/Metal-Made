import { apply, type Matrix, type Point } from '@metal-made/toolpath';
import type { Blank, OwnView } from './blank';
import type { Pose } from './collide';
import type { Flex } from './flex';
import { LoadMeter, MAX_LOAD } from './load';
import type { Log } from './log';
import { poseOf } from './pose';
import { rub } from './rub';
import { Touch } from './touch';
import type { Simulation, SimulatorInput, SimulatorTool, Step } from './types';
import rules from './rules.json';

export const FACET_SLACK = rules.mover.facetSlack; // a path may sit this much inside a facet of a curve
const TURN_STEP = rules.mover.turnStep; // degrees
const AROUND_STEP = rules.mover.aroundStep;
const ROUNDED = rules.mover.rounded;
const FEED_STEP = rules.mover.feedStep;
const RAPID_STEP = rules.mover.rapidStep;
const WIDE = rules.mover.wide; // times the advised width. Where a strip meets a wall or a corner it is wider for a moment
const WIDE_FOR = rules.mover.wideFor; // of the tool's diameter, which a cut may go on being that wide
const MAX_WIDTH = rules.mover.maxWidth; // never, however short
const HIGHER = rules.mover.higher; // of the deepest pass
const DEPTHS = rules.mover.depths; // of the deepest advised pass, to feel how deep a turning cut is
const THINNEST_CHIP = rules.mover.thinnestChip; // of the thickest one
const NEXT = rules.mover.next; // times the depth that was felt, because it could be almost as deep as the next one
const SHANK_IN = rules.mover.shankIn; // mm that the stock may stand above the cutting edges while the table turns

export interface Axes {
  x: number;
  y: number;
  z: number;
  angles: number[];
}
/** What the controller remembers that says how a move goes. */
export interface Modes {
  /** G1 rather than G0. */
  cutting: boolean;
  /** G93: F says how many of the move fit in a minute. */
  inverse: boolean;
  feed: number;
  speed: number;
  spinning: boolean;
}

/** The mill as it moves: where it stands, what it cuts and what it touches on the way. */
export class Mover {
  at: Axes;
  /** Which of the job's tools is in the spindle. */
  private using = 0;
  private view: number;
  readonly steps: Step[] = [];
  readonly load: LoadMeter;
  widest: Simulation['widest'] = null;
  private wideFor = 0;
  private readonly touch: Touch[];
  private readonly poses = new Map<string, Pose>();

  constructor(
    private readonly input: SimulatorInput,
    private readonly blank: Blank,
    cell: number,
    private readonly log: Log,
    private readonly flex: Flex,
  ) {
    this.touch = input.tools.map((tool) => new Touch(input, tool, blank, cell, log));
    this.load = new LoadMeter(log);
    this.at = { x: 0, y: 0, z: 0, angles: input.mill.turning.map(() => 0) };
    this.view = this.viewAt(this.at.angles);
    this.record('start');
  }

  private get tool(): SimulatorTool {
    return this.input.tools[this.using]!;
  }
  private poseFor = (matrix: Matrix, angles: number[]): Pose => this.touch[0]!.collider.poseFor(matrix, angles);
  private viewAt(angles: number[]): number {
    return this.blank.viewAt(angles, this.poseFor);
  }
  /** Where the tip of a tool is, from the centre of rotation. */
  private tipOf({ x, y, z }: Axes, { offset } = this.tool): Point {
    const { centre } = this.input.mill;
    return [x - centre.x.value, y - centre.y.value, z - offset];
  }

  record(kind: Step['kind']): void {
    this.steps.push({ time: this.log.time, kind, line: this.log.line, tip: this.tipOf(this.at), angles: this.at.angles, tool: this.using, view: this.view });
  }

  /** Puts a tool of the job in the spindle. False when the person has no room to put any of them in. */
  change(number: number | null): boolean {
    this.using = Math.max(0, this.input.tools.findIndex((t) => t.number === number));
    this.load.changeTool();
    const { box, at } = this.blank.views[this.view]!;
    const room = this.input.tools.every((t, i) => {
      const tip = this.tipOf(this.at, t);
      return tip[2] >= box[5] && !this.touch[i]!.meets(at, tip);
    });
    this.record('change');
    return room;
  }

  go(to: Axes, modes: Modes): void {
    const { input, log } = this;
    const { mill } = input;
    const { cutting, inverse, feed } = modes;
    const from = this.at;
    const [a, b] = [this.tipOf(from), this.tipOf(to)];
    const distance = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const swings = to.angles.map((v, i) => Math.abs(v - from.angles[i]!));
    const angle = Math.max(0, ...swings);
    const kind = angle > 0 ? 'turn' : cutting ? 'feed' : 'rapid';
    const maxFeed = mill.maxFeed.value;
    const timed = inverse && cutting && feed > 0 ? 60 / feed : null;
    const rate = kind === 'feed' ? Math.max(1, Math.min(timed ? (distance / timed) * 60 : feed, maxFeed)) : maxFeed;
    const quickestTurn = swings.map((v, i) => v / mill.turning[i]!.maxRate.value);
    const seconds = Math.max((distance / rate) * 60, ...quickestTurn, timed ?? 0);
    // the mill would slow down by itself, so the program doesn't know what it asks for
    if (timed && timed < Math.max((distance / maxFeed) * 60, ...quickestTurn) * (1 - ROUNDED)) log.report('problem', 'feed-too-fast', { value: (distance / timed) * 60 });
    this.at = to;
    log.time += seconds;
    if (kind === 'turn') {
      if (timed && this.goAround(from, to, seconds, distance, modes)) return this.record('around');
      // whatever this can't follow could be a cut that nobody checked
      if (cutting) log.report('problem', 'turns-inside-stock');
      this.turn(from, to, angle, seconds);
      this.view = this.viewAt(to.angles);
      return this.record(kind);
    }
    this.view = this.viewAt(to.angles);
    this.record(kind);
    const view = this.blank.views[this.view]!;
    this.feelAlong(view, a, b, kind, seconds, modes.spinning);
    if (Math.min(a[2], b[2]) < view.box[5]) this.cut(view, a, b, kind, { distance, seconds, rate, speed: modes.speed });
  }

  /** Turns the table with the tool out of the way. */
  private turn(from: Axes, to: Axes, angle: number, seconds: number): void {
    const [a, b] = [this.tipOf(from), this.tipOf(to)];
    const n = Math.ceil(angle / TURN_STEP);
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      const angles = to.angles.map((v, k) => from.angles[k]! + (v - from.angles[k]!) * f);
      this.touch[this.using]!.feel(this.poseFor(poseOf(this.input.mill, angles), angles), between(a, b, f), 'turn', false, this.log.time - seconds * (1 - f));
    }
  }

  private feelAlong({ at }: OwnView, a: Point, b: Point, kind: 'feed' | 'rapid', seconds: number, spinning: boolean): void {
    const touch = this.touch[this.using]!;
    if (touch.isClear(at, a) && touch.isClear(at, b)) return;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / (kind === 'feed' ? FEED_STEP : RAPID_STEP)));
    for (let i = 0; i <= n; i++) touch.feel(at, between(a, b, i / n), kind, kind === 'feed' && spinning, this.log.time - seconds * (1 - i / n));
  }

  /** Takes away what the tool sweeps with the table still, and checks how hard that is for the tool. */
  private cut(view: OwnView, a: Point, b: Point, kind: 'feed' | 'rapid', { distance, seconds, rate, speed }: { distance: number; seconds: number; rate: number; speed: number }): void {
    const { log, tool } = this;
    const { round, advised, cuttingLength, shankDiameter, diameter } = tool;
    const radius = diameter / 2;
    view.cut = true;
    if (advised.narrow) this.checkWidth(view, a, b, kind, distance, advised.narrow);
    const { count, volume, deepest, spots } = this.blank.taken(view);
    view.heights.cut(...a, ...b, radius, { round, lowered: count });
    if (kind === 'feed') {
      const removed = volume();
      this.load.add(removed, distance, seconds, tool);
      if (removed > 0) {
        const [down, over] = [Math.max(0, a[2] - b[2]), Math.hypot(b[0] - a[0], b[1] - a[1])];
        // a tool that goes down a slope cuts as deep as the slope drops under it. One that goes straight down pushes with half its width
        const deep = down > over ? Math.min(deepest(), radius) : deepest() + Math.min(down, (diameter * down) / over);
        this.flex.push(view, spots.values(), this.forceOf(deep, removed / Math.max(distance, 0.01) / deep, rate, speed), removed);
        const bites = rate / Math.max(speed, 1) / advised.bite;
        const plunges = (((a[2] - b[2]) / seconds) * 60) / advised.plunge;
        if (bites > MAX_LOAD) log.report('problem', 'bites-too-much', { value: bites });
        if (plunges > MAX_LOAD) log.report('problem', 'plunges-too-fast', { value: plunges });
      }
    }
    const rubbed = shankDiameter <= diameter ? rub(view.heights, a, b, shankDiameter / 2, cuttingLength, this.blank.standsFor(view)) : 0;
    if (rubbed) log.report('problem', 'shank-rubs', { value: rubbed });
    view.slack.cut(...a, ...b, radius - FACET_SLACK, { round });
    view.fine.cut(...a, ...b, radius, { round });
  }

  /** How hard one tooth pushes, in newton. A narrow cut makes a thinner chip, but an edge that is a little blunt still pushes. */
  private forceOf(deep: number, wide: number, rate: number, speed: number): number {
    const share = Math.min(0.5, wide / this.tool.diameter);
    const chip = Math.max(THINNEST_CHIP, 2 * Math.sqrt(share * (1 - share)));
    return (this.input.push.perArea * deep * chip * rate) / Math.max(speed, 1) / this.tool.flutes;
  }

  /** For a material that a tool may never cut at its full width. */
  private checkWidth(view: OwnView, a: Point, b: Point, kind: 'feed' | 'rapid', distance: number, narrow: { width: number; shallow: number }): void {
    const { diameter, advised } = this.tool;
    // where another side cut under this one, what stands higher up can be wider than what stands at the tip
    const higher = this.blank.views.some((o) => o !== view && o.cut) ? HIGHER.map((share) => share * advised.depthPerPass) : [];
    const width = kind === 'feed' ? view.gauge.widest(a, b, diameter / 2, narrow.shallow, higher, this.blank.standsFor(view)) : 0;
    if (width > (this.widest?.width ?? 0)) this.widest = { width, share: width / diameter, time: this.log.time };
    this.wideFor = width > narrow.width * WIDE ? this.wideFor + distance : 0;
    if (this.wideFor > WIDE_FOR * diameter || width > narrow.width * MAX_WIDTH) this.log.report('problem', 'cuts-too-wide', { value: Math.round((width / diameter) * 100) });
    view.gauge.add(a, b, diameter / 2);
  }

  /** Cuts while the table turns. False when this simulator can't follow such a move, or when it must not cut. */
  private goAround(from: Axes, to: Axes, seconds: number, distance: number, { spinning, inverse, speed }: Modes): boolean {
    const { input, log, tool } = this;
    const axis = to.angles.findIndex((v, i) => v !== from.angles[i]);
    if (!spinning || !inverse || to.angles.some((v, i) => i !== axis && v !== from.angles[i])) return false;
    const barrel = this.blank.barrelAt(axis, to.angles, Math.max(...input.tools.map((t) => t.diameter / 2)));
    const { diameter, round, advised, cuttingLength } = tool;
    if (!barrel || round) return false; // the barrel only knows flat ends
    const [a, b] = [this.tipOf(from), this.tipOf(to)];
    const touch = this.touch[this.using]!;
    let felt = -Infinity;
    const start = log.time - seconds;
    const swing = Math.abs(to.angles[axis]! - from.angles[axis]!);
    return barrel.cut(a, from.angles[axis]!, b, to.angles[axis]!, diameter / 2, (f) => {
      if ((f - felt) * swing < AROUND_STEP && f < 1) return;
      felt = f;
      const when = start + seconds * f;
      const tip = between(a, b, f);
      const pose = this.poseNear(from.angles.map((v, i) => v + (to.angles[i]! - v) * f));
      touch.feel(pose, tip, 'turn', true, when);
      if (touch.collider.stockAbove(pose, tip, advised.depthPerPass * MAX_LOAD)) log.report('problem', 'overloaded', { value: MAX_LOAD }, when);
      if (touch.collider.stockAbove(pose, tip, cuttingLength + SHANK_IN)) log.report('problem', 'shank-rubs', { value: SHANK_IN }, when);
      const quick = (Math.hypot(distance, ((swing * Math.PI) / 180) * Math.hypot(tip[2], diameter / 2)) / seconds) * 60;
      const bites = quick / Math.max(speed, 1) / advised.bite;
      if (bites > MAX_LOAD) log.report('problem', 'bites-too-much', { value: bites }, when);
      const deep = DEPTHS.map((share) => share * advised.depthPerPass).find((h) => touch.collider.stockAbove(pose, tip, h));
      const at = apply(pose.back, ...tip);
      if (deep) this.flex.push(null, [{ at, top: at[2] + diameter / 2 }], this.forceOf(deep * NEXT, diameter, quick, speed), 0, when);
    });
  }
  /** To the nearest degree, because a pass around comes past the same angles again and again. */
  private poseNear(angles: number[]): Pose {
    const id = angles.map((v) => Math.round(v)).join('|');
    const seen = this.poses.get(id);
    if (seen) return seen;
    const pose = this.poseFor(poseOf(this.input.mill, angles), angles);
    this.poses.set(id, pose);
    return pose;
  }
}

const between = (a: Point, b: Point, f: number): Point => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
