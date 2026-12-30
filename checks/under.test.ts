import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeFiles, writePractice } from '@metal-made/gcode';
import { emptyJob, emptyTool, gcodeJob, planInput, settle, simulatorInput, underInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan, type Triangles } from '@metal-made/toolpath';
import { expect, it } from 'vitest';
import { catalogFiles, LONG_REACH } from './project';
import { ring, turnedShape } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];
const RING: Job = { ...emptyJob, tools: [{ ...emptyTool, measured: { ...emptyTool.measured, stickOut: LONG_REACH } }], sideIds: ['front', 'back'], improve: { ...emptyJob.improve, post: true, steps: true, under: true } };
const settled = (job: Job, part: Triangles) => settle(job, part, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });

it('reaches the lower inside edge of a ring from below, with two programs that pass every check', () => {
  const own = settled(RING, ring);
  const input = planInput(RING, own, ring);
  const made = plan(input);
  const below = plan(underInput(own, input, made)!);
  expect([made, below].flatMap((p) => p.findings.filter((f) => f.level !== 'note'))).toEqual([]);
  // the jaws hold nothing that the first program cuts
  const lowest = Math.min(...below.sides.flatMap(({ path }) => path.flatMap((m) => (m.kind === 'stage' ? [] : [m.z]))));
  expect(lowest).toBeGreaterThan(below.stock[5] - (own.measured.stockTop - own.measured.jawTop));

  const job = gcodeJob(own, 'ring');
  const first = simulate(writeFiles(below, { ...job, half: 'under' }), { ...simulatorInput(own, below), goesOn: true });
  const files = writeFiles(made, { ...job, half: 'turned' });
  const run = (before: typeof first.left | null) => simulate(files, { ...simulatorInput(own, made), before });
  const [alone, both] = [run(null), run(first.left)];
  expect([...first.issues, ...both.issues].filter((i) => i.level === 'problem')).toEqual([]);
  // both runs without cutting stay clear of a whole blank
  for (const [p, half] of [[below, 'under'], [made, 'turned']] as const) expect(simulate(writePractice(p, { ...job, half }), { ...simulatorInput(own, p), goesOn: true }).issues.filter((i) => i.level === 'problem')).toEqual([]);
  expect(both.bend).toBeLessThan(0.02);
  const insideEdge = ({ comparison: { mesh, off } }: typeof both) => {
    const p = mesh.positions;
    return Math.max(...[...off].filter((v, i) => !Number.isNaN(v) && Math.hypot(p[i * 3]!, p[i * 3 + 1]!) < 10 && p[i * 3 + 2]! < made.part[2] + 1));
  };
  expect(insideEdge(alone)).toBeGreaterThan(0.25);
  expect(insideEdge(both)).toBeLessThan(0.15);
}, 120_000);

it('has the person turn the blank over between the two programs, and not again in a later file', () => {
  const part = turnedShape([[3, 4], [3, 0], [7, 0], [7, 8]]);
  const job: Job = { ...emptyJob, improve: { ...emptyJob.improve, under: true } };
  const own = settled(job, part);
  const input = planInput(job, own, part);
  const made = plan(input);
  const words = gcodeJob(own, 'cup');
  const below = plan(underInput(own, input, made)!);
  expect(writeFiles(below, { ...words, half: 'under' })[0]).toMatch(/Mark the left side[^\n]*\nM0/);
  const small = { ...words, half: 'turned' as const, mill: { ...mill, controller: { ...mill.controller, maxFileSize: { ...mill.controller.maxFileSize, value: 9_000 } } } };
  const files = writeFiles(made, small);
  expect(files.length).toBeGreaterThan(1);
  expect(files.map((f) => f.split('must now be turned over').length - 1)).toEqual([1, ...files.slice(1).map(() => 0)]);
});

it('makes one program for a part that is closed underneath, and leaves the blank as it was', () => {
  const part = turnedShape([[7, 0], [7, 8]]);
  const on: Job = { ...emptyJob, improve: { ...emptyJob.improve, under: true } };
  const [own, off] = [settled(on, part), settled(emptyJob, part)];
  expect(own.under).toEqual({ found: false });
  expect(own.measured).toEqual(off.measured);
  const input = planInput(on, own, part);
  expect(underInput(own, input, plan(input))).toBeNull();
});
