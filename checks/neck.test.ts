import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { emptyJob, gcodeJob, planInput, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { catalogFiles } from './project';
import { turnedShape } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];
const NECK = [4.5, 14.5] as const;
/** A round head on a neck this thick, on a wide foot. */
const headOn = (thick: number) => turnedShape([[7, 0], [7, 3], [thick / 2, 5], [thick / 2, 14], [6, 17], [6, 22]]);

function run(thick: number, thin = true) {
  const part = headOn(thick);
  const job: Job = { ...emptyJob, sideIds: mill.sides.map((s) => s.id), improve: { ...emptyJob.improve, post: true, thin } };
  const settled = settle(job, part, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  const made = plan(planInput(job, settled, part));
  return simulate(writeGcode(made, gcodeJob(settled, 'neck')), simulatorInput(settled, made));
}

it.concurrent('stops a job when a neck in the part is so thin that it gives way, and says where and when', () => {
  const { issues, seconds, bend } = run(3);
  const issue = issues.find((i) => i.code === 'part-bends')!;
  expect(issue.level).toBe('problem');
  expect(issue.value).toBeGreaterThan(bend);
  expect(issue.thin!.thick).toBeGreaterThan(2.5);
  expect(issue.thin!.thick).toBeLessThan(5);
  expect(issue.thin!.above).toBeGreaterThan(NECK[0]);
  expect(issue.thin!.above).toBeLessThan(NECK[1]);
  expect(issue.time).toBeGreaterThan(0);
  expect(issue.time).toBeLessThan(seconds);
  expect(issue.line).toBeGreaterThan(0);
});

it.concurrent('leaves a part with a thick neck alone', () => {
  const { issues, weakest } = run(9);
  expect(issues.filter((i) => i.code === 'part-bends' || i.code === 'bends' || i.code === 'cut-loose')).toEqual([]);
  expect(weakest!.bend).toBeLessThan(0.1);
});

it.concurrent('says nothing about a thin neck when the person turned that off', () => {
  const { issues, weakest } = run(3, false);
  expect(issues.filter((i) => i.level === 'problem' || i.code === 'part-bends')).toEqual([]);
  expect(weakest).toBeNull();
});
