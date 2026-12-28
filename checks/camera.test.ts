import { readFileSync } from 'node:fs';
import { comparePart, practiceCamera, toGray } from '@metal-made/camera';
import { loadCatalog } from '@metal-made/catalog';
import { importPart } from '@metal-made/import';
import { emptyJob, planInput, settle, type SettledJob } from '@metal-made/job';
import { plan, poseAt, type Triangles } from '@metal-made/toolpath';
import { beforeAll, describe, expect, it } from 'vitest';
import { catalogFiles, root } from './project';

/** Pretend pictures of the finished sample part, compared with its design. */
describe('the finished sample part', () => {
  const mill = loadCatalog(catalogFiles()).mills.find((m) => m.cameraAngles)!;
  const ANGLES = mill.cameraAngles!.part;
  let settled: SettledJob;
  let placed: Triangles;
  const check = (short: number, angles: number[]) => {
    const camera = practiceCamera(settled.measured);
    const table = poseAt(mill, angles);
    const { jawTop, tableOffset } = settled.measured;
    return comparePart(camera.lens, camera.camera, table, placed, toGray(camera.part(placed, table, short)), camera.truth, jawTop - tableOffset);
  };
  beforeAll(async () => {
    const catalog = loadCatalog(catalogFiles());
    const file = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
    const part = await importPart('sample.stl', file, { stepReader: async () => null, maxTriangles: 1e6 });
    const { triangles } = part.bodies[0]!;
    settled = settle(emptyJob, triangles, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
    placed = plan(planInput(emptyJob, settled, triangles)).placed;
  }, 60_000);

  it('gives no false alarm when it is right', () => {
    for (const angles of ANGLES) expect(check(0, angles), angles.join()).toMatchObject({ clear: true, worst: null });
  }, 60_000);

  it('is noticed when one end is a millimetre short', () => {
    const noticed = ANGLES.map((a) => check(1, a).worst).filter((w) => w !== null);
    expect(noticed.length).toBeGreaterThan(0);
    const right = Math.max(...placed.filter((_, i) => i % 3 === 0));
    for (const w of noticed) {
      expect(w.on[0]).toBeGreaterThan(right - 7);
      expect(Math.abs(w.by - 1)).toBeLessThan(0.4);
    }
  }, 60_000);
});
