import { loadCatalog, type Mill } from '@metal-made/catalog';
import { writeFiles, writePractice } from '@metal-made/gcode';
import { correct, emptyJob, emptyTool, enterMeasured, enterTouch, enterToolMeasured, gcodeJob, hasDoubts, heldIn, largeCorrection, laid, measurementsFor, planInput, readJob, setDone, settle, simulatorInput, touchKeys, touchOff, type Job, type TouchKey } from '@metal-made/job';
import { simulate, type SimulatorInput } from '@metal-made/simulator';
import { plan, type Box } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { madeUpMills } from './made-up-mills';
import { catalogFiles } from './project';
import { spool } from './shapes';

const catalog = loadCatalog(catalogFiles());
const [penta] = catalog.mills as [Mill];
const settled = (job: Job, mill = penta) => settle(job, spool, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });

/** Setup with every number entered, as the app would guess it. */
function measuredJob(mill: Mill, start: Job = emptyJob): Job {
  let job = start;
  for (const key of measurementsFor(mill, start)) job = enterMeasured(job, mill, key, settled(job, mill).measured[key]);
  const { stickOut, offset } = settled(job, mill).tools[0]!.measured;
  return enterToolMeasured(enterToolMeasured(job, 0, 'stickOut', stickOut), 0, 'offset', offset);
}

type Real = { x?: number; y?: number; top?: number; wider?: number; longer?: number };
/** What the mill would show for a blank that really stands somewhere else, or with a tool of another length. */
function touched(job: Job, mill: Mill, { x = 0, y = 0, top = 0, wider = 0, longer = 0 }: Real, withLength = true): Job {
  const now = settled(job, mill);
  const moved: Record<TouchKey, number> = { top: top + longer, level: top, left: -x + wider / 2, right: x + wider / 2, front: -y, back: y };
  return touchOff(now).touches.reduce((j, t) => {
    const read = t.at[t.axis] - t.toward * moved[t.key];
    return enterTouch(j, t.key, t.axis === 'z' && !withLength ? read + now.tools[0]!.measured.offset : read);
  }, job);
}
const bar = heldIn(emptyJob, catalog.fixtures[0]!.id);

describe.each([...catalog.mills, ...madeUpMills].map((mill) => [mill.name, mill] as const))('on the %s', (_, mill) => {
  const job = measuredJob(mill);
  it.each([true, false])('finds where the blank really is, whether or not the screen counts the tool (%s)', (withLength) => {
    const after = touched(job, mill, { x: 0.8, y: -0.6, top: 0.4 }, withLength);
    const off = touchOff(settled(after, mill));
    expect(off.doubts).toEqual([]);
    const m = settled(job, mill).measured;
    const next = Object.fromEntries(off.found.map((f) => [f.key, f.next]));
    expect(next.centreX).toBeCloseTo(m.centreX + 0.8, 3);
    expect(next.centreY).toBeCloseTo(m.centreY - 0.6, 3);
    expect(next.stockTop).toBeCloseTo(m.stockTop + 0.4, 3);
    // nothing can be saved with numbers that the mill says are wrong
    expect([off.corrected, hasDoubts(settled(after, mill))]).toEqual([false, true]);
    const right = correct(after, settled(after, mill), off);
    expect([touchOff(settled(right, mill)).corrected, hasDoubts(settled(right, mill))]).toEqual([true, false]);
    // a number that changes later makes them disagree again
    expect(hasDoubts(settled(enterMeasured(right, mill, 'stockTop', m.stockTop + 2), mill))).toBe(true);
  });
});

/**
 * The simulator knows where the blank is and how the mill moves, but nothing about touching. A tool sent to where the app
 * expects a touch must just miss the blank, and hit it a little further on.
 */
describe.each([['a block', emptyJob], ['a bar', bar]] as const)('where to touch %s, checked by the simulator', (_, start) => {
  let job = measuredJob(penta, start);
  if (start === emptyJob) job = enterMeasured(enterMeasured(job, penta, 'centreX', 2), penta, 'centreY', -1.5);
  const own = settled(job);
  const m = own.measured;
  const top = m.stockTop - m.tableOffset;
  const stock: Box = [m.centreX - m.stockX / 2, m.centreY - m.stockY / 2, top - m.stockZ, m.centreX + m.stockX / 2, m.centreY + m.stockY / 2, top];
  const input: SimulatorInput = simulatorInput(own, { stock, bar: own.bar !== null, placed: spool, post: null });
  const paper = 0.1;
  const run = (key: TouchKey, further: number) => {
    const t = touchOff(own).touches.find((o) => o.key === key)!;
    const at = { ...t.at, [t.axis]: t.at[t.axis] + t.toward * further };
    const start = { ...t.at, [t.axis]: t.at[t.axis] - t.toward * 8 };
    const n = (v: number) => v.toFixed(3);
    const [a, b] = t.side.angles as [number, number];
    // down beside the blank first, then toward it
    const lines = ['G21 G90 G94 G40 G17', 'G54', 'M5', 'G53 G0 Z0.', 'G53 G0 X63.5 Y63.5', 'T1 M6', 'M0', `G0 A${n(a)} B${n(b)}`, 'G43 H1', `G0 X${n(start.x)} Y${n(start.y)}`, `G1 Z${n(start.z)} F200.`, `G1 X${n(at.x)} Y${n(at.y)} Z${n(at.z)}`, 'G53 G0 Z0.', 'M30'];
    return simulate(lines.join('\n'), { ...input, goesOn: true }).issues.map((i) => i.code).filter((c) => c === 'cuts-with-spindle-off' || c === 'hits');
  };
  it.each(touchKeys)('%s', (key) => {
    expect(touchOff(own).touches.find((o) => o.key === key)!.reachable).toBe(true);
    // the simulator's grid is about half a millimetre
    expect(run(key, paper - 0.4)).toEqual([]);
    expect(run(key, paper + 0.7).length).toBeGreaterThan(0);
  });
});

