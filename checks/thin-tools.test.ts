import { readFileSync } from 'node:fs';
import { loadCatalog } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { emptyJob, emptyTool, gcodeJob, planInput, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { catalogFiles, root } from './project';

/** Thin cutters often have a thicker shank, which must not run into what still stands around the cut. */
it.each([[['flat-2mm']], [['flat-6mm', 'flat-2mm', 'flat-1mm']]])('%s cut the sample without the shank hitting anything', async (ids) => {
  const catalog = loadCatalog(catalogFiles());
  const mill = catalog.mills[0]!;
  const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
  const { triangles } = (await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 })).bodies[0]!;
  const job: Job = { ...emptyJob, sideIds: ['front', 'back'], tools: ids.map((toolId) => ({ ...emptyTool, toolId })) };
  const settled = settle(job, triangles, mill, catalog, { material: 'machinable-wax' });
  const made = plan(planInput(job, settled, triangles));
  const run = simulate(writeGcode(made, gcodeJob(settled, 'sample')), simulatorInput(settled, made));
  expect(run.issues).toEqual([]);
}, 60_000);
