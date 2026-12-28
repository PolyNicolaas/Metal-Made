import { loadCatalog } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { emptyJob, emptyTool, gcodeJob, planInput, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate, type SimulatorInput } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { catalogFiles } from './project';
import { slopedPocket, turnedShape } from './shapes';

const catalog = loadCatalog(catalogFiles());
const mill = catalog.mills[0]!;
const BALL = 'ball-harvey-71408';
const FLAT = 'flat-1-8in';

function run(part: Float32Array, toolId: string, change: Partial<Job> = {}, material = 'machinable-wax') {
  const job: Job = { ...emptyJob, tools: [{ ...emptyTool, toolId }], ...change };
  const settled = settle(job, part, mill, catalog, { material });
  const made = plan(planInput(job, settled, part));
  const input = simulatorInput(settled, made);
  const gcode = made.usable ? writeGcode(made, gcodeJob(settled, 'part')) : '';
  return { settled, made, input, gcode, result: simulate(gcode, input) };
}
const codes = ({ issues }: ReturnType<typeof simulate>) => issues.map((i) => i.code);
const shaped = ({ tools: [tool], ...input }: SimulatorInput, round: boolean): SimulatorInput => ({ ...input, tools: [{ ...tool!, round }] });

/** A dome on a short upright wall. */
const dome = turnedShape([[7, 0], [7, 2], ...Array.from({ length: 20 }, (_, i): [number, number] => [7 * Math.cos(((i + 1) / 20.5) * (Math.PI / 2)), 2 + 7 * Math.sin(((i + 1) / 20.5) * (Math.PI / 2))])], 72);

describe('a dome', () => {
  const [round, flat] = [run(dome, BALL), run(dome, FLAT)];
  /** Share of the surface that is this close to the design. */
  const close = ({ result: { comparison } }: typeof round, by: number) => {
    const off = [...comparison.off].filter((v) => !Number.isNaN(v));
    return off.filter((v) => Math.abs(v) < by).length / off.length;
  };

  it('comes out clean, and smoother than with a flat end', () => {
    expect(codes(round.result)).toEqual([]);
    expect(round.made.findings).toEqual([]);
    expect(close(round, 0.05)).toBeGreaterThan(0.9);
    expect(close(round, 0.05)).toBeGreaterThan(close(flat, 0.05) + 0.1);
  });
  it('is cut to size down to its foot, because the round end goes below it', () => {
    const lowest = Math.min(...round.made.sides[0]!.path.flatMap((m) => (m.kind === 'stage' ? [] : [m.z])));
    expect(lowest).toBeCloseTo(round.made.part[2] - 3.175 / 2, 1);
  });
  it('the simulator sees when the tool in the spindle has another end than the job says', () => {
    expect(codes(simulate(round.gcode, shaped(round.input, false)))).toContain('cuts-into-part');
    expect(codes(simulate(flat.gcode, shaped(flat.input, true)))).toContain('not-to-size');
  });
  it('the simulator sees a path that is a little too low', () => {
    const lower = round.gcode.replace(/^(.*)Z(-?\d+\.\d*)/gm, (line, before: string, z: string) => (/G5\d/.test(before) ? line : `${before}Z${(Number(z) - 0.1).toFixed(3)}`));
    expect(codes(simulate(lower, round.input))).toContain('cuts-into-part');
  });
});

it('cuts slopes, a pocket and flat faces from several sides without a problem', () => {
  const { result, made } = run(slopedPocket(), BALL, { sideIds: ['front', 'back'], improve: { ...emptyJob.improve, post: true } });
  expect(result.issues.filter((i) => i.level === 'problem')).toEqual([]);
  expect(made.sides.length).toBeGreaterThan(1);
});

it('finishes what a flat tool left', () => {
  const { result, made } = run(dome, FLAT, { tools: ['flat-6mm', BALL].map((toolId) => ({ ...emptyTool, toolId })) });
  expect(codes(result)).toEqual([]);
  expect(made.sides.map((s) => s.tool)).toEqual([1, 2]);
});

it('warns when there is no room for the round end below the part', () => {
  const { made } = run(dome, BALL, { measured: { ...emptyJob.measured, stockZ: 17 } });
  expect(made.findings.map((f) => f.code)).toContain('round-foot');
});

it('makes no path with a round end in a material that takes narrow cuts', () => {
  const { made } = run(dome, 'ball-harvey-27908', {}, 'aluminium-6061');
  expect(made.usable).toBe(false);
  expect(made.findings.map((f) => f.code)).toContain('tool-not-for-material');
});

it('lets the simulator refuse a cut with a round end while the table turns, which it can’t follow', () => {
  const job: Partial<Job> = { sideIds: ['front', 'right', 'back', 'left'], improve: { ...emptyJob.improve, post: true, steps: true, stepAngle: 45, around: true } };
  const { gcode, input, made } = run(dome, FLAT, job);
  expect(made.around).not.toBeNull();
  expect(codes(simulate(gcode, shaped(input, true)))).toContain('turns-inside-stock');
});
