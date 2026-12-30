import type { Advice } from '@metal-made/advice';
import { expect, it } from 'vitest';
import { adviceInput, emptyJob, facing, lay, pointedTo, turnedBy, emptyTool, followAdvice, forNewPart, hasMore, isLooselyHeld, plainCut, readJob, settle, startAdvised, suggestCutting, mayStop, isPast, type Job } from './index';
import type { Catalog, Material, Mill, Tool } from '@metal-made/catalog';

const v = (value: number) => ({ value });
const mill = {
  spindle: { min: 1000, max: 9000 },
  maxFeed: v(700),
  tableOffset: v(20),
  spindleFace: v(150),
  holders: ['h'],
  controller: { program: { turnWhileCutting: null } },
  centre: { x: v(0), y: v(0) },
  lies: { x: [1, 0, 0], z: [0, 1, 0] },
  turning: [{ about: [1, 0, 0] }, { about: [0, 1, 0] }],
  sides: [
    { id: 'over', name: 'Over', angles: [90, 0] },
    { id: 'near', name: 'Near', angles: [0, 0] },
  ],
} as unknown as Mill;
const material = { id: 'm', family: 'f', cuttingForce: v(20), stiffness: v(200), cutting: { referenceDiameter: v(3), spindle: v(10000), chipPerTooth: v(0.05), depthPerPass: v(1), sidewaysStep: v(0.4), rampAngle: v(5) } } as unknown as Material;
const tool = (diameter: number) => ({ id: `t${diameter}`, shape: 'flat-end-mill', diameter: v(diameter), flutes: v(1), cuttingLength: v(10), shankDiameter: v(diameter), overallLength: v(50) }) as unknown as Tool;
const catalog = { mills: [mill], materials: [material], tools: [tool(3), tool(6)], holders: [{ id: 'h', length: v(50), nutRadius: v(10), grip: v(10) }] } as unknown as Catalog;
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
  const s = settled({ measured: { ...emptyJob.measured, stockTop: 50, stockZ: 20 }, tools: [{ ...emptyTool, measured: { stickOut: 30, offset: null } }] });
  expect(s.tools[0]!.measured.offset).toBe(50 + 30 - 150);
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

it('gives every tool its own number, and keeps the ones the person chose', () => {
  const { tools } = settled({ tools: [{ ...emptyTool, toolId: 't6' }, { ...emptyTool, number: 1 }, { ...emptyTool, toolId: 't3' }] });
  expect(tools.map((t) => t.number)).toEqual([2, 1, 3]);
  expect(tools.map((t) => t.tool.id)).toEqual(['t6', 't3', 't3']);
});

it('counts what is still a guess, tools included', () => {
  const one = settled({}).asked;
  expect(one.guessed).toBe(one.all);
  const two = settled({ tools: [emptyTool, { ...emptyTool, measured: { stickOut: 30, offset: null } }] }).asked;
  expect([two.all, two.guessed]).toEqual([one.all + 2, one.all + 1]);
});

it('opens a job kept before it could have several tools', () => {
  const { tools, ...rest } = emptyJob;
  const { cutting } = tools[0]!;
  const old = { ...rest, toolId: 't3', holderId: 'h', toolNumber: 4, cutting: { ...cutting, feed: 300 }, measured: { ...rest.measured, stockX: 40, stickOut: 31, toolOffset: -70 } };
  const job = readJob(JSON.stringify(old))!;
  expect(job.measured.stockX).toBe(40);
  expect(job.tools).toEqual([{ toolId: 't3', holderId: 'h', number: 4, measured: { stickOut: 31, offset: -70 }, cutting: { ...cutting, feed: 300 }, readings: emptyTool.readings, fitted: false }]);
});

