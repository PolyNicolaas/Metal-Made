import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { addClamp, emptyJob, emptyTool, enterClamp, gcodeJob, planInput, settle, setupSteps, measurementsFor, simulatorInput, type Job, type SettledTool } from '@metal-made/job';
import { simulate, type SimulatorInput } from '@metal-made/simulator';
import { plan, type Box } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { catalogFiles } from './project';
import { spool } from './shapes';

/** Deliberate mistakes that must never go unnoticed. */
const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];

function run(change: Partial<Job> = {}, improve: Partial<Job['improve']> = { post: true }) {
  const job: Job = { ...emptyJob, sideIds: mill.sides.map((s) => s.id), improve: { ...emptyJob.improve, ...improve }, ...change };
  const settled = settle(job, spool, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  const made = plan(planInput(job, settled, spool));
  const input = simulatorInput(settled, made);
  return { settled, made, gcode: writeGcode(made, gcodeJob(settled, 'spool')), input: { ...input, vise: { ...input.vise, guessed: false } } };
}
const say = (gcode: string, input: SimulatorInput) => simulate(gcode, input).issues.map((i) => [i.level, i.code, i.moving, i.obstacle, i.detail].filter(Boolean).join(' '));

describe('a part on a post', () => {
  const { gcode, input, made, settled } = run();
  const taller = (by: number): SimulatorInput => ({ ...input, vise: { ...input.vise, box: input.vise.box.map((v, k) => v + (k === 5 ? by : 0)) as Box } });
  const withClamp = (box: Box): SimulatorInput => ({ ...input, clamps: [{ name: '1', box }] });
  /** A cut from the front, straight across, with its lowest edge this high. */
  const across = (low: number, deep: number) => {
    const { diameter, number } = input.tools[0]!;
    const [x0, y0, , x1] = made.post!.box;
    return gcode.replace(/\nG49/, `\nG53 G0 Z0.\nG0 A0. B0.\nS9000 M3\nG43 H${number}\nG0 X${(x0 - 12).toFixed(3)} Y${(low + diameter / 2).toFixed(3)}\nZ${(-y0 + 20).toFixed(3)}\nG1 Z${(-y0 - deep).toFixed(3)} F300\nX${(x1 + 12).toFixed(3)}\nG53 G0 Z0.\nG49`);
  };

  it('is clean as planned, warns when the vise is a little taller, and stops the job when it is taller still', () => {
    expect(say(gcode, input)).toEqual([]);
    expect(say(gcode, taller(1.5))).toEqual(['warning passes-close holder vise']);
    expect(say(gcode, taller(4))).toContain('problem hits holder vise');
  });
  it('sees a clamp that is in the way, by its number, and one that is only just not', () => {
    const [x0, y0, x1, top] = [input.vise.box[0], input.vise.box[1], input.vise.box[3], input.vise.box[5]];
    expect(say(gcode, withClamp([x0, y0 - 5, input.table, x1, y0, top - 1]))).toEqual([]);
    expect(say(gcode, withClamp([x0, y0 - 5, input.table, x1, y0, top + 1.5]))).toEqual(['warning passes-close holder clamp 1']);
    expect(say(gcode, withClamp([x0, y0 - 5, input.table, x1, y0, top + 8]))).toContain('problem hits holder clamp 1');
  });
  it('names a cut into the post', () => {
    const issues = simulate(across(made.post!.box[2] + 2, 1), input).issues;
    expect(issues.find((i) => i.code === 'cuts-into-post')).toMatchObject({ level: 'problem' });
    expect(issues.find((i) => i.code === 'cuts-into-post')!.value).toBeCloseTo(1, 0);
    expect(say(across(made.post!.box[2] + 2, -1), input).join()).not.toContain('cuts-into-post');
  });
  it('stops a job that turns the table while the tool is in the blank', () => {
    const lines = gcode.split('\n');
    // a few moves into the first pass around the top of the blank
    const cut = lines.findIndex((l) => l.endsWith(`F${settled.tools[0]!.cutting.feed}`)) + 3;
    lines.splice(cut, 0, 'B10.');
    expect(say(lines.join('\n'), input)).toContain('problem turns-inside-stock');
  });
});

it('stops a job that works the tool too hard, or lets the part bend far', () => {
  const cutting = { ...emptyTool.cutting, feed: 700, spindle: 5000, plunge: 700, depthPerPass: 3 };
  const hard = run({ tools: [{ ...emptyTool, cutting }] }, {});
  const issues = say(hard.gcode, hard.input);
  for (const code of ['overloaded', 'bites-too-much', 'plunges-too-fast']) expect(issues).toContain(`problem ${code}`);
  const { gcode, input } = run();
  // the most that it moves at any moment, twisting on its post included
  const { value: bend } = simulate(gcode, { ...input, mostBend: 1e-6 }).issues.find((i) => i.code === 'bends')!;
  // a stricter limit also finds the waist of the part itself
  const softer = (times: number) => say(gcode, { ...input, mostBend: bend! / times }).filter((issue) => !issue.includes('part-bends'));
  expect([softer(1.5), softer(3)]).toEqual([['warning bends'], ['problem bends']]);
});

it('stops a job where the smooth shank rubs', () => {
  const { gcode, input } = run();
  const [tool] = input.tools;
  expect(say(gcode, { ...input, tools: [{ ...tool!, cuttingLength: 3 }] })).toContain('problem shank-rubs');
});

it('asks for everything outside the vise, and hands on only what is measured', () => {
  const settled = (job: Job) => settle(job, spool, mill, catalog);
  const looked = { ...emptyJob, done: { ...emptyJob.done, extras: true } };
  expect([settled(emptyJob).extrasChecked, settled(looked).extrasChecked]).toEqual([false, true]);
  let job = addClamp(looked);
  const { asked, extrasChecked } = settled(job);
  expect([extrasChecked, asked.all - settled(looked).asked.all, asked.guessed - settled(looked).asked.guessed]).toEqual([false, 5, 5]);
  const { stock } = plan(planInput(job, settled(job), spool));
  const passed = (j: Job) => simulatorInput(settled(j), { stock, bar: false, placed: spool, post: null }).clamps;
  expect(passed(job)).toEqual([]);
  for (const [key, value] of [['x', 10], ['y', 4], ['top', 30], ['left', 35], ['front', 63]] as const) job = enterClamp(job, mill, job.clamps[0]!.id, key, value);
  const table = -settled(job).measured.tableOffset;
  expect(passed(job)).toEqual([{ name: '1', box: [-10, 18, table, 0, 22, table + 30] }]);
  expect(setupSteps(job, measurementsFor(mill, job)).find((s) => s.id === 'extras')!.done).toBe(true);
});

it('suggests a tool that goes through the whole collet, as Penta asks', () => {
  const [{ tool, measured, mostStickOut }] = settle(emptyJob, spool, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' }).tools as [SettledTool];
  expect(tool.overallLength!.value - measured.stickOut).toBeGreaterThanOrEqual(18);
  expect(mostStickOut).toBe(20);
});
