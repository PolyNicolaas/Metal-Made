import { readFileSync } from 'node:fs';
import { loadCatalog } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { emptyJob, emptyTool, gcodeJob, planInput, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { catalogFiles, LONG_REACH, root } from './project';

const catalog = loadCatalog(catalogFiles());
const mill = catalog.mills[0]!;
const SLOW = 180_000; // milliseconds

function run(triangles: Float32Array, toolIds: string[], sideIds: string[]) {
  const job: Job = { ...emptyJob, sideIds, tools: toolIds.map((toolId) => ({ ...emptyTool, toolId, measured: { ...emptyTool.measured, stickOut: LONG_REACH } })) };
  const settled = settle(job, triangles, mill, catalog, { material: 'machinable-wax' });
  const made = plan(planInput(job, settled, triangles));
  // a thin cutter can't always finish the part, which is not what these look for
  return simulate(writeGcode(made, gcodeJob(settled, 'part')), simulatorInput(settled, made)).issues.filter((i) => i.code !== 'unfinished');
}

/** A round part from its outline: radius and height, from the bottom up. */
function turned(outline: [radius: number, z: number][]): Float32Array {
  const parts = 48;
  const at = ([r, z]: [number, number], i: number) => [r * Math.cos((i * 2 * Math.PI) / parts), r * Math.sin((i * 2 * Math.PI) / parts), z];
  const out: number[] = [];
  for (let i = 0; i < parts; i++) {
    const [first, last] = [outline[0]!, outline.at(-1)!];
    out.push(0, 0, first[1], ...at(first, i + 1), ...at(first, i), 0, 0, last[1], ...at(last, i), ...at(last, i + 1));
    outline.slice(1).forEach((upper, k) => {
      const lower = outline[k]!;
      out.push(...at(lower, i), ...at(lower, i + 1), ...at(upper, i + 1), ...at(lower, i), ...at(upper, i + 1), ...at(upper, i));
    });
  }
  return Float32Array.from(out);
}

/** Thin cutters often have a thicker shank, which must not run into what still stands around the cut. */
it.each([[['flat-2mm']], [['flat-6mm', 'flat-2mm', 'flat-1mm']]])('%s cut the sample without the shank hitting anything', async (ids) => {
  const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
  const { triangles } = (await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 })).bodies[0]!;
  // a wide shank also has to stay off the deeper walls, which the simulator then finds too thick
  // and without a post the holder only just clears the vise
  expect(run(triangles, ids, ['front', 'back']).filter((i) => i.code !== 'not-to-size' && !(i.code === 'passes-close' && i.moving === 'holder'))).toEqual([]);
});

/** On a curve, cuts from other sides leave thin spikes that are easy to miss. */
it('cuts a dome from every side without the shank hitting anything', () => {
  const dome = turned([[12, 0], [12, 4], [10, 10], [6, 13], [0.1, 14]]);
  expect(run(dome, ['flat-6mm', 'flat-2mm'], ['front', 'right', 'back', 'left'])).toEqual([]);
}, SLOW);

it('cuts a ball without the shank hitting anything but a guessed vise', () => {
  const ball = turned(Array.from({ length: 13 }, (_, i) => [Math.max(0.05, 10 * Math.sin((i / 12) * Math.PI)), 10 - 10 * Math.cos((i / 12) * Math.PI)]));
  expect(run(ball, ['flat-1-8in', 'flat-1mm'], ['front', 'right', 'back', 'left']).filter((i) => i.level === 'problem')).toEqual([]);
}, SLOW);