describe('what the touches say against each other', () => {
  const job = measuredJob(penta);
  const codes = (real: Real, from = job) => touchOff(settled(touched(from, penta, real))).doubts.map((d) => d.code);
  it('notices a wrong tool length, which the mill can not see when it has the same wrong number', () => {
    expect(codes({ longer: 0.5 })).toEqual(['length']);
    expect(codes({ longer: 0.1 })).toEqual([]);
  });
  it('notices a blank of another size, and a touch in the wrong place', () => {
    expect(codes({ wider: 1 })).toEqual(['size-x']);
    expect(codes({ x: 9 })).toEqual(['far', 'far']);
  });
  it('notices a number in the other unit', () => {
    const left = touchOff(settled(job)).touches.find((t) => t.key === 'left')!;
    expect(touchOff(settled(enterTouch(job, 'left', left.at.x * 25.4))).doubts).toEqual([{ code: 'millimetres' }]);
  });
  it('says when the hand measurements are in doubt too', () => {
    const most = (real: Real) => largeCorrection(touchOff(settled(touched(job, penta, real))));
    expect([most({ x: 0.3 }), most({ x: 2 })]).toEqual([null, expect.closeTo(2, 3)]);
  });
  it('corrects only the height of a bar, and stops when it stands beside the middle', () => {
    const inBar = measuredJob(penta, bar);
    expect(touchOff(settled(touched(inBar, penta, { top: 0.4 }))).found.map((f) => f.key)).toEqual(['stockTop']);
    expect(codes({ x: 0.6 }, inBar)).toEqual(['off-centre']);
  });
  it('waits for every number in Setup, and starts again with another blank or tool length', () => {
    expect(touchOff(settled(emptyJob)).missing).toContain('offset');
    const all = touched(job, penta, {});
    for (const next of [laid(all, all.turned), setDone(all, 'clamp', true)]) expect(touchKeys.every((k) => next.touch[k] === null)).toBe(true);
    expect(enterToolMeasured(all, 0, 'offset', -70).touch).toMatchObject({ top: null, left: all.touch.left });
  });
  it('still opens a job from before there were touches', () => {
    const { touch: _, ...old } = { ...emptyJob, tools: [emptyTool] };
    expect(readJob(JSON.stringify(old))?.touch.top).toBeNull();
  });
});

describe('the corrected job', () => {
  const sides = penta.sides.map((s) => s.id);
  const run = (job: Job) => {
    const own = settled(job);
    const made = plan(planInput(job, own, spool));
    return { own, made, gcode: gcodeJob(own, 'spool'), input: simulatorInput(own, made) };
  };
  const wrong = { ...measuredJob(penta, { ...emptyJob, improve: { ...emptyJob.improve, post: true } }), sideIds: sides };
  const read = touched(wrong, penta, { x: 1.2, y: 0.9, top: 1.5 });
  const right = run(correct(read, settled(read), touchOff(settled(read))));

  it('cuts the part to size where the blank really is', () => {
    expect(right.made.usable).toBe(true);
    expect(simulate(writeFiles(right.made, right.gcode), right.input).issues.filter((i) => i.level === 'problem')).toEqual([]);
  });
  it('has a no-cut run that never comes near the blank, with every stop of the real one', () => {
    const practice = writePractice(right.made, right.gcode);
    const { issues, seconds } = simulate(practice, { ...right.input, goesOn: true });
    expect(issues.filter((i) => i.level === 'problem')).toEqual([]);
    expect(seconds).toBeLessThan(900);
    expect(practice).not.toMatch(/M3$/m);
    const stops = (g: string) => g.match(/^M0$/gm)!.length;
    expect(stops(practice)).toBe(stops(writeFiles(right.made, right.gcode).join('')));
  });
  it('has a no-cut run that the simulator stops when the blank stands higher than Setup says', () => {
    const higher: Box = [...right.input.stock];
    higher[5] += 8;
    const { issues } = simulate(writePractice(right.made, right.gcode), { ...right.input, stock: higher, goesOn: true });
    expect(issues.some((i) => i.level === 'problem')).toBe(true);
  });
});
