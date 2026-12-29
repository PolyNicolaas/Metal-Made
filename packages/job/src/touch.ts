import { isRound } from '@metal-made/catalog';
import { apply, turnBox, type Box, type Point, type Side } from '@metal-made/toolpath';
import { touchKeys, type Job, type Measurement, type TouchKey } from './job';
import { looksDown, sideFor } from './settle-sides';
import type { SettledJob } from './settle';
import type { SettledTool } from './settle-tools';
import { enterMeasured, unitSlip } from './setup';
import { levelSides } from './turns';
import rules from './touch-rules.json';

const AXES = ['x', 'y', 'z'] as const;
type Axis = (typeof AXES)[number];
/** Which way each touched face looks, with X to the right, Y to the back and Z up from the table. */
const LOOKS: Record<TouchKey, Point> = { top: [0, 0, 1], left: [-1, 0, 0], right: [1, 0, 0], front: [0, -1, 0], back: [0, 1, 0], level: [0, 0, 1] };
/** These follow the length of the tool, because its tip touches. The rest touch with its side. */
const byTip = (key: TouchKey) => key === 'top';

export type TouchDoubt = { code: 'inches' | 'millimetres' | 'far' | 'size-x' | 'size-y' | 'length' | 'off-centre'; value?: number };

/** One face to touch: how the table stands, where the tool should meet the face, and what the person read there. */
export interface Touch {
  key: TouchKey;
  side: Side;
  /** The axis that brings the tool to the face, and whether its number grows (1) or falls (-1) on the way there. */
  axis: Axis;
  toward: 1 | -1;
  /** Where the tip should be when the tool touches, as the mill counts with the length of the tool in use. */
  at: Record<Axis, number>;
  /** How far the tip goes past the edge of the blank. Zero when the tip itself touches. */
  below: number;
  /** Whether the mill can bring the tool there. */
  reachable: boolean;
  read: number | null;
  doubt: TouchDoubt | null;
}

export interface TouchOff {
  tool: SettledTool;
  /** Numbers that have to be measured before a touch means anything. */
  missing: (Measurement | 'offset')[];
  /** Too little of the blank stands above what holds it to touch its sides. */
  tooLow: boolean;
  touches: Touch[];
  complete: boolean;
  /** What the touches say against each other or against Setup. Only known once all are read. */
  doubts: TouchDoubt[];
  /** What the touches say, next to what Setup says. Empty while anything is missing or in doubt. */
  found: { key: Measurement; now: number; next: number }[];
  /** Whether Setup already says the same. */
  corrected: boolean;
}

const NEEDS: Measurement[] = ['stockX', 'stockY', 'stockZ', 'stockTop', 'jawTop', 'centreX', 'centreY', 'tableOffset'];

/** How the person stands the table for a face: square to the tool, or on edge for the one that tests the tool's length. */
function sideOf(key: TouchKey, { mill }: SettledJob): Side | null {
  const all = mill.sides.map((s) => sideFor(mill, s));
  return (key === 'level' ? levelSides(all)[0] : all.find((s) => looksDown(mill, s))) ?? null;
}

/** The mill shows Z with the length of the tool in it, or without. The two are far apart, so the number itself tells which. */
function tipOf(read: number, expected: number, offset: number): number {
  const without = read - offset;
  return Math.abs(without - expected) < Math.abs(read - expected) ? without : read;
}

