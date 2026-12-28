import { readFileSync } from 'node:fs';
import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeFiles, writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { emptyJob, emptyTool, gcodeJob, planInput, settle, simulatorInput, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { plan } from '@metal-made/toolpath';
import { beforeAll, describe, expect, it } from 'vitest';
import { catalogFiles, root } from './project';

const catalog = loadCatalog(catalogFiles());
const mill = catalog.mills[0]!;
const FIRST = { material: 'machinable-wax', tool: 'flat-1-8in' };
const codes = ({ issues }: ReturnType<typeof simulate>) => issues.map((i) => i.code);
let triangles: Float32Array;

function prepare(change: Partial<Job> = {}) {
  const job: Job = { ...emptyJob, materialId: 'aluminium-6061', sideIds: ['front'], ...change };
  const settled = settle(job, triangles, mill, catalog, FIRST);
  const made = plan(planInput(job, settled, triangles));
  return { settled, made, input: simulatorInput(settled, made) };
}

beforeAll(async () => {
  const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
  triangles = (await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 })).bodies[0]!.triangles;
});

describe('a job in aluminium', () => {
  let job: ReturnType<typeof prepare>;
  let gcode = '';
  let run: ReturnType<typeof simulate>;
  beforeAll(() => {
    job = prepare();
    gcode = writeGcode(job.made, gcodeJob(job.settled, 'x'));
    run = simulate(gcode, job.input);
  }, 180_000);

  it('starts with a tool made for aluminium', () => {
    expect(job.settled.tools[0]!.tool.cuts?.families).toContain('aluminium');
    expect(job.made.findings.filter((f) => f.level === 'problem')).toEqual([]);
  });
  it('never cuts wide, and finds nothing wrong but what one side can’t reach', () => {
    expect(codes(run).filter((c) => !['unfinished', 'not-to-size'].includes(c))).toEqual([]);
    expect(run.widest!.share).toBeGreaterThan(0.05);
    expect(run.widest!.share).toBeLessThan(0.2);
  });
  it('says at the top that it is a beta', () => {
    expect(gcode.split('\n').slice(0, 6).join()).toMatch(/beta/i);
  });
  it('notices a cut that is moved over into full stock', () => {
    // leaves out a third of the program, so the rest meets what it should have taken
    const lines = gcode.split('\n');
    const cuts = lines.flatMap((l, i) => (/^(G1 )?X/.test(l) ? [i] : []));
    const [from, to] = [cuts[Math.floor(cuts.length / 6)]!, cuts[Math.floor(cuts.length / 2)]!];
    expect(codes(simulate([...lines.slice(0, from), ...lines.slice(to)].join('\n'), job.input))).toContain('cuts-too-wide');
  });
  it('is split into files that each fit on the mill, and together do the same', () => {
    const most = Math.ceil(gcode.length * 0.6);
    const small: Mill = { ...mill, controller: { ...mill.controller, maxFileSize: { ...mill.controller.maxFileSize, value: most } } };
    const files = writeFiles(job.made, { ...gcodeJob(job.settled, 'x'), mill: small });
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      expect(file.length).toBeLessThanOrEqual(most);
      expect(codes(simulate(file, job.input))).not.toContain('no-end');
      expect(file).toMatch(/^M0$/m);
    }
    const parts = simulate(files, job.input);
    expect(codes(parts)).toEqual(codes(run));
    expect(parts.comparison.share).toBeCloseTo(run.comparison.share, 3);
    // the second file alone meets stock that the first one should have cut
    expect(codes(simulate(files[1]!, job.input))).toContain('cuts-too-wide');
  });
});

it('no path is made with a tool that is not known to suit aluminium', () => {
  const { made } = prepare({ tools: [{ ...emptyTool, toolId: 'flat-1-8in' }] });
  expect(made.usable).toBe(false);
  expect(made.findings.map((f) => f.code)).toContain('tool-not-for-material');
});
it('a step far past the advice is planned, but the simulator stops it', () => {
  const { made, settled, input } = prepare({ tools: [{ ...emptyTool, cutting: { ...emptyTool.cutting, sidewaysStep: 0.5 } }] });
  expect(codes(simulate(writeGcode(made, gcodeJob(settled, 'x')), input))).toContain('cuts-too-wide');
}, 180_000);
it('the table stays square and still in aluminium', () => {
  const { settled } = prepare({ improve: { ...emptyJob.improve, angled: true, around: true, steps: true } });
  expect([settled.angled, settled.around, settled.canTilt, settled.canTurnAround]).toEqual([null, null, false, false]);
}, 180_000);