const spots = { points: new Float32Array(), volume: 0, count: 0 };
const advice: Advice = { lie: null, addSides: ['near'], tool: null, post: true, postMissing: false, step: 15, corner: [0, 0, 0], details: { tight: spots, tightTool: null, hidden: spots } };
it('starts a new part with the sides, post and steps it needs, and never turns a choice off', () => {
  const job = startAdvised(emptyJob, advice);
  expect([job.asAdvised, job.sideIds, job.improve.post, job.improve.steps]).toEqual([false, ['near'], true, true]);
  expect(hasMore(job, { ...advice, addSides: [] })).toBe(false);
  expect(startAdvised(job, { ...advice, addSides: ['near'], post: false, step: null })).toEqual(job);
  // a job still opens when the advice can't be worked out
  expect(startAdvised(emptyJob, null)).toEqual({ ...emptyJob, asAdvised: false });
  expect(forNewPart(job).asAdvised).toBe(true);
});
it('looks at the part once more when the advice changes the tool or how it lies', () => {
  const turn = [1, 0, 0, 0, 0, -1, 0, 1, 0] as const;
  const job = followAdvice({ ...emptyJob, asAdvised: false }, { ...advice, lie: { turn: [...turn], sides: ['near'], left: 1, leftNow: 9, stepped: 0, steppedNow: 0, intoPart: 0, intoPartNow: 0, bend: 0, bendNow: 0, fitsNow: true }, tool: { id: 't1', left: 0, leftNow: 9 } });
  expect([job.asAdvised, job.turned, job.sideIds, job.tools[0]!.toolId]).toEqual([true, [...turn], ['near'], 't1']);
  expect(followAdvice(emptyJob, advice)).toEqual(startAdvised(emptyJob, advice));
});
it('names the cutting values that go past the advice', () => {
  const catalog = { materials: [material], tools: [tool(3)], holders: [{ id: 'h', length: v(20), nutRadius: v(5), grip: v(10) }] } as unknown as Catalog;
  const past = (cutting: Partial<Job['tools'][number]['cutting']>, finish = true) =>
    settle({ ...emptyJob, finish, tools: [{ ...emptyTool, cutting: { ...emptyTool.cutting, ...cutting } }] }, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1]), mill, catalog).tools[0]!.past;
  expect(past({})).toEqual([]);
  expect(past({ depthPerPass: 0.5, feed: 100, spindle: 9000, sidewaysStep: 0.2 })).toEqual([]);
  expect(past({ depthPerPass: 2, finishStep: 0.8 })).toEqual(['depthPerPass', 'finishStep']);
  // the feed follows a slower spindle, so only a feed that stays behind bites too deep
  expect(past({ spindle: 5000 })).toEqual([]);
  expect(past({ spindle: 5000, feed: 450 })).toEqual(['feed']);
  expect(past({ finishStep: 0.8 }, false)).toEqual([]);
});
it('suggests a careful depth where the material has one, and warns only past the deepest advised', () => {
  const careful = { ...material, cutting: { ...material.cutting, carefulDepth: v(0.6), finishDepth: v(0.2) } } as unknown as Material;
  expect(suggestCutting(careful, tool(3), mill)).toMatchObject({ depthPerPass: 0.6, finishDepth: 0.2 });
  expect(suggestCutting(material, tool(3), mill)).toMatchObject({ depthPerPass: 1, finishDepth: 0.5 });
  const catalog = { materials: [careful], tools: [tool(3)], holders: [{ id: 'h', length: v(20), nutRadius: v(5), grip: v(10) }] } as unknown as Catalog;
  const past = (depthPerPass: number) => settle({ ...emptyJob, tools: [{ ...emptyTool, cutting: { ...emptyTool.cutting, depthPerPass } }] }, new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 1]), mill, catalog).tools[0]!.past;
  expect([past(0.9), past(1.1)]).toEqual([[], ['depthPerPass']]);
});

it('never plans with a tool that has a thin neck, and advises none that is made for another material or ends in another shape', () => {
  const ball = { ...tool(1), id: 'ball', shape: 'ball-end-mill' } as Tool;
  const long = { ...tool(1.5), id: 'long', reach: v(20) } as Tool;
  const other = { ...tool(2), cuts: { families: ['x'], from: 'made-up' } } as Tool;
  const twin = { ...tool(6), id: 'twin', cuts: { families: ['f'], from: 'made-up' } } as Tool;
  const more = { ...catalog, tools: [ball, long, other, tool(3), tool(6), twin] };
  const s = settle({ ...emptyJob, tools: [{ ...emptyTool, toolId: 'long' }] }, flat, mill, more, { tool: 't3' });
  expect(s.tools[0]!.tool.id).toBe('t3');
  const reaches = { ...mill, travel: { x: { min: -50, max: 50 }, y: { min: -50, max: 50 }, z: { min: -80, max: 0 } } } as unknown as Mill;
  expect(adviceInput(emptyJob, { ...s, mill: reaches }, flat, more).allTools.map((t) => t.id)).toEqual(['t3', 'twin']);
});

it('brings the passes of a round end closer together, leaves room under the part, and never tilts or turns with it', () => {
  const ball = { ...tool(3), id: 'ball', shape: 'ball-end-mill' } as Tool;
  const [square, round] = [tool(3), ball].map((o) => suggestCutting(material, o, mill)) as [ReturnType<typeof suggestCutting>, ReturnType<typeof suggestCutting>];
  // a ridge between two passes is as high as the round end rises halfway between them
  const ridge = (share: number) => 1.5 - Math.sqrt(1.5 ** 2 - ((share * 3) / 2) ** 2);
  expect(ridge(round.finishStep)).toBeLessThan(0.012);
  expect(ridge(round.sidewaysStep)).toBeLessThan(0.12);
  expect(round.finishDepth).toBeLessThan(square.finishDepth);
  expect(round.feed).toBe(square.feed);
  const both = { ...catalog, tools: [tool(3), ball] };
  const on = { ...emptyJob.improve, angled: true, around: true, steps: true };
  const using = (toolId: string) => settle({ ...emptyJob, improve: on, tools: [{ ...emptyTool, toolId }] }, flat, mill, both);
  expect(using('ball').measured.stockZ).toBeGreaterThan(using('t3').measured.stockZ);
  expect([using('ball').canTilt, using('ball').canTurnAround, using('ball').around]).toEqual([false, false, null]);
});