export function touchOff(settled: SettledJob): TouchOff {
  const { mill, measured: m, bar, guesses, touch: own } = settled;
  const tool = settled.tools[own.tool] ?? settled.tools[0]!;
  const radius = tool.tool.diameter.value / 2;
  const paper = own.paper ?? rules.paper;
  const { offset } = tool.measured;
  const top = m.stockTop - m.tableOffset;
  const stock: Box = [m.centreX - m.stockX / 2, m.centreY - m.stockY / 2, top - m.stockZ, m.centreX + m.stockX / 2, m.centreY + m.stockY / 2, top];
  const least = isRound(tool.tool) ? radius + rules.leastBelow : rules.leastBelow; // a round end only has its full width above its middle
  const room = m.stockTop - m.jawTop - rules.aboveJaws;
  const below = Math.max(least, Math.min(least + rules.below - rules.leastBelow, room));

  const touches = touchKeys.flatMap((key): Touch[] => {
    const side = sideOf(key, settled);
    if (!side) return [];
    const [x, y, z] = LOOKS[key];
    // where the middle of the tool, or its tip, is when the paper is caught
    const away = paper + (byTip(key) ? 0 : radius);
    const [cx, cy] = [m.centreX, m.centreY];
    const face: Point = [x ? cx + x * (m.stockX / 2 + away) : cx, y ? cy + y * (m.stockY / 2 + away) : cy, z ? top + away : top - below];
    // seen from above, the top is touched near its front edge, where the person can see the tip
    if (byTip(key)) face[1] = cy - Math.max(0, m.stockY / 2 - rules.inFrom - radius);
    const tip = apply(side.pose, ...face);
    if (key === 'level') tip[2] = turnBox(side.pose, stock)[5] - below;
    const look = apply(side.pose, x, y, z);
    const k = look.findIndex((v) => Math.abs(v) > 0.5);
    const out = look[k]! > 0 ? 1 : -1;
    const at = { x: tip[0], y: tip[1], z: tip[2] };
    const machine = { x: at.x + mill.centre.x.value, y: at.y + mill.centre.y.value, z: at.z + offset };
    const reachable = AXES.every((a) => machine[a] >= mill.travel[a].min && machine[a] <= mill.travel[a].max);
    const axis = AXES[k]!;
    const read = own[key];
    return [{ key, side, axis, toward: out > 0 ? -1 : 1, at, below: byTip(key) ? 0 : below, reachable, read, doubt: read === null ? null : doubtOf(read, at[axis], axis === 'z' ? offset : null) }];
  });

  const missing: TouchOff['missing'] = [...NEEDS.filter((k) => guesses.includes(k)), ...(settled.offsetGuessed[settled.tools.indexOf(tool)] ? (['offset'] as const) : [])];
  const complete = !missing.length && touches.length > 0 && touches.every((t) => t.read !== null);
  const doubts: TouchDoubt[] = touches.flatMap((t) => t.doubt ?? []);
  let found: TouchOff['found'] = [];
  if (complete && !doubts.length) {
    /** How far the face stands from the centre, the way it looks. */
    const face = (key: TouchKey) => {
      const t = touches.find((o) => o.key === key);
      if (!t) return null;
      const seen = t.axis === 'z' ? tipOf(t.read!, t.at.z, offset) : t.read!;
      return -t.toward * seen - paper - (byTip(key) ? 0 : radius);
    };
    const [left, right, front, back] = [face('left')!, face('right')!, face('front')!, face('back')!];
    const [byEnd, bySide] = [face('top')!, face('level')];
    const compare = (code: TouchDoubt['code'], value: number, limit: number) => Math.abs(value) > limit && doubts.push({ code, value });
    compare('size-x', left + right - m.stockX, rules.sizeOff);
    compare('size-y', front + back - m.stockY, rules.sizeOff);
    if (bySide !== null) compare('length', byEnd - bySide, rules.lengthOff);
    const [x, y] = [(right - left) / 2, (back - front) / 2];
    // the collet decides where a bar stands, so there is nothing to correct
    if (bar) compare('off-centre', Math.hypot(x, y), rules.barOff);
    if (!doubts.length) {
      const next: [Measurement, number][] = [['stockTop', byEnd + m.tableOffset], ...(bar ? [] : ([['centreX', x], ['centreY', y]] as [Measurement, number][]))];
      found = next.map(([key, v]) => ({ key, now: m[key], next: Number(v.toFixed(4)) }));
    }
  }
  return { tool, missing, tooLow: room < least, touches, complete, doubts, found, corrected: found.length > 0 && found.every((f) => Math.abs(f.next - f.now) <= rules.same) };
}

/** What can't be right about one number, going by where the tool should be. */
function doubtOf(read: number, expected: number, offset: number | null): TouchDoubt | null {
  const seen = offset === null ? read : tipOf(read, expected, offset);
  const away = Math.abs(seen - expected);
  if (away <= rules.far) return null;
  const slip = unitSlip(read, expected) ?? (offset === null ? null : unitSlip(read, expected + offset));
  return slip ? { code: slip } : { code: 'far', value: away };
}

/** The most that a touch moved a number, when that is so much that the hand measurements beside it are in doubt too. */
export function largeCorrection({ found }: TouchOff): number | null {
  const most = Math.max(0, ...found.map((f) => Math.abs(f.next - f.now)));
  return most > rules.clearlyWrong ? most : null;
}

/** Whether the touches say that Setup is wrong, or can't be right themselves. No program should be made then. */
export const touchDisagrees = (settled: SettledJob): boolean => {
  if (touchKeys.every((k) => settled.touch[k] === null)) return false;
  const { doubts, complete, corrected } = touchOff(settled);
  return doubts.length > 0 || (complete && !corrected);
};

/** Puts what the touches found into Setup. */
export const correct = (job: Job, { mill }: SettledJob, { found }: TouchOff): Job => found.reduce((j, { key, next }) => enterMeasured(j, mill, key, next), job);

export const enterTouch = (job: Job, key: TouchKey | 'paper', value: number | null): Job => ({ ...job, touch: { ...job.touch, [key]: value } });
export const usualPaper = rules.paper;
/** How far the tip stands in from the front edge to touch the top. */
export const inFromEdge = rules.inFrom;
