import { readFileSync } from 'node:fs';
import { loadCatalog } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { emptyJob, gcodeJob, planInput, settle, simulatorInput, type Job, type SettledJob } from '@metal-made/job';
import { poseOf, simulate, stockMesh, type SimulatorInput } from '@metal-made/simulator';
import { HeightMap, plan, poseAt } from '@metal-made/toolpath';
import { beforeAll, describe, expect, it } from 'vitest';
import { catalogFiles, root } from './project';

/** The sample part, from file to gcode, with the real catalog. */
describe('the sample job', () => {
  let gcode = '';
  let made: ReturnType<typeof plan>;
  let settled: SettledJob;
  let input: SimulatorInput;
  let triangles: Float32Array;
  const catalog = loadCatalog(catalogFiles());
  const [mill] = catalog.mills;

  beforeAll(async () => {
    const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
    const part = await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 });
    triangles = part.bodies[0]!.triangles;
    const job: Job = { ...emptyJob, sideIds: mill!.sides.map((s) => s.id) };
    settled = settle(job, triangles, mill!, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
    made = plan(planInput(job, settled, triangles));
    gcode = writeGcode(made, gcodeJob(settled, 'Bracket (50%) é'));
    input = simulatorInput(settled, made);
  }, 60_000);

  it('can be used', () => {
    expect(made.findings.filter((f) => f.level === 'problem')).toEqual([]);
    expect(made.sides.length).toBeGreaterThan(1);
  });

  it('stops for the person after the tool is loaded and after every turn', () => {
    const lines = gcode.split('\n');
    expect(lines[lines.findIndex((l) => /^T\d+ M6$/.test(l)) + 1]).toBe(mill!.controller.toolChange.stopCode);
    lines.forEach((l, i) => {
      const cutsAfter = lines.slice(i).some((n) => /M3$/.test(n)); // the last turn only brings the table home
      if (/^G0 A\d/.test(l) && cutsAfter) expect(lines.slice(i + 1).find((n) => !n.startsWith('('))).toBe('M0');
    });
  });

  it('turns the table only after pulling back with the spindle off', () => {
    let spindle = false;
    let clear = false;
    for (const l of gcode.split('\n')) {
      if (/M3$/.test(l)) spindle = true;
      if (l === 'M5') spindle = false;
      if (l.startsWith('G53')) clear = true;
      if (/ A-?\d/.test(l) && !l.startsWith('(')) expect([spindle, clear]).toEqual([false, true]);
      if (/^(G[01] )?[XYZ]/.test(l)) clear = false;
    }
  });

  it('keeps comments free of what would confuse a controller', () => {
    for (const l of gcode.split('\n').filter((x) => x.startsWith('('))) expect(l).toMatch(/^\([^()%;]*\)$/);
    expect(gcode).toMatch(/^[\x20-\x7e\n]+$/);
    expect(gcode).not.toMatch(/undefined|NaN|\{/);
    expect(gcode.match(/^%$/gm)).toHaveLength(2);
  });

  it('gives every number a decimal point', () => {
    for (const l of gcode.split('\n').filter((x) => !x.startsWith('('))) expect(l).not.toMatch(/[XYZAB]-?\d+(?![\d.])/);
  });

  it('is not written for a plan with problems', () => {
    expect(() => writeGcode({ ...made, usable: false }, {} as never)).toThrow();
  });

  it('says at the top that its measurements are guesses', () => {
    expect(gcode.split('\n').slice(0, 5).join()).toContain(`DO NOT CUT. ${settled.guesses.length} measurements`);
  });

  describe('in the simulator', () => {
    const codes = (text: string, change: Partial<SimulatorInput> = {}) => simulate(text, { ...input, ...change }).issues.map((i) => i.code);

    it('runs clean and takes about as long as planned', () => {
      const run = simulate(gcode, input);
      expect(run.issues).toEqual([]);
      expect(run.seconds / made.seconds).toBeGreaterThan(0.9);
      expect(run.seconds / made.seconds).toBeLessThan(1.1);
    });

    it.each<[string, string, (g: string) => string]>([
      ['a spindle that never starts', 'cuts-with-spindle-off', (g) => g.replace(/^S\d+ M3$/gm, '')],
      ['a cut that goes too deep', 'cuts-into-part', (g) => g.replace(/^(G1 .*)Z([\d.]+)/gm, (_, start, z) => `${start}Z${(z - 2).toFixed(3)}`)],
      ['a fast move through the blank', 'rapid-through-stock', (g) => g.replace(/^G1 /gm, 'G0 ')],
      ['an unknown code', 'unknown-code', (g) => g.replace('G21', 'G21 G33')],
      ['a damaged line', 'unreadable-line', (g) => g.replace('G21', 'G21\nX1..2')],
      ['no units', 'no-units', (g) => g.replace('G21', '')],
      ['no tool length', 'no-tool-length', (g) => g.replace(/^G43.*$/gm, '')],
      ['no end', 'no-end', (g) => g.replace('M30', '')],
      ['a second tool', 'wrong-tool', (g) => g.replace('T1 M6', 'T2 M6')],
      ['a spindle that is too fast', 'spindle-speed', (g) => g.replace(/^S\d+/gm, 'S99999')],
      ['a move past the travel', 'past-travel', (g) => g.replace('M30', 'G53 G0 X500.\nM30')],
      ['a feed that is too fast', 'feed-too-fast', (g) => g.replace(/F\d+/, 'F99999')],
    ])('notices %s', (_, code, edit) => {
      expect(codes(edit(gcode))).toContain(code);
    });

    it('finds no fast move through a sliver when the travel stops a cut early', () => {
      const job: Job = { ...emptyJob, sideIds: ['front'], measured: { ...emptyJob.measured, stickOut: 36, toolOffset: -100 } };
      const short = settle(job, triangles, mill!, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
      const cut = plan(planInput(job, short, triangles));
      expect(cut.findings.map((f) => f.code)).toContain('limited-by-travel');
      expect(simulate(writeGcode(cut, gcodeJob(short, 'x')), simulatorInput(short, cut)).issues).toEqual([]);
    }, 30_000);

    it('notices a vise in the way, and says when its size is a guess', () => {
      const box: SimulatorInput['vise']['box'] = [-45, -45, input.table, 45, 45, input.stock[5]];
      expect(codes(gcode, { vise: { box, guessed: true } })).toContain('hits-guessed-vise');
      expect(codes(gcode, { vise: { box, guessed: false } })).toContain('hits');
    });

    it('notices a holder that comes too low', () => {
      const run = simulate(gcode, { ...input, tool: { ...input.tool, stickOut: 5 } });
      expect(run.issues.some((i) => i.code === 'hits' && i.moving === 'holder')).toBe(true);
    });
  });
});

it('planner and simulator agree on where every side points', () => {
  for (const mill of loadCatalog(catalogFiles()).mills) for (const { tilt, turn } of mill.sides) expect(poseOf(tilt, turn)).toEqual(poseAt(tilt, turn));
  poseOf(33, 71).forEach((v, i) => expect(v).toBeCloseTo(poseAt(33, 71)[i]!, 9));
});

it('draws what is left of a blank as a closed surface', () => {
  const heights = new HeightMap([0, 0, 0, 10, 10, 10], 0.25);
  heights.cut(0, 5, 6, 10, 5, 6, 2);
  const { positions, indices } = stockMesh([0, 0, 0, 10, 10, 10], [{ pose: [1, 0, 0, 0, 1, 0, 0, 0, 1], heights }], 40);
  let volume = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(indices[i + k]! * 3, indices[i + k]! * 3 + 3)) as [Float32Array, Float32Array, Float32Array];
    volume += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
  }
  expect(volume).toBeGreaterThan(820); // 1000 less a slot of 4 x 4 x 10
  expect(volume).toBeLessThan(860);
});
