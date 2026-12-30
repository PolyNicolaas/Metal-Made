import { readFileSync } from 'node:fs';
import { reachOf } from '@metal-made/advice';
import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeChangeTest, writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { emptyJob, emptyTool, gcodeJob, looksDown, planInput, settle, sideFor, simulatorInput, type Job } from '@metal-made/job';
import { simulate, stockMesh, type SimulatorInput } from '@metal-made/simulator';
import { plan, type Plan } from '@metal-made/toolpath';
import { beforeAll, describe, expect, it } from 'vitest';
import { madeUpMills } from './made-up-mills';
import { catalogFiles, LONG_REACH, root } from './project';

const catalog = loadCatalog(catalogFiles());
let sample: Float32Array;
beforeAll(async () => {
  const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
  sample = (await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 })).bodies[0]!.triangles;
});

function run(mill: Mill, sideIds: string[]) {
  const job: Job = { ...emptyJob, sideIds, tools: ['flat-6mm', 'flat-1-8in'].map((toolId) => ({ ...emptyTool, toolId, measured: { ...emptyTool.measured, stickOut: LONG_REACH } })) };
  const settled = settle(job, sample, mill, catalog, { material: 'machinable-wax' });
  const made = plan(planInput(job, settled, sample));
  const gcode = writeGcode(made, gcodeJob(settled, 'x'));
  return { settled, made, gcode, input: simulatorInput(settled, made) };
}

/** The same part on mills that hold, turn and cut it in another way, from data alone. */
describe.each(madeUpMills.map((mill) => [mill.name, mill] as const))('%s', (_, mill) => {
  let made: Plan;
  let gcode: string;
  let input: SimulatorInput;
  let settled: ReturnType<typeof run>['settled'];
  beforeAll(() => {
    ({ made, gcode, input, settled } = run(mill, mill.sides.map((s) => s.id)));
  }, 60_000);

  it('plans every side it has, and the simulator finds nothing but what these tools leave', () => {
    const cut = new Set(made.sides.map((s) => s.side.id));
    // a side without a cut has to say why
    const why = made.findings.filter((f) => ['nothing-left', 'limited-by-stick-out'].includes(f.code)).map((f) => f.side);
    for (const { id } of mill.sides) expect(cut.has(id) || why.includes(id), id).toBe(true);
    expect(cut.size).toBeGreaterThan(Math.min(1, mill.turning.length));
    const { issues, seconds } = simulate(gcode, input);
    // these tools leave a bit of the sample standing on every mill, and the last test compares how much.
    // without a post, the holder only just clears the vise
    expect(issues.map((i) => i.code).filter((c) => c !== 'not-to-size' && c !== 'passes-close')).toEqual(['unfinished']);
    expect(seconds / made.seconds).toBeGreaterThan(0.85);
    expect(seconds / made.seconds).toBeLessThan(1.15);
  });

  it('gets gcode in its own dialect', () => {
    const code = gcode.split('\n').filter((l) => !l.startsWith(';')).join('\n');
    for (const [word] of code.matchAll(/\b[GM]\d+/g)) expect(mill.controller.codes).toContain(word);
    const letters = mill.turning.map((t) => t.letter);
    for (const l of ['A', 'B', 'C']) expect(new RegExp(`\\b${l}-?\\d`).test(code)).toBe(letters.includes(l));
    expect(gcode).not.toMatch(/undefined|NaN|\{/);
  });

  it('gets a tool change test that runs clean', () => {
    const side = sideFor(mill, mill.sides.find((s) => looksDown(mill, s))!);
    const test = writeChangeTest(gcodeJob(settled, 'x'), { side, height: settled.measured.stockTop + 20, approach: 10, feed: 200 });
    expect(simulate(test, input).issues).toEqual([]);
  });

  it('has its limits checked', () => {
    const codes = (edit: (g: string) => string) => simulate(edit(gcode), input).issues.map((i) => i.code);
    expect(codes((g) => g.replace('M30', 'G53 G0 X9999.\nM30'))).toContain('past-travel');
    expect(codes((g) => g.replace('G55', 'G55 G64'))).toContain('unknown-code');
    expect(codes((g) => g.replace('M30', 'G0 A10.\nM30'))).toContain('unknown-code');
    expect(codes((g) => g.replaceAll('G43 H2', 'G43 H1'))).toContain('wrong-tool');
  });

  it('counts reach around the middle of its table', () => {
    for (const reach of reachOf(mill)) expect(reach).toBeGreaterThan(100);
  });
});

it('leaves the same part on every mill that cuts the same sides', () => {
  const sides = ['front', 'back', 'left'];
  const [mill] = catalog.mills;
  const left = (m: Mill) => {
    const { made, gcode, input } = run(m, sides);
    const issues = simulate(gcode, input).issues.filter((i) => i.code !== 'passes-close');
    const { positions, indices } = stockMesh(made.stock, { views: made.sides.map((s) => ({ pose: s.view, heights: s.heights })), barrels: [] }, 60);
    let sum = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(indices[i + k]! * 3, indices[i + k]! * 3 + 3)) as [Float32Array, Float32Array, Float32Array];
      sum += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
    }
    return { volume: sum, issues: issues.map((i) => [i.code, i.value]) };
  };
  const [other, own] = [left(madeUpMills[0]!), left(mill!)];
  expect(other.volume / own.volume).toBeCloseTo(1, 2);
  // the grid lies another way on the part, which shifts the leftovers by some hundredths
  expect(other.issues).toEqual([['unfinished', expect.closeTo(own.issues[0]![1] as number, 1)]]);
  expect(own.issues).toHaveLength(1);
}, 120_000);

it('says what a crash hits by the name in the mill’s file', () => {
  const [mill] = madeUpMills;
  const { gcode, input } = run(mill!, []);
  const crash = gcode.replace('M30', 'G53 G0 X150. Y-5.\nG53 G0 Z-150.\nM30');
  expect(simulate(crash, input).issues).toContainEqual(expect.objectContaining({ code: 'hits', obstacle: 'mill', detail: 'cradle housing' }));
}, 60_000);
