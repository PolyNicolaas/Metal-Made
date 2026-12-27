import { expect, it } from 'vitest';
import { emptyJob, forNewPart, readJob, settle, suggestCutting, type Job } from './index';
import type { Catalog, Material, Mill, Tool } from '@metal-made/catalog';

const v = (value: number) => ({ value });
const mill = {
  spindle: { min: 1000, max: 9000 },
  maxFeed: v(700),
  tableOffset: v(20),
  spindleFace: v(150),
  holders: ['h'],
  sides: [
    { id: 'over', name: 'Over', tilt: 90, turn: 0 },
    { id: 'near', name: 'Near', tilt: 0, turn: 0 },
  ],
} as unknown as Mill;
const material = { id: 'm', cutting: { referenceDiameter: v(3), spindle: v(10000), chipPerTooth: v(0.05), depthPerPass: v(1), sidewaysStep: v(0.4), rampAngle: v(5) } } as unknown as Material;
const tool = (diameter: number) => ({ id: `t${diameter}`, diameter: v(diameter), flutes: v(1), cuttingLength: v(10) }) as unknown as Tool;
const catalog = { mills: [mill], materials: [material], tools: [tool(3), tool(6)], holders: [{ id: 'h', length: v(50), nutRadius: v(10) }] } as unknown as Catalog;
const flat = new Float32Array([0, 0, 0, 10, 0, 0, 10, 20, 5]);
const settled = (job: Partial<Job>) => settle({ ...emptyJob, ...job }, flat, mill, catalog);

it('scales chip and depth with the tool, within what the mill can do', () => {
  expect(suggestCutting(material, tool(3), mill)).toMatchObject({ spindle: 9000, feed: 450, plunge: 150, depthPerPass: 1 });
  expect(suggestCutting(material, tool(6), mill)).toMatchObject({ feed: 700, depthPerPass: 2 });
});

it('suggests a blank around the part the way it lies', () => {
  const { measured } = settled({}).suggested;
  expect([measured.stockX, measured.stockY]).toEqual([16, 26]);
  expect(measured.stockZ).toBeGreaterThan(5);
  expect(settled({ turned: [0, -1, 0, 1, 0, 0, 0, 0, 1] }).measured.stockX).toBe(26);
});

it('follows a measured number instead of its guess', () => {
  const s = settled({ measured: { ...emptyJob.measured, stickOut: 30, stockTop: 50, stockZ: 20 } });
  expect(s.measured.toolOffset).toBe(50 + 30 - 150);
  expect(s.measured.jawTop).toBeGreaterThan(30); // the blank's underside
  expect(s.measured.jawTop).toBeLessThan(50);
});

it('always cuts from above, then from the chosen sides', () => {
  expect(settled({}).sides.map((s) => s.id)).toEqual(['over']);
  expect(settled({ sideIds: ['near', 'gone'] }).sides.map((s) => s.id)).toEqual(['over', 'near']);
});

it('keeps what belongs to the mill when another part is opened', () => {
  const next = forNewPart({ ...emptyJob, sideIds: ['near'], measured: { ...emptyJob.measured, tableOffset: 21, stockX: 40 } });
  expect(next.sideIds).toEqual([]);
  expect(next.measured).toMatchObject({ tableOffset: 21, stockX: null });
});

it('reads back what it wrote, and nothing it does not understand', () => {
  expect(readJob(JSON.stringify(emptyJob))).toEqual(emptyJob);
  for (const text of [null, '', '{', '{}', JSON.stringify({ ...emptyJob, turned: [1] })]) expect(readJob(text)).toBeNull();
});
