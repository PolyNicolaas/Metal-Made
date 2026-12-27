import { readFileSync } from 'node:fs';
import { loadCatalog } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { emptyJob, gcodeJob, planInput, settle, type Job } from '@metal-made/job';
import { plan } from '@metal-made/toolpath';
import { beforeAll, describe, expect, it } from 'vitest';
import { catalogFiles, root } from './project';

/** The sample part, from file to gcode, with the real catalog. */
describe('the sample job', () => {
  let gcode = '';
  let made: ReturnType<typeof plan>;
  const catalog = loadCatalog(catalogFiles());
  const [mill] = catalog.mills;

  beforeAll(async () => {
    const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
    const part = await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 });
    const triangles = part.bodies[0]!.triangles;
    const job: Job = { ...emptyJob, sideIds: mill!.sides.map((s) => s.id) };
    const settled = settle(job, triangles, mill!, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
    made = plan(planInput(job, settled, triangles));
    gcode = writeGcode(made, gcodeJob(settled, 'Bracket (50%) é'));
  }, 60_000);

  it('can be used', () => {
    expect(made.findings.filter((f) => f.level === 'problem')).toEqual([]);
    expect(made.sides.length).toBeGreaterThan(1);
  });

  it('stops for the person after the tool is loaded and after every turn', () => {
    const lines = gcode.split('\n');
    expect(lines[lines.findIndex((l) => /^T\d+ M6$/.test(l)) + 1]).toBe(mill!.controller.toolChange.stopCode);
    lines.forEach((l, i) => {
      const cutsAfter = lines.slice(i).some((n) => /M3$/.test(n)); // the last turn only brings the table home
      if (/^G0 A\d/.test(l) && cutsAfter) expect(lines.slice(i + 1).find((n) => !n.startsWith('('))).toBe('M0');
    });
  });

  it('turns the table only after pulling back with the spindle off', () => {
    let spindle = false;
    let clear = false;
    for (const l of gcode.split('\n')) {
      if (/M3$/.test(l)) spindle = true;
      if (l === 'M5') spindle = false;
      if (l.startsWith('G53')) clear = true;
      if (/ A-?\d/.test(l) && !l.startsWith('(')) expect([spindle, clear]).toEqual([false, true]);
      if (/^(G[01] )?[XYZ]/.test(l)) clear = false;
    }
  });

  it('keeps comments free of what would confuse a controller', () => {
    for (const l of gcode.split('\n').filter((x) => x.startsWith('('))) expect(l).toMatch(/^\([^()%;]*\)$/);
    expect(gcode).toMatch(/^[\x20-\x7e\n]+$/);
    expect(gcode).not.toMatch(/undefined|NaN|\{/);
    expect(gcode.match(/^%$/gm)).toHaveLength(2);
  });

  it('gives every number a decimal point', () => {
    for (const l of gcode.split('\n').filter((x) => !x.startsWith('('))) expect(l).not.toMatch(/[XYZAB]-?\d+(?![\d.])/);
  });

  it('is not written for a plan with problems', () => {
    expect(() => writeGcode({ ...made, usable: false }, {} as never)).toThrow();
  });
});
