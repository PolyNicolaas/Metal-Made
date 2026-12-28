import type { Mill } from '@metal-made/catalog';
import { expect, it } from 'vitest';
import { emptyJob, emptyTool, enterMeasured, enterReading, enterToolMeasured, enterToolReading, doubtsAbout, forNewPart, heldBy, laid, measurements, otherTool, setupSteps, unitSlip, type Job, type Measurement, type SettledJob } from './index';

const mill = { turning: [{}] } as unknown as Mill;
const flat = { turning: [] } as unknown as Mill;
const vise = (job: Job) => enterMeasured(enterReading(enterReading(job, mill, 'tableLeft', 17), mill, 'tableRight', 13), mill, 'viseX', 60);

it('works out the middle of the vise from the gaps beside it', () => {
  expect(enterReading(emptyJob, mill, 'tableLeft', 17).measured.viseCentreX).toBeNull();
  expect(vise(emptyJob).measured.viseCentreX).toBe(2);
});

it('works out the middle of the blank from the vise, and never from a guess', () => {
  const placed = enterReading(vise(emptyJob), mill, 'blankLeft', 10);
  expect(placed.measured.centreX).toBeNull(); // the blank's width is still a guess
  const wide = enterMeasured(placed, mill, 'stockX', 36);
  expect(wide.measured.centreX).toBe(2 - 30 + 10 + 18);
  // a correction further back moves it along
  expect(enterReading(wide, mill, 'tableLeft', 19).measured.centreX).toBe(1);
  // a number the person enters itself stays
  const own = enterMeasured(wide, mill, 'centreX', 5);
  expect([own.readings.blankLeft, enterMeasured(own, mill, 'viseX', 70).measured.centreX]).toEqual([null, 5]);
});

it('works out a tool length the way the maker does', () => {
  const inch = 25.4;
  let job = enterMeasured(emptyJob, mill, 'tableOffset', 0.8861 * inch);
  job = enterToolReading(enterToolReading(job, mill, 0, 'block', 3 * inch), mill, 0, 'touch', -0.9131 * inch);
  expect(job.tools[0]!.measured.offset! / inch).toBeCloseTo(-3.027, 4);
  // without a turning axis, zero is the table
  expect(enterToolReading(enterToolReading(emptyJob, flat, 0, 'block', 50), flat, 0, 'touch', -20).tools[0]!.measured.offset).toBe(-70);
  expect(enterToolReading(enterToolReading(emptyJob, mill, 0, 'block', 50), mill, 0, 'touch', -20).tools[0]!.measured.offset).toBeNull();
});

it('asks for the tool length again when the tool sticks out differently or is another one', () => {
  const job = enterToolMeasured(enterToolMeasured(emptyJob, 0, 'stickOut', 30), 0, 'offset', -70);
  expect(enterToolMeasured(job, 0, 'stickOut', 30).tools[0]!.measured.offset).toBe(-70);
  expect(enterToolMeasured(job, 0, 'stickOut', 31).tools[0]!.measured.offset).toBeNull();
  expect(otherTool(job.tools[0]!, 'x').measured).toEqual(emptyTool.measured);
});

it('asks for the blank again when the part is turned or another one is opened', () => {
  const placed = enterMeasured(enterReading(vise({ ...emptyJob, done: { ready: true, mount: true, level: true, clamp: true } }), mill, 'blankLeft', 10), mill, 'stockX', 36);
  for (const next of [laid(placed, emptyJob.turned), forNewPart(placed)]) {
    expect([next.measured.centreX, next.readings.blankLeft, next.done.clamp, next.measured.viseCentreX]).toEqual([null, null, false, 2]);
  }
});

it('lists every measurement once, with the vise after the tools', () => {
  const steps = setupSteps({ ...emptyJob, tools: [emptyTool, emptyTool] }, measurements);
  expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
  expect(steps.filter((s) => s.kind === 'measure').map((s) => s.key).sort()).toEqual([...measurements].sort());
  expect(steps.filter((s) => s.kind === 'measure-tool').length).toBe(4);
  const at = (id: string) => steps.findIndex((s) => s.id === id);
  expect(at('offset-2')).toBeLessThan(at('mount'));
  expect(at('clamp')).toBeLessThan(at('viseX'));
});

it('notices a number in the wrong unit', () => {
  expect([unitSlip(0.886, 21.3), unitSlip(560, 21.3), unitSlip(22.5, 21.3), unitSlip(3, 0), unitSlip(-2.7, -68)]).toEqual(['inches', 'millimetres', null, null, 'inches']);
});

it('notices numbers that can’t go together', () => {
  const measured = { stockX: 30, stockY: 30, stockZ: 40, stockTop: 50, jawTop: 20 } as Record<Measurement, number>;
  const about = (key: Measurement, change: Partial<Record<Measurement, number>>, guesses: Measurement[] = []) => {
    const m = { ...measured, ...change };
    return doubtsAbout(key, { measured: m, suggested: { measured: m }, guesses, partSize: [28, 28, 30] } as unknown as SettledJob).map((d) => d.code);
  };
  expect(about('stockTop', {})).toEqual([]);
  expect(about('stockX', { stockX: 27 })).toEqual(['too-small']);
  expect(about('stockTop', { stockTop: 35 })).toEqual(['below-table']);
  expect(about('stockTop', { stockTop: 65 })).toEqual(['not-held']);
  expect(about('jawTop', { jawTop: 55 })).toEqual(['jaws-above']);
  expect(about('stockTop', { stockTop: 65 }, ['jawTop'])).toEqual([]);
  expect(heldBy({ measured, guesses: [] } as unknown as SettledJob)).toBe(10);
});
