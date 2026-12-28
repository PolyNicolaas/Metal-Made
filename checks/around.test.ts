import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { emptyJob, forNewPart, gcodeJob, planInput, readJob, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { madeUpMills } from './made-up-mills';
import { catalogFiles } from './project';
import { turnedShape } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [real] = catalog.mills as [Mill];
const [tipping, flat] = madeUpMills as [Mill, Mill];
const part = turnedShape([[3.5, 0], [5, 2], [5, 5], [3, 7]], 48);

function run(mill: Mill, around: boolean, measured: Partial<Job['measured']> = {}) {
  const job: Job = { ...emptyJob, sideIds: mill.sides.map((s) => s.id), measured: { ...emptyJob.measured, ...measured }, improve: { ...emptyJob.improve, post: true, steps: true, stepAngle: 30, around } };
  const settled = settle(job, part, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  const made = plan(planInput(job, settled, part));
  const gcode = made.usable ? writeGcode(made, gcodeJob(settled, 'knob')) : '';
  const input = simulatorInput(settled, made);
  return { made, gcode, input, result: simulate(gcode, input) };
}
type Run = ReturnType<typeof run>;
const problems = ({ issues }: Run['result']) => issues.filter((i) => i.level === 'problem').map((i) => i.code);
/** How far the surface is from the design on average. */
function meanOff({ result: { comparison } }: Run): number {
  const known = [...comparison.off].filter((v) => !Number.isNaN(v));
  return known.reduce((a, b) => a + Math.abs(b), 0) / known.length;
}

describe.each([['the real mill', real, { centreX: 1.5, centreY: -1 }], ['a mill that turns another way', tipping, {}]])('on %s', (_, mill, measured) => {
  const off = run(mill, false, measured);
  const on = run(mill, true, measured);
  const lines = on.gcode.split('\n');
  const [start] = mill.controller.program.turnWhileCutting!.start as [string];
  const first = lines.indexOf(start);
  /** Only the last pass of the program, with every turning cut changed. */
  const altered = (edit: (line: string) => string) => {
    const sides = [lines.findIndex((l) => l.includes('---')), lines.findIndex((l) => l.includes('Turning while cutting'))] as const;
    return problems(simulate(lines.map((l, i) => (i > first && l.startsWith('G1') ? edit(l) : l)).filter((_, i) => i < sides[0] || i >= sides[1]).join('\n'), on.input));
  };

  it('comes nearer to the design, without a problem or a near miss', () => {
    expect(problems(on.result)).toEqual([]);
    expect(on.result.issues.map((i) => i.code)).not.toContain('passes-close');
    expect(on.result.steps.some((s) => s.kind === 'around')).toBe(true);
    // the flat top counts too, and stays as it was
    expect(meanOff(on)).toBeLessThan(meanOff(off) * 0.85);
  });
  it('changes nothing about the cuts before it', () => {
    expect(on.made.sides.map((s) => s.path)).toEqual(off.made.sides.map((s) => s.path));
    expect(off.made.around).toBeNull();
    expect(off.gcode).not.toMatch(/caution/i);
  });
  it('says to use caution, and turns once around with the spindle off before it cuts', () => {
    const { stopCode } = mill.controller.toolChange;
    const stops = (all: string[]) => all.filter((l) => l === stopCode).length;
    expect(on.gcode).toContain('USE CAUTION');
    expect(stops(lines)).toBe(stops(off.gcode.split('\n')) + 3);
    const title = lines.findIndex((l) => l.includes('Turning while cutting'));
    const before = lines.slice(title, first);
    const { letter } = mill.turning[on.made.around!.axis]!;
    const turned = before.findIndex((l) => l === `G0 ${letter}${on.made.around!.to}.`);
    expect(turned).toBeGreaterThan(0);
    expect(before.slice(0, turned).some((l) => l.includes('M3'))).toBe(false);
    expect(before.slice(turned).some((l) => l.includes('M3'))).toBe(true);
    expect(lines.slice(first)).toContain(mill.controller.program.turnWhileCutting!.end[0]);
  });
  it('is found out by the simulator when it goes too deep, too fast, or forgets how F counts', () => {
    // without the sides before it, this pass meets a whole blank, which is too much for the tool
    expect(altered((l) => l)).toEqual(['overloaded']);
    expect(altered((l) => l.replace(/Z(-?[\d.]+)/, (_, z) => `Z${(Number(z) - 0.3).toFixed(3)}`))).toContain('cuts-into-part');
    expect(altered((l) => l.replace(/F([\d.]+)/, (_, f) => `F${(Number(f) * 3).toFixed(3)}`))).toContain('feed-too-fast');
    expect(altered((l) => l.replace(/ F[\d.]+/, ''))).toContain('no-feed');
    lines[first] = '';
    expect(altered((l) => l)).toContain('turns-inside-stock');
  });
});

it('needs the small steps, and a mill that turns all the way around', () => {
  const settled = (mill: Mill, improve: Partial<Job['improve']>) => settle({ ...emptyJob, improve: { ...emptyJob.improve, around: true, ...improve } }, part, mill, catalog);
  expect(settled(real, { steps: true }).around).not.toBeNull();
  expect(settled(real, { steps: false }).around).toBeNull();
  expect(settled(flat, { steps: true })).toMatchObject({ around: null, canTurnAround: false });
  const still = { ...real, controller: { ...real.controller, program: { ...real.controller.program, turnWhileCutting: null } } };
  expect(settled(still, { steps: true })).toMatchObject({ around: null, canTurnAround: false });
});

it('is off for every new part, and in jobs kept before it existed', () => {
  expect(emptyJob.improve.around).toBe(false);
  expect(forNewPart({ ...emptyJob, improve: { ...emptyJob.improve, around: true } }).improve.around).toBe(false);
  const { around, ...older } = emptyJob.improve;
  expect(readJob(JSON.stringify({ ...emptyJob, improve: older }))!.improve.around).toBe(around);
});
