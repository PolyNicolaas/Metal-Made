import { advise } from '@metal-made/advice';
import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { adviceInput, emptyJob, gcodeJob, planInput, settle, simulatorInput, startAdvised, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan, trianglesOf, type Matrix } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { catalogFiles } from './project';
import { ring } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];
const settled = (job: Job) => settle(job, ring, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
const adviceFor = (job: Job) => advise(adviceInput(job, settled(job), ring, catalog));

it('stands a ring on a round post, and cuts it clean outside down to its lower edge', () => {
  const job = startAdvised(emptyJob, adviceFor(emptyJob));
  expect(job.improve.post).toBe(true);
  const own = settled(job);
  const made = plan(planInput(job, own, ring));
  expect(made.findings.filter((f) => f.level !== 'note')).toEqual([]);
  const [x0, , , x1] = made.post!.box;
  expect(made.post!.round).toBe(true);
  expect(x1 - x0).toBeGreaterThan(20.6);
  const { issues, comparison, bend } = simulate(writeGcode(made, gcodeJob(own, 'ring')), simulatorInput(own, made));
  expect(issues.filter((i) => i.level === 'problem')).toEqual([]);
  expect(bend).toBeLessThan(0.02);
  expect(comparison.share).toBeGreaterThan(0.95);
  const { positions: p } = comparison.mesh;
  const outside = [...comparison.off].filter((v, i) => !Number.isNaN(v) && Math.hypot(p[i * 3]!, p[i * 3 + 1]!) > 10);
  expect(Math.max(...outside)).toBeLessThan(0.2);
});

it('holds a ring that stands on its edge with a post that grows into it', () => {
  const turned: Matrix = [1, 0, 0, 0, 0, -1, 0, 1, 0];
  const advice = adviceFor({ ...emptyJob, turned });
  expect([advice.post, advice.postMissing]).toEqual([true, false]);
  const job: Job = { ...emptyJob, turned, improve: { ...emptyJob.improve, post: true } };
  const { width, intoPart } = settled(job).post!;
  expect(width).toBeGreaterThan(4);
  // not into the hole, which starts 2 mm up
  expect(intoPart).toBeGreaterThan(0.1);
  expect(intoPart).toBeLessThan(2);
});

it('does not advise a post that is too thin to hold a plate on its edge, and says so before anything is planned', () => {
  const plate = trianglesOf([0, 0, 0, 30, 2, 20]);
  const own = (job: Job) => settle(job, plate, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  expect(advise(adviceInput(emptyJob, own(emptyJob), plate, catalog)).post).toBe(false);
  const job: Job = { ...emptyJob, improve: { ...emptyJob.improve, post: true } };
  const { findings } = plan({ ...planInput(job, own(job), plate), canCutMaterial: false });
  expect(findings.map((f) => f.code)).toContain('post-no-room');
});
