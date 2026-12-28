import { stepFor } from '@metal-made/advice';
import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { emptyJob, emptyTool, gcodeJob, levelSides, planInput, plainCut, readJob, settle, sideFor, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { madeUpMills } from './made-up-mills';
import { catalogFiles } from './project';
import { spool } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [real] = catalog.mills as [Mill];
const [tipping, flat] = madeUpMills as [Mill, Mill];

function run(mill: Mill, improve: Partial<Job['improve']>, change: Partial<Job> = {}) {
  const job: Job = { ...emptyJob, sideIds: mill.sides.map((s) => s.id), improve: { ...emptyJob.improve, ...improve }, ...change };
  const settled = settle(job, spool, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  const made = plan(planInput(job, settled, spool));
  const gcode = made.usable ? writeGcode(made, gcodeJob(settled, 'spool')) : '';
  const input = simulatorInput(settled, made);
  return { job, settled, made, gcode, input, result: simulate(gcode, input) };
}
const codes = ({ issues }: ReturnType<typeof simulate>) => issues.map((i) => i.code);

/** How much stays on the hidden waist, in mm on average. */
function leftOnWaist({ result: { comparison }, made }: ReturnType<typeof run>): number {
  const { mesh, off } = comparison;
  const left = [...off].filter((_, i) => mesh.positions[i * 3 + 2]! > made.part[2] + 4 && mesh.positions[i * 3 + 2]! < made.part[2] + 11).map((v) => Math.abs(v));
  return left.reduce((a, b) => a + b, 0) / left.length;
}

describe.each([['the real mill', real], ['a mill that turns another way', tipping]])('on %s', (_, mill) => {
  const before = run(mill, {});
  const after = run(mill, { post: true, steps: true });

  it('small turns make a waist round', () => {
    expect(after.settled.sides.some((s) => s.between)).toBe(true);
    // very fine finishing passes leave little for the small turns to do, so these are coarser
    const tools = [{ ...emptyTool, cutting: { ...emptyTool.cutting, finishDepth: 0.5 } }];
    const [plain, turning] = [run(mill, {}, { tools }), run(mill, { post: true, steps: true }, { tools })];
    expect(leftOnWaist(turning)).toBeLessThan(leftOnWaist(plain) * 0.85);
    expect(after.result.comparison.share).toBeGreaterThan(0.95);
  });
  it('a post keeps the holder off the vise, holds, and is not cut away', () => {
    expect(codes(after.result)).toEqual([]);
    expect(after.made.post).not.toBeNull();
    expect(after.result.bend).toBeGreaterThan(0);
    expect(after.result.bend).toBeLessThan(after.input.mostBend);
    expect(after.settled.measured.stockZ).toBeGreaterThan(before.settled.measured.stockZ);
  });
  it('stops once at every chosen side, and not at the small turns, and once above the blank', () => {
    const stops = (g: string) => g.match(new RegExp(`^${mill.controller.toolChange.stopCode}$`, 'gm'))!.length;
    expect(stops(after.gcode)).toBe(2 + after.made.sides.filter((s) => !s.side.between).length);
    expect(after.made.sides.filter((s) => s.side.between).length).toBeGreaterThan(4);
  });
  it('turned off, the job is what it was', () => {
    const plain = plainCut(after.job);
    const settled = settle(plain, spool, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
    expect(writeGcode(plan(planInput(plain, settled, spool)), gcodeJob(settled, 'spool'))).toBe(before.gcode);
  });
});

it('stops at the first small turn when no side was looked at before it', () => {
  const { gcode } = run(real, { post: true, steps: true, stepAngle: 45 }, { sideIds: [] });
  expect(gcode.match(/Check: the table must stand at/g)).toHaveLength(1);
});
it('a mill that turns nothing leaves the small turns out, and says the post is not shaped', () => {
  const { settled, made } = run(flat, { post: true, steps: true });
  expect(settled.canStep).toBe(false);
  expect(settled.steps).toBeNull();
  expect(made.findings.map((f) => f.code)).toContain('post-not-shaped');
});
it('says when the measured blank is too short for the post', () => {
  const { made } = run(real, { post: true }, { measured: { ...emptyJob.measured, stockZ: 24 } });
  expect(made.findings.map((f) => f.code)).toContain('post-too-short');
});
it('the simulator warns about a thin post, and stops a job that cuts the part loose', () => {
  const thin = run(real, { post: true, postWidth: 3 });
  expect(codes(thin.result)).toContain('bends');
  const [x0, , , x1, y1] = thin.made.post!.box;
  // one more cut straight through the post
  const low = thin.made.part[2] - 4;
  const through = thin.gcode.replace('G49', `G53 G0 Z0.\nG0 A0. B0.\nS9000 M3\nG43 H1\nG0 X${(x0 - 20).toFixed(3)} Y${low.toFixed(3)}\nZ20.\nG1 Z${(-y1 - 10).toFixed(3)} F200\nX${(x1 + 20).toFixed(3)}\nG53 G0 Z0.\nG49`);
  expect(codes(simulate(through, thin.input))).toContain('cut-loose');
});
it('follows the chosen height of the post, and says when it is too low for the holder', () => {
  const [normal, low, high] = [null, 6, 25].map((postHeight) => run(real, { post: true, postHeight })) as [ReturnType<typeof run>, ReturnType<typeof run>, ReturnType<typeof run>];
  const tall = ({ made }: typeof normal) => made.post!.box[5] - made.post!.box[2];
  expect(tall(low)).toBeLessThan(tall(normal));
  expect(tall(high)).toBeGreaterThan(tall(normal));
  expect(high.settled.measured.stockZ).toBeGreaterThan(normal.settled.measured.stockZ);
  expect(low.made.findings.map((f) => f.code)).toContain('post-too-short');
  expect(normal.made.findings.map((f) => f.code)).not.toContain('post-too-short');
});
it('the simulator checks the cutting values that were chosen', () => {
  const cutting = { ...emptyTool.cutting, feed: 700, spindle: 5000, plunge: 700, depthPerPass: 3 };
  const hard = run(real, {}, { tools: [{ ...emptyTool, cutting }] });
  expect(codes(hard.result)).toEqual(expect.arrayContaining(['overloaded', 'bites-too-much', 'plunges-too-fast']));
  expect(hard.settled.tools[0]!.past).toEqual(expect.arrayContaining(['feed', 'plunge', 'depthPerPass']));
});
it('a slower spindle with the feed that follows it does not bite too much', () => {
  const slow = run(real, {}, { tools: [{ ...emptyTool, cutting: { ...emptyTool.cutting, spindle: 5000 } }] });
  expect(slow.settled.tools[0]!.past).toEqual([]);
  for (const code of ['bites-too-much', 'plunges-too-fast', 'overloaded']) expect(codes(slow.result)).not.toContain(code);
});
it('suggests a turn that follows from how round the part is', () => {
  const looks = levelSides(real.sides.map((s) => sideFor(real, s))).map((s) => [s.pose[6], s.pose[7], s.pose[8]] as [number, number, number]);
  const own = stepFor(spool, looks)!;
  expect(90 / own).toBeCloseTo(Math.round(90 / own), 9);
  expect(stepFor(spool.map((v) => v * 3), looks)!).toBeLessThan(own);
});
it('opens a job kept before there were improvements', () => {
  const { improve, ...old } = { ...emptyJob, tools: [emptyTool] };
  expect(readJob(JSON.stringify(old))!.improve).toEqual(improve);
});
