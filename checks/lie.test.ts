import { advise } from '@metal-made/advice';
import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeGcode } from '@metal-made/gcode';
import { importPart } from '@metal-made/import';
import { adviceInput, emptyJob, facing, gcodeJob, lay, layAdvised, planInput, pointedTo, settle, simulatorInput, startAdvised, turnedBy, type Job } from '@metal-made/job';
import { simulate } from '@metal-made/simulator';
import { boxOf, move, plan, SAME, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { catalogFiles, root } from './project';
import { ring, slopedPocket } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [mill] = catalog.mills as [Mill];
const UP: Point = [0, 0, 1];
const DOWN: Point = [0, 0, -1];

const settled = (job: Job, part: Triangles) => settle(job, part, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
/** Everything the app does with a part once the person has laid it. */
function run(turned: Matrix, part: Triangles) {
  const start = lay(emptyJob, turned);
  const job = startAdvised(start, advise(adviceInput(start, settled(start, part), part, catalog)));
  const own = settled(job, part);
  const made = plan(planInput(job, own, part));
  const result = made.usable ? simulate(writeGcode(made, gcodeJob(own, 'part')), simulatorInput(own, made)) : null;
  return { job, own, made, result };
}
const problems = ({ made, result }: ReturnType<typeof run>) => [...made.findings, ...(result?.issues ?? [])].filter((f) => f.level === 'problem').map((f) => f.code);
/** The triangle of a part that points most in a direction, and is large. */
function triangleTo(part: Triangles, look: Point): number {
  let [best, at] = [-Infinity, 0];
  for (let i = 0; i < part.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = part.subarray(i, i + 9) as unknown as number[] as [number, number, number, number, number, number, number, number, number];
    const n: Point = [(by - ay) * (cz - az) - (bz - az) * (cy - ay), (bz - az) * (cx - ax) - (bx - ax) * (cz - az), (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)];
    const size = Math.hypot(...n);
    const score = (n[0] * look[0] + n[1] * look[1] + n[2] * look[2]) / size;
    if (score > best + 1e-6) [best, at] = [score, i / 9];
  }
  return at;
}

const small = (angle = 35) => slopedPocket({ size: [16, 14, 13], angle, pocket: 5, depth: 4 });
const leftOf = ({ made }: ReturnType<typeof run>) => made.findings.find((f) => f.code === 'material-left')?.values?.volume ?? 0;

it('cuts a pocket in a slope from above, once the slope points up', () => {
  const angle = 35;
  const part = small(angle);
  const slope: Point = [0, -Math.sin((angle * Math.PI) / 180), Math.cos((angle * Math.PI) / 180)];
  const asDrawn = run(SAME, part);
  const laid = run(pointedTo(SAME, facing(part, triangleTo(part, slope))!, UP), part);
  expect(problems(laid)).toEqual([]);
  expect(laid.own.sides.some((s) => s.angled)).toBe(false);
  expect(leftOf(laid)).toBeLessThan(leftOf(asDrawn) / 3);
  // it stands on an edge now, so the post has to grow into it
  expect(laid.own.post!.intoPart).toBeGreaterThan(0.1);
});

it('gives the same path after turning a part away and laying it back on its face', async () => {
  const bytes = new Uint8Array(readFileSync(`${root}apps/web/public/sample-bracket.stl`));
  const part = (await importPart('sample.stl', bytes, { stepReader: null as never, maxTriangles: 1e6 })).bodies[0]!.triangles;
  let away: Matrix = SAME;
  for (let i = 0; i < 400; i++) away = turnedBy(away, [Math.sin(i), Math.cos(i * 2), Math.sin(i * 3)], 7.3);
  const back = pointedTo(away, facing(move(part, away), triangleTo(part, DOWN))!, DOWN);
  // its face is level again, but the part still points another way, seen from above
  const straight = turnedBy(back, UP, (-Math.atan2(back[3], back[0]) * 180) / Math.PI);
  straight.forEach((v, i) => expect(v).toBeCloseTo(SAME[i]!, 5));
  const pathOf = (turned: Matrix) => {
    const job = lay(emptyJob, turned);
    return plan(planInput(job, settled(job, part), part));
  };
  const [before, after] = [pathOf(SAME), pathOf(straight)];
  expect(after.findings.map((f) => f.code)).toEqual(before.findings.map((f) => f.code));
  expect(after.seconds / before.seconds).toBeCloseTo(1, 2);
});

it('lays a part at an odd angle in a blank that fits around it, and cuts it without a problem', () => {
  const part = small();
  const turned = turnedBy(turnedBy(SAME, [1, 0, 0], 20), [0, 1, 0], -25);
  const b = boxOf(move(part, turned));
  const { own, ...odd } = run(turned, part);
  expect(own.partSize).toEqual([b[3] - b[0], b[4] - b[1], b[5] - b[2]]);
  expect(own.measured.stockX).toBeGreaterThan(b[3] - b[0]);
  expect(problems({ own, ...odd })).toEqual([]);
  expect(odd.result!.comparison.share).toBeGreaterThan(0.95);
});

it('stops a job that leaves a part standing on a corner without a post', () => {
  const part = small();
  const job: Job = { ...lay(emptyJob, turnedBy(turnedBy(SAME, [1, 0, 0], 45), [0, 1, 0], -35)), sideIds: mill.sides.map((s) => s.id) };
  const own = settled(job, part);
  const made = plan(planInput(job, own, part));
  expect(simulate(writeGcode(made, gcodeJob(own, 'part')), simulatorInput(own, made)).issues.find((i) => i.code === 'bends')?.level).toBe('problem');
});

it('offers to lay a slope up, and that comes out closer to the design', () => {
  const part = small();
  const adviceFor = (job: Job, of: Triangles) => advise(adviceInput(job, settled(job, of), of, catalog));
  const { lie } = adviceFor(emptyJob, part);
  const angle = (35 * Math.PI) / 180;
  [0, -Math.sin(angle), Math.cos(angle)].forEach((v, k) => expect(lie!.turn[6 + k]).toBeCloseTo(v, 3));
  const now = run(SAME, part);
  const then = run(layAdvised(emptyJob, lie!).turned, part);
  expect(problems(then)).toEqual([]);
  expect(then.result!.comparison.share).toBeGreaterThan(now.result!.comparison.share);
  // once it lies that way, there is nothing more to offer
  expect(adviceFor(then.job, part).lie).toBeNull();
});

it('does not offer to stand a ring on its edge, where its post would bend', () => {
  expect(advise(adviceInput(emptyJob, settled(emptyJob, ring), ring, catalog)).lie).toBeNull();
});
