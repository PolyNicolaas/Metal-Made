import { expect, it } from 'vitest';
import { colletFor, madeForOther, mayCut, notPlannedFor, toolsThatFit, toolsToPlanWith, type Catalog, type Holder, type Material, type Mill, type Tool } from './index';

const holder = { id: 'h', collets: { sizes: [3, 4, 6], closes: 0.5, unit: 'mm', from: 'made-up' } } as unknown as Holder;
const tool = (shank: number, more: Partial<Tool> = {}) => ({ id: `t${shank}`, shape: 'flat-end-mill', shankDiameter: { value: shank }, ...more }) as unknown as Tool;
const mill = { holders: ['h'] } as unknown as Mill;
const reach = { value: 20, unit: 'mm', from: 'made-up' } as const;

it('finds the collet that holds a shank', () => {
  expect([3, 2.5, 3.6, 6].map((d) => colletFor(tool(d), holder))).toEqual([3, 3, 4, 6]);
  expect([2.4, 3.3, 8].map((d) => colletFor(tool(d), holder))).toEqual([null, null, null]);
  expect(colletFor(tool(8), { id: 'h' } as unknown as Holder)).toBeUndefined();
});

it('plans only with tools that fit the mill and have no thin neck, flat ends first', () => {
  const [ball, long] = [tool(4, { shape: 'ball-end-mill' }), tool(6, { reach })];
  const catalog = { holders: [holder, { id: 'other' }], tools: [ball, tool(3), long, tool(8)] } as unknown as Catalog;
  expect(toolsThatFit(catalog, mill).map((t) => t.id)).toEqual(['t4', 't3', 't6']);
  expect(toolsToPlanWith(catalog, mill).map((t) => t.id)).toEqual(['t3', 't4']);
  expect([ball, long, tool(3)].map(notPlannedFor)).toEqual([null, 'neck', null]);
});

it('takes narrow cuts only with a flat end that is made for the material', () => {
  const narrow = { family: 'metal', narrow: {} } as Material;
  const cuts = { families: ['metal'], from: 'made-up' };
  expect([tool(3), tool(3, { cuts }), tool(3, { cuts, shape: 'ball-end-mill' })].map((t) => mayCut(t, narrow))).toEqual([false, true, false]);
});

it('says when a tool is made for something else, but not when nobody knows', () => {
  const wax = { id: 'candle', family: 'wax' } as Material;
  const cuts = (...families: string[]) => tool(3, { cuts: { families, from: 'made-up' } });
  expect([cuts('metal'), cuts('metal', 'wax'), tool(3)].map((t) => madeForOther(t, wax))).toEqual([true, false, false]);
});