it('keeps enough of a tool in the holder, and notices when the person does not', () => {
  const short = { ...catalog, tools: [{ ...tool(3), overallLength: v(38.1) }] } as unknown as Catalog;
  const held = (stickOut: number | null) => settle({ ...emptyJob, tools: [{ ...emptyTool, measured: { stickOut, offset: null } }] }, flat, mill, short).tools[0]!;
  expect(held(null).measured.stickOut).toBe(28);
  expect([null, 28, 35].map((n) => isLooselyHeld(held(n)))).toEqual([false, false, true]);
});

it('keeps the bite of each tooth when the spindle speed changes', () => {
  const at = (cutting: Partial<Job['tools'][number]['cutting']>) => settled({ tools: [{ ...emptyTool, cutting: { ...emptyTool.cutting, ...cutting } }] }).tools[0]!;
  expect(at({ spindle: 6000 }).cutting).toMatchObject({ spindle: 6000, feed: 300, plunge: 100 });
  expect(at({ spindle: 6000 }).suggested.cutting.spindle).toBe(9000);
  expect(at({ feed: 150 }).cutting.plunge).toBe(50);
  expect(at({ feed: 690 }).cutting.plunge).toBe(150); // a faster feed doesn't go down faster
  expect([at({}).rubs, at({ feed: 300 }).rubs, at({ feed: 200 }).rubs]).toEqual([false, false, true]);
});

it('warns about a spindle that turns faster than suits the material', () => {
  const slow = { ...material, cutting: { ...material.cutting, spindle: v(5000) } } as unknown as Material;
  const tools = [{ ...emptyTool, cutting: { ...emptyTool.cutting, spindle: 8000 } }];
  expect(settle({ ...emptyJob, tools }, flat, mill, { ...catalog, materials: [slow] }).tools[0]!.past).toEqual(['spindle']);
});

it('turns a part to any angle and back without drifting', () => {
  const quarter = turnedBy(turnedBy(emptyJob.turned, [1, 0, 0], 45), [1, 0, 0], 45);
  expect(quarter).toEqual([1, 0, 0, 0, 0, -1, 0, 1, 0]);
  expect(turnedBy(quarter, [1, 0, 0], -90)).toEqual(emptyJob.turned);
});
it('points a face up or down, also one that points the other way now', () => {
  const triangle = new Float32Array([0, 0, 0, 0, 4, 0, 4, 0, 0]);
  const down = facing(triangle, 0)!;
  expect(down).toEqual([0, 0, -1]);
  expect(pointedTo(emptyJob.turned, down, [0, 0, -1])).toEqual(emptyJob.turned);
  expect(pointedTo(emptyJob.turned, down, [0, 0, 1])[8]).toBe(-1);
  expect(facing(new Float32Array(9), 0)).toBeNull();
});
it('chooses the sides again for a part that lies another way, but keeps its post', () => {
  const job = lay({ ...emptyJob, asAdvised: false, sideIds: ['near'], measured: { ...emptyJob.measured, stockX: 40, tableOffset: 21 }, improve: { ...emptyJob.improve, post: true, steps: true } }, [0, -1, 0, 1, 0, 0, 0, 0, 1]);
  expect([job.asAdvised, job.sideIds, job.improve.post, job.improve.steps]).toEqual([true, [], true, false]);
  expect(job.measured).toMatchObject({ stockX: null, tableOffset: 21 });
});

it('asks again if the opened part looks right for another part, and keeps the answer for the same one', () => {
  const said = { ...emptyJob, confirmed: true };
  expect(forNewPart(said).confirmed).toBe(false);
  expect(lay(said, [1, 0, 0, 0, 0, -1, 0, 1, 0]).confirmed).toBe(true);
  const { confirmed: _, ...old } = said;
  expect(readJob(JSON.stringify(old))!.confirmed).toBe(false);
});

it('checks thin places unless the person turned that off, and again for a new part', () => {
  const { thin, ...old } = emptyJob.improve;
  expect(thin).toBe(true);
  expect(readJob(JSON.stringify({ ...emptyJob, improve: old }))!.improve.thin).toBe(true);
  const off = { ...emptyJob, improve: { ...emptyJob.improve, thin: false } };
  expect(plainCut(off).improve.thin).toBe(false);
  expect(forNewPart(off).improve.thin).toBe(true);
});

it('the depth that could stop a job follows from the feed, and only what is past its limit warns', () => {
  const limits = (cutting: Partial<Job['tools'][number]['cutting']>) => settled({ tools: [{ ...emptyTool, cutting: { ...emptyTool.cutting, ...cutting } }] }).tools[0]!;
  const { limits: normal, suggested } = limits({});
  expect(normal.depthPerPass.stops).toBeGreaterThan(normal.depthPerPass.warns);
  expect(limits({ feed: suggested.cutting.feed * 2 }).limits.depthPerPass.stops).toBeCloseTo(normal.depthPerPass.stops! / 2);
  expect(isPast(normal.depthPerPass.warns, normal.depthPerPass)).toBe(false);
  expect(mayStop(100, normal.leaveWalls)).toBe(false); // the simulator never stops a job for it
});
