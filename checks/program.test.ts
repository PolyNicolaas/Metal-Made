import { readFileSync } from 'node:fs';
import { loadCatalog } from '@metal-made/catalog';
import { writeChangeTest, writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { emptyJob, emptyTool, gcodeJob, planInput, settle, sideFor, simulatorInput, type Job, type SettledJob } from '@metal-made/job';
import { poseOf, simulate, stockMesh, type SimulatorInput } from '@metal-made/simulator';
import { HeightMap, plan, poseAt } from '@metal-made/toolpath';
import { beforeAll, describe, expect, it } from 'vitest';
import { madeUpMills } from './made-up-mills';
import { catalogFiles, LONG_REACH, root } from './project';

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
    const job: Job = { ...emptyJob, sideIds: mill!.sides.map((s) => s.id), tools: [{ ...emptyTool, measured: { ...emptyTool.measured, stickOut: LONG_REACH } }] };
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

  it('keeps every line short enough for the mill, however long the name of the part is', () => {
    const long = writeGcode(made, gcodeJob(settled, 'Bracket '.repeat(60)));
    expect(Math.max(...long.split('\n').map((l) => l.length))).toBe(mill!.controller.maxLineLength.value);
    expect(long).toMatch(/^\(Bracket .*\.\.\.\)$/m);
    expect(long.split('\n').slice(2)).toEqual(gcode.split('\n').slice(2));
  });

  it('gives every number a decimal point', () => {
    for (const l of gcode.split('\n').filter((x) => !x.startsWith('('))) expect(l).not.toMatch(/[XYZAB]-?\d+(?![\d.])/);
  });

  it('is not written for a plan with problems', () => {
    expect(() => writeGcode({ ...made, usable: false }, {} as never)).toThrow();
  });

  it('says at the top that its measurements are guesses', () => {
    expect(gcode.split('\n').slice(0, 5).join()).toContain(`DO NOT CUT. ${settled.asked.guessed} measurements`);
  });

  describe('in the simulator', () => {
    const codes = (text: string, change: Partial<SimulatorInput> = {}) => simulate(text, { ...input, ...change }).issues.map((i) => i.code);

    it('runs clean and takes about as long as planned', () => {
      const run = simulate(gcode, input);
      // the planner says too that this part can't be finished from these sides
      expect(made.findings.map((f) => f.code)).toContain('material-left');
      // without a post the holder comes near the vise, which is only just clear of it
      expect(run.issues.map((i) => [i.code, i.moving, i.obstacle])).toEqual([['passes-close', 'holder', 'vise'], ['unfinished', undefined, undefined]]);
      expect(run.seconds / made.seconds).toBeGreaterThan(0.9);
      expect(run.seconds / made.seconds).toBeLessThan(1.1);
    });

    it.each<[string, string, (g: string) => string]>([
      ['a spindle that never starts', 'cuts-with-spindle-off', (g) => g.replace(/^S\d+ M3$/gm, '')],
      ['a cut that goes too deep', 'cuts-into-part', (g) => g.replace(/^(G1 .*)Z([\d.]+)/gm, (_, start, z) => `${start}Z${(z - 2).toFixed(3)}`)],
      ['a fast move through the blank', 'rapid-through-stock', (g) => g.replace(/^G1 /gm, 'G0 ')],
      ['an unknown code', 'unknown-code', (g) => g.replace('G21', 'G21 G33')],
      ['a damaged line', 'unreadable-line', (g) => g.replace('G21', 'G21\nX1..2')],
      ['a line with the same letter twice', 'unreadable-line', (g) => g.replace('G21', 'G21\nG0 X1. X2.')],
      ['a work offset the mill still has', 'stops-itself', (g) => g.replace('#5421', '[#5421 + 1]')],
      ['no units', 'no-units', (g) => g.replace('G21', '')],
      ['no tool length', 'stops-itself', (g) => g.replace(/^G43.*$/gm, '')],
      ['no tool length on a mill that can’t check it', 'no-tool-length', (g) => g.replace(/^G(43|4) .*$/gm, '')],
      ['no end', 'no-end', (g) => g.replace('M30', '')],
      ['a second tool', 'wrong-tool', (g) => g.replace('T1 M6', 'T2 M6')],
      ['a spindle that is too fast', 'spindle-speed', (g) => g.replace(/^S\d+/gm, 'S99999')],
      ['a move past the travel', 'past-travel', (g) => g.replace('M30', 'G53 G0 X500.\nM30')],
      ['a feed that is too fast', 'feed-too-fast', (g) => g.replace(/F\d+/, 'F99999')],
      ['a side that is never cut', 'unfinished', (g) => g.replace(/\(--- Front ---\)[^]*?(?=\(--- |G49)/, '')],
      ['a finish pass with no rough pass before it', 'overloaded', (g) => g.replace(/\(Rough\)[^]*?(?=\(Finish)/, '')],
      ['a feed twice as fast as advised', 'bites-too-much', (g) => g.replace(/F(\d+)/g, (_, f) => `F${f * 2}`)],
    ])('notices %s', (_, code, edit) => {
      expect(codes(edit(gcode))).toContain(code);
    });

    it('stops by itself when the mill has another length for the tool', () => {
      const run = simulate(gcode, { ...input, tools: input.tools.map((t) => ({ ...t, offset: t.offset + 1 })) });
      expect(run.issues.map((i) => i.code)).toContain('stops-itself');
      // before it came down, let alone cut
      expect(run.steps.some((s) => s.kind === 'feed')).toBe(false);
    });

    it('brings the tool down slowly the first time, with the spindle off, and stops above the blank', () => {
      const lines = gcode.split('\n');
      const down = lines.findIndex((l) => l.startsWith('G1 '));
      expect(lines[down]).toMatch(/^G1 Z[-\d.]+ F200$/);
      expect(lines[down + 1]).toMatch(/^\(MSG,The tip of T1 must now be 5 mm further out than the top face of the blank, and right in line with one of its corners/);
      expect(lines.slice(down + 2, down + 4)).toEqual(['M0', 'S10000 M3']);
      expect(lines.slice(0, down).some((l) => /M3$/.test(l))).toBe(false);
      const { steps } = simulate(gcode, input);
      const [x, y] = steps.find((s) => s.kind === 'feed')!.tip;
      expect([Math.abs(x), Math.abs(y)]).toEqual([input.stock[3], input.stock[4]].map((v) => expect.closeTo(v, 3)));
      expect(steps.find((s) => s.kind === 'feed')!.tip[2]).toBeCloseTo(input.stock[5] + 5, 3);
    });

    it('measures how close the result comes to the design', () => {
      const { comparison, load } = simulate(gcode, input);
      expect(comparison.share).toBeGreaterThan(0.95);
      expect(comparison.most).toBeLessThan(0.6);
      expect(comparison.off).toHaveLength(comparison.mesh.positions.length / 3);
      expect(load.share).toBeGreaterThan(0.5);
      expect(load.share).toBeLessThan(1.3);
    });

    it('finds no fast move through a sliver when the travel stops a cut early', () => {
      const job: Job = { ...emptyJob, sideIds: ['front'], tools: [{ ...emptyTool, measured: { stickOut: 36, offset: -100 } }] };
      const short = settle(job, triangles, mill!, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
      const cut = plan(planInput(job, short, triangles));
      expect(cut.findings.map((f) => f.code)).toContain('limited-by-travel');
      expect(simulate(writeGcode(cut, gcodeJob(short, 'x')), simulatorInput(short, cut)).issues.map((i) => i.code)).toEqual(['unfinished', 'not-to-size']);
    }, 30_000);

    it('notices a vise in the way, and says when its size is a guess', () => {
      const box: SimulatorInput['vise']['box'] = [-45, -45, input.table, 45, 45, input.stock[5]];
      expect(codes(gcode, { vise: { box, guessed: true } })).toContain('hits-guessed-vise');
      expect(codes(gcode, { vise: { box, guessed: false } })).toContain('hits');
    });

    it('notices a holder that comes too low', () => {
      const run = simulate(gcode, { ...input, tools: [{ ...input.tools[0]!, stickOut: 5 }] });
      expect(run.issues.some((i) => i.code === 'hits' && i.moving === 'holder')).toBe(true);
    });
  });
});

describe('a job with two tools', () => {
  const catalog = loadCatalog(catalogFiles());
  const mill = catalog.mills[0]!;
  let gcode = '';
  let test = '';
  let input: SimulatorInput;
  const simulated = (text: string, change: Partial<SimulatorInput> = {}) => simulate(text, { ...input, ...change }).issues.map((i) => i.code);

  beforeAll(async () => {
    const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
    const { triangles } = (await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 })).bodies[0]!;
    const job: Job = {
      ...emptyJob,
      sideIds: ['front'],
      tools: [
        { ...emptyTool, toolId: 'flat-6mm' },
        { ...emptyTool, toolId: 'flat-1-8in', measured: { stickOut: 30, offset: null } },
      ],
    };
    const settled = settle(job, triangles, mill, catalog, { material: 'machinable-wax' });
    const made = plan(planInput(job, settled, triangles));
    gcode = writeGcode(made, gcodeJob(settled, 'x'));
    test = writeChangeTest(gcodeJob(settled, 'x'), { side: sideFor(mill, mill.sides[0]!), height: settled.measured.stockTop + 20, approach: 10, feed: 200 });
    input = simulatorInput(settled, made);
  }, 60_000);

  it('runs clean from one file, with each tool loaded once', () => {
    expect(gcode.match(/^T\d+ M6$/gm)).toEqual(['T1 M6', 'T2 M6']);
    const run = simulate(gcode, input);
    expect(run.issues.map((i) => i.code)).toEqual(['unfinished']);
    expect(new Set(run.steps.filter((s) => s.kind === 'feed').map((s) => s.tool))).toEqual(new Set([0, 1]));
  });

  it.each<[string, string, (g: string) => string]>([
    ['a change without a stop', 'change-without-pause', (g) => g.replace('T2 M6\nM0', 'T2 M6').replace(/^M0\n(?=S|G54)/gm, '')],
    ['the length of the tool before', 'stops-itself', (g) => g.replace(/^G43 H2$/gm, '')],
    ['the length of the tool before on a mill that can’t check it', 'no-tool-length', (g) => g.replace(/^(G43 H2|G4 .*)$/gm, '')],
    ['the wrong length', 'wrong-tool', (g) => g.replace(/^G43 H2$/gm, 'G43 H1')],
    ['a change while the spindle turns', 'change-while-turning', (g) => g.replace('T2 M6', 'S5000 M3\nT2 M6')],
    ['a change down at the blank', 'change-too-low', (g) => g.replace('T2 M6', 'G53 G0 X0. Y0.\nG53 G0 Z-60.\nT2 M6')],
  ])('notices %s', (_, code, edit) => {
    expect(edit(gcode)).not.toBe(gcode);
    expect(simulated(edit(gcode))).toContain(code);
  });

  it.each([['bites-too-much', { bite: 0.5 }], ['plunges-too-fast', { plunge: 0.2 }]] as const)('notices when the program asks more of the tool than advised: %s', (code, share) => {
    const less = (t: SimulatorInput['tools'][number]) => ({ ...t, advised: { ...t.advised, ...Object.fromEntries(Object.entries(share).map(([k, v]) => [k, t.advised[k as 'bite' | 'plunge'] * v])) } });
    expect(simulate(gcode, { ...input, tools: input.tools.map(less) }).issues.map((i) => i.code)).toContain(code);
  });
  it('notices a shank that rubs on what the cutter left', () => {
    const run = simulate(gcode, { ...input, tools: input.tools.map((t) => ({ ...t, cuttingLength: 2 })) });
    expect(run.issues.map((i) => i.code)).toContain('shank-rubs');
  });
  it('notices a shank that is too thick for the cut', () => {
    const [first, second] = input.tools as [SimulatorInput['tools'][number], SimulatorInput['tools'][number]];
    const run = simulate(gcode, { ...input, tools: [first, { ...second, cuttingLength: 3, shankDiameter: 6 }] });
    expect(run.issues.some((i) => i.code === 'hits' && i.moving === 'shank')).toBe(true);
  });

  it('comes down slowly once with each tool, before its spindle starts', () => {
    const parts = gcode.split(/^T\d+ M6$/m).slice(1);
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      expect(part.match(/^\(MSG,.*comes down slowly/gm)).toHaveLength(1);
      expect(part.search(/^G1 Z\S+ F200$/m)).toBeGreaterThan(part.search(/^G4 P\[/m));
      expect(part.search(/ M3$/m)).toBeGreaterThan(part.search(/^G1 Z\S+ F200$/m));
    }
  });

  it('comes with a test that cuts nothing and stops both tips at the same height', () => {
    const { issues, steps } = simulate(test, input);
    expect(issues).toEqual([]);
    expect(test).not.toMatch(/M3$/m);
    const low = [0, 1].map((tool) => Math.min(...steps.filter((s) => s.tool === tool && s.kind === 'feed').map((s) => s.tip[2])));
    expect(low[0]).toBeCloseTo(input.stock[5] + 20, 3);
    expect(low[1]).toBeCloseTo(low[0]!, 3);
  });
});

it('planner and simulator agree on where every side points', () => {
  for (const mill of [...loadCatalog(catalogFiles()).mills, ...madeUpMills]) {
    for (const { angles } of mill.sides) expect(poseOf(mill, angles)).toEqual(poseAt(mill, angles));
    const askew = mill.turning.map((_, i) => 33 + 38 * i);
    poseOf(mill, askew).forEach((v, i) => expect(v).toBeCloseTo(poseAt(mill, askew)[i]!, 9));
  }
});

it('draws what is left of a blank as a closed surface', () => {
  const heights = new HeightMap([0, 0, 0, 10, 10, 10], 0.25);
  heights.cut(0, 5, 6, 10, 5, 6, 2);
  const { positions, indices } = stockMesh([0, 0, 0, 10, 10, 10], { views: [{ pose: [1, 0, 0, 0, 1, 0, 0, 0, 1], heights }], barrels: [] }, 40);
  let volume = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(indices[i + k]! * 3, indices[i + k]! * 3 + 3)) as [Float32Array, Float32Array, Float32Array];
    volume += (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) + a[1]! * (b[2]! * c[0]! - b[0]! * c[2]!) + a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) / 6;
  }
  expect(volume).toBeGreaterThan(820); // 1000 less a slot of 4 x 4 x 10
  expect(volume).toBeLessThan(860);
});
