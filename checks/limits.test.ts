import { loadCatalog, madeForOther, mayCut, toolsToPlanWith, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { emptyJob, emptyTool, gcodeJob, isPast, mayStop, planInput, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan, trianglesOf } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { catalogFiles } from './project';
import { spool } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];

it.each(catalog.materials.map((m) => [m.id, m] as const))('nothing that is suggested for %s is past its own limits', (_, material) => {
  const block = trianglesOf([0, 0, 0, 30, 30, 15]);
  for (const tool of toolsToPlanWith(catalog, mill).filter((o) => mayCut(o, material) && !madeForOther(o, material))) {
    const { tools, post } = settle({ ...emptyJob, materialId: material.id, tools: [{ ...emptyTool, toolId: tool.id }], improve: { ...emptyJob.improve, post: true } }, block, mill, catalog);
    const { cutting, limits } = tools[0]!;
    const wrong = Object.entries(limits).filter(([k, limit]) => [isPast, mayStop].some((is) => is(cutting[k as keyof typeof cutting], limit)));
    expect([tool.id, wrong]).toEqual([tool.id, []]);
    expect([tool.id, mayStop(post!.width, post!.limits.width)]).toEqual([tool.id, false]);
  }
});

it('the simulator does not stop a job just before the red of a bar, and does stop one well past it', () => {
  const run = (depthPerPass: number | null, postWidth: number | null) => {
    const job: Job = { ...emptyJob, sideIds: mill.sides.map((s) => s.id), tools: [{ ...emptyTool, cutting: { ...emptyTool.cutting, depthPerPass } }], improve: { ...emptyJob.improve, post: true, postWidth } };
    const settled = settle(job, spool, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
    const made = plan(planInput(job, settled, spool));
    const { issues } = simulate(writeGcode(made, gcodeJob(settled, 'spool')), simulatorInput(settled, made));
    return { settled, problems: issues.filter((i) => i.level === 'problem').map((i) => i.code) };
  };
  const { settled } = run(null, null);
  const depth = settled.tools[0]!.limits.depthPerPass.stops!;
  const width = settled.post!.limits.width.stops!;
  expect(run(depth * 0.99, null).problems).toEqual([]);
  expect(run(depth * 1.5, null).problems).toContain('overloaded');
  expect(run(null, width * 1.01).problems).toEqual([]);
  expect(run(null, width * 0.55).problems).toContain('bends');
});
