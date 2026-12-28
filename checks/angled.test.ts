import { angledLooks } from '@metal-made/advice';
import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { emptyJob, forNewPart, gcodeJob, levelSides, lookOf, planInput, readJob, settle, sideFor, simulatorInput, anglesTo, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan, poseAt, type Point } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { madeUpMills } from './made-up-mills';
import { catalogFiles } from './project';
import { slopedPocket, spool } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [real] = catalog.mills as [Mill];
const [tipping, flat] = madeUpMills as [Mill, Mill];
const SLOPE = 35;
const part = slopedPocket({ size: [18, 16, 15], angle: SLOPE, pocket: 6, depth: 4 });

function run(mill: Mill, improve: Partial<Job['improve']>) {
  const job: Job = { ...emptyJob, improve: { ...emptyJob.improve, ...improve } };
  const settled = settle(job, part, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  const made = plan(planInput(job, settled, part));
  const gcode = made.usable ? writeGcode(made, gcodeJob(settled, 'slope')) : '';
  const input = simulatorInput(settled, made);
  return { settled, made, gcode, input, result: simulate(gcode, input) };
}
type Run = ReturnType<typeof run>;
const codes = ({ issues }: Run['result']) => issues.map((i) => i.code);
/** How much stands on the slope beside the pocket, on average. */
function leftOnSlope({ made, result: { comparison } }: Run): number {
  const { mesh, off } = comparison;
  const [s, c] = [Math.sin((SLOPE * Math.PI) / 180), Math.cos((SLOPE * Math.PI) / 180)];
  const [x0, y0, , x1, y1, top] = made.part;
  const left: number[] = [];
  off.forEach((v, i) => {
    const [x, y, z] = [0, 1, 2].map((k) => mesh.positions[i * 3 + k]!) as Point;
    if (x > x0 + 1 && x < x1 - 1 && y > y0 + 1 && y < y1 - 1 && Math.abs(-s * (y - y1) + c * (z - top)) < 0.3) left.push(v);
  });
  expect(left.length).toBeGreaterThan(50);
  return left.reduce((a, b) => a + Math.abs(b), 0) / left.length;
}

describe.each([['the real mill', real], ['a mill that turns another way', tipping]])('on %s', (_, mill) => {
  const off = run(mill, {});
  const on = run(mill, { angled: true });

  it('finds the slope and tilts the part square to it', () => {
    expect(on.settled.angled!.sides).toHaveLength(1);
    const [side] = on.settled.angled!.sides;
    const look = lookOf(side!.side.pose);
    expect(look[1]).toBeCloseTo(-Math.sin((SLOPE * Math.PI) / 180), 4);
    expect(look[2]).toBeCloseTo(Math.cos((SLOPE * Math.PI) / 180), 4);
    expect(on.made.sides.at(-1)!.side.angled).toBe(true);
  });
  it('makes the slope flat and reaches into the pocket, without a problem', () => {
    expect(on.result.issues.filter((i) => i.level === 'problem')).toEqual([]);
    expect(codes(on.result)).not.toContain('passes-close');
    expect(leftOnSlope(on)).toBeLessThan(leftOnSlope(off) / 3);
    expect(on.result.comparison.most).toBeLessThan(off.result.comparison.most - 1);
  });
  it('stops twice more, comes down slowly with the spindle off, and says to use caution', () => {
    const { stopCode } = mill.controller.toolChange;
    const stops = (g: string) => g.split('\n').filter((l) => l === stopCode).length;
    expect(stops(on.gcode)).toBe(stops(off.gcode) + 2);
    expect(on.gcode).toContain('USE CAUTION');
    expect(off.gcode).not.toMatch(/caution/i);
    const after = on.gcode.split('\n').slice(on.gcode.split('\n').findIndex((l) => l.includes('Caution, angled side')));
    expect(after.findIndex((l) => /^G1 Z\S+ F200$/.test(l))).toBeGreaterThan(0);
    expect(after.findIndex((l) => l.includes('M3'))).toBeGreaterThan(after.findIndex((l) => /^G1 Z\S+ F200$/.test(l)));
  });
});

it('warns when the tilted holder only just misses the vise', () => {
  const settled = settle(emptyJob, part, real, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  const input = simulatorInput(settled, plan(planInput(emptyJob, settled, part)));
  const [tool] = input.tools as [(typeof input.tools)[number]];
  const jaws = input.vise.box[5];
  const [towards, up] = [Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)];
  /** Brings the holder over the vise, with this much room above the jaws. */
  const issues = (room: number) => {
    const z = 10 - tool.stickOut;
    const y = (jaws + room - towards * 10) / up + tool.holder.radius;
    const gcode = `G21 G90\nG53 G0 Z0.\nT${tool.number} M6\nM0\nG0 A15. B0.\nG43 H${tool.number}\nS9000 M3\nG0 X0. Y${y.toFixed(3)}\nG1 Z${z.toFixed(3)} F300\nM30`;
    return simulate(gcode, { ...input, vise: { ...input.vise, guessed: false } }).issues.map((i) => `${i.code} ${i.moving} ${i.obstacle}`);
  };
  expect(issues(1)).toContain('passes-close holder vise');
  expect(issues(1)).not.toContain('hits holder vise');
  expect(issues(-1.5)).toContain('hits holder vise');
  expect(issues(4).filter((s) => s.includes('vise'))).toEqual([]);
});

it('leaves out an angle that was turned off, and tilts nothing on a mill that can’t', () => {
  const [found] = run(real, { angled: true }).settled.angled!.sides;
  const without = run(real, { angled: true, skipAngles: [found!.side.id] });
  expect(without.made.sides.some((s) => s.side.angled)).toBe(false);
  expect(without.gcode).toBe(run(real, {}).gcode);
  const { settled } = run(flat, { angled: true });
  expect([settled.canTilt, settled.angled]).toEqual([false, null]);
});

it('doesn’t take the facets of a curve for flat faces', () => {
  expect(angledLooks(spool, real.sides.map((s) => lookOf(sideFor(real, s).pose)))).toEqual({ looks: [], down: 0 });
});

it.each([['the real mill', real], ['a mill that turns another way', tipping]])('turns any direction above the table to the tool on %s', (_, mill) => {
  let reached = 0;
  for (let e = 0; e < 90; e += 15)
    for (let b = 0; b < 360; b += 25) {
      const [up, round] = [(e * Math.PI) / 180, (b * Math.PI) / 180];
      const look: Point = [Math.cos(up) * Math.cos(round), Math.cos(up) * Math.sin(round), Math.sin(up)];
      const angles = anglesTo(mill, look);
      if (!angles) continue;
      reached++;
      mill.turning.forEach(({ min, max }, k) => expect(angles[k]! >= min && angles[k]! <= max).toBe(true));
      lookOf(poseAt(mill, angles)).forEach((v, k) => expect(v).toBeCloseTo(look[k]!, 4));
    }
  expect(reached).toBe(6 * 15);
  expect(levelSides(mill.sides.map((s) => sideFor(mill, s))).length).toBeGreaterThan(0);
});

it('is off for every new part, and in jobs kept before it existed', () => {
  expect(emptyJob.improve.angled).toBe(false);
  expect(forNewPart({ ...emptyJob, improve: { ...emptyJob.improve, angled: true } }).improve.angled).toBe(false);
  const { angled, skipAngles, ...older } = emptyJob.improve;
  expect(readJob(JSON.stringify({ ...emptyJob, improve: older }))!.improve).toMatchObject({ angled, skipAngles });
});
