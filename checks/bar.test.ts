import { advise } from '@metal-made/advice';
import { colletForBar, loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode, writePractice } from '@metal-made/gcode';
import { adviceInput, doubtsAbout, emptyJob, forNewMill, gcodeJob, hasDoubts, heldIn, jobSchema, measurementsFor, planInput, settle, setupSteps, simulatorInput, startAdvised, type Job, type Measurement } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { catalogFiles } from './project';
import { spool, turnedShape } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];
const fixture = catalog.fixtures[0]!;
const inBar = heldIn(emptyJob, fixture.id);
const settled = (job: Job, part = spool) => settle(job, part, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
const measured = (values: Partial<Job['measured']>): Job => ({ ...inBar, measured: { ...inBar.measured, ...values } });
const made = (job: Job, part = spool) => plan(planInput(job, settled(job, part), part));

describe('a round part from a bar in the collet', () => {
  const job = startAdvised(inBar, advise(adviceInput(inBar, settled(inBar), spool, catalog)));
  const own = settled(job);
  const planned = made(job);
  const gcode = writeGcode(planned, gcodeJob(own, 'spool'));
  const input = simulatorInput(own, planned);

  it('comes out to size, without anything touching the nut', () => {
    expect(planned.findings.filter((f) => f.level === 'problem')).toEqual([]);
    const { issues, comparison } = simulate(gcode, input);
    expect(issues.filter((i) => i.level === 'problem')).toEqual([]);
    expect(comparison.share).toBeGreaterThan(0.95);
  });
  it('has a run without cutting that stays clear of the bar and the nut', () => {
    expect(simulate(writePractice(planned, gcodeJob(own, 'spool')), { ...input, goesOn: true }).issues.filter((i) => i.level === 'problem')).toEqual([]);
  });
  it('is caught by the simulator when the nut stands higher than the job says', () => {
    const [x0, y0, z0, x1, y1, z1] = input.vise.box;
    const { issues } = simulate(gcode, { ...input, vise: { ...input.vise, guessed: false, box: [x0, y0, z0, x1, y1, z1 + 15] } });
    expect(issues.some((i) => i.obstacle === 'vise' && i.level === 'problem')).toBe(true);
  });
  it('has the tool look for the bar where there is one, not at the corner of a square', () => {
    const at = /^G0 X(-?[\d.]+) Y(-?[\d.]+)/m.exec(gcode)!.slice(1).map(Number);
    expect(Math.hypot(...at)).toBeLessThanOrEqual(own.measured.stockX / 2 + 0.01);
  });
});

it('suggests a sold size that the part fits in, long enough to hold and short enough to stay above the platform', () => {
  const { measured: m, bar } = settled(inBar);
  expect(fixture.collets.sizes).toContain(m.stockX);
  expect(m.stockX).toBeGreaterThan(bar!.least);
  expect(m.jawTop - (m.stockTop - m.stockZ)).toBeGreaterThanOrEqual(fixture.grip.value);
  expect(m.stockZ - m.stockTop).toBeLessThanOrEqual(fixture.below.value);
  expect(hasDoubts(settled(inBar))).toBe(false);
});

it.each<[string, Partial<Job['measured']>, string, Measurement, string]>([
  ['too thin for the part', { stockX: 13 }, 'part-outside-bar', 'stockX', 'part-in-bar'],
  ['too thick for the collet', { stockX: 27 }, 'bar-not-for-collet', 'stockX', 'bar-size'],
  ['so long that it hits the mill', { stockZ: 95, stockTop: 40 }, 'bar-too-low', 'stockZ', 'bar-low'],
  ['too short to hold', { stockZ: 45, stockTop: 40, jawTop: 4 }, 'bar-too-short', 'stockZ', 'bar-grip'],
])('refuses a bar that is %s, under Plan and in Setup', (_, values, code, key, doubt) => {
  const job = measured(values);
  expect(made(job).findings.filter((f) => f.level === 'problem').map((f) => f.code)).toContain(code);
  expect(doubtsAbout(key, settled(job)).map((d) => d.code)).toContain(doubt);
});

it('measures how thick a part is all round, not along X and Y', () => {
  // a square of 10 mm needs a bar as thick as its diagonal
  const square = turnedShape([[Math.hypot(5, 5), 0], [Math.hypot(5, 5), 12]], 4);
  expect(settled(inBar, square).bar!.least).toBeCloseTo(Math.hypot(10, 10), 1);
});

it('finds the collet for a bar', () => {
  expect([25.4, 25, 24.5, 12, 20, 27].map((d) => colletForBar(d, fixture))).toEqual([25.4, 25, 24.60625, 12.7, null, null]);
});

describe('the job', () => {
  it('asks nothing that the collet gives by itself', () => {
    const steps = setupSteps(inBar, measurementsFor(mill, inBar)).map((s) => s.id);
    expect(steps.filter((id) => /^(vise|centre|stockY)/.test(id))).toEqual([]);
    expect(steps).toEqual(expect.arrayContaining(['stockX', 'stockZ', 'mount', 'clamp', 'jawTop', 'stockTop']));
  });
  it('asks for everything again when something else holds the blank, but not for the table', () => {
    const before: Job = { ...emptyJob, measured: { ...emptyJob.measured, tableOffset: 21, stockX: 30, viseX: 60 }, done: { ...emptyJob.done, ready: true, mount: true } };
    const after = heldIn(before, fixture.id);
    expect(after.measured).toEqual({ ...emptyJob.measured, tableOffset: 21 });
    expect([after.done.ready, after.done.mount]).toEqual([true, false]);
    expect(heldIn(after, fixture.id)).toBe(after);
  });
  it('that was kept before there were bars is a block in the vise', () => {
    const { fixtureId: _, ...old } = emptyJob;
    expect(jobSchema.parse(old).fixtureId).toBeNull();
  });
  it('goes back to the vise on another mill, or when the fixture is gone', () => {
    expect(forNewMill(inBar).fixtureId).toBeNull();
    expect(settled({ ...inBar, fixtureId: 'gone' }).bar).toBeNull();
  });
});
