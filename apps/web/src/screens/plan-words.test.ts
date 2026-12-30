import { emptyJob, emptyTool, heldIn, measurementsFor, planInput, settle, setupSteps, type Job } from '@metal-made/job';
import { plan, trianglesOf, type Finding } from '@metal-made/toolpath';
import { describe, expect, it } from 'vitest';
import { readCatalog } from '../catalog';
import text from '../config/text.json';
import { nameOf, titleOf, wordsOf } from './setup-words';
import { changesFor, failureWords, findingWords, stepWords } from './plan-words';

const catalog = readCatalog();
const mill = catalog.mills[0]!;
const block = (x: number, y: number, z: number) => trianglesOf([0, 0, 0, x, y, z]);
const small = block(20, 16, 8);

function made(change: Partial<Job> = {}, part = small) {
  const job: Job = { ...emptyJob, ...change };
  const settled = settle(job, part, mill, catalog, { material: 'machinable-wax', tool: 'flat-1-8in' });
  const { findings } = plan(planInput(job, settled, part));
  return { job, settled, findings, problems: findings.filter((f) => f.level === 'problem') };
}
const measured = (values: Partial<Job['measured']>): Partial<Job> => ({ measured: { ...emptyJob.measured, ...values } });
const tool = (values: Partial<(typeof emptyTool)['measured']>, cutting: Partial<(typeof emptyTool)['cutting']> = {}, toolId: string | null = null) => ({ ...emptyTool, toolId, measured: { ...emptyTool.measured, ...values }, cutting: { ...emptyTool.cutting, ...cutting } });
/** Everything the person reads about the problems of a job. */
const told = ({ settled, problems }: ReturnType<typeof made>) => problems.map((f) => ({ ...findingWords(f, settled), change: changesFor(f, settled) }));

describe('a job that can’t be cut says why, in its own numbers, and where to change it', () => {
  it.each<[string, Partial<Job>, string, string]>([
    ['a narrow blank', measured({ stockX: 18 }), 'The part is 20 mm along X, but the blank is only 18 mm.', '#stockX'],
    ['a low blank', measured({ stockZ: 5 }), 'The part is 8 mm tall and needs a blank of at least 9 mm, but the blank is 5 mm high.', '#stockZ'],
    ['a blank below the table', measured({ stockZ: 17, stockTop: 12 }), 'Its bottom would be 5 mm below the table.', '#stockTop'],
    ['a blank above the jaws', measured({ stockZ: 17, stockTop: 47, jawTop: 25 }), 'The jaws end 25 mm above the table, and the bottom of the blank is at 30 mm.', '#jawTop'],
    ['a fast spindle', { tools: [tool({}, { spindle: 20000 })] }, 'The spindle is set to 20,000 rpm, but this mill turns between 2,000 and 10,000 rpm.', 'plan-spindle-1'],
    ['a fast feed', { tools: [tool({}, { feed: 2000 })] }, 'The feed is set to 2,000 mm/min, but this mill moves at 1,524 mm/min at most.', 'plan-feed-1'],
    ['a fast plunge', { tools: [tool({}, { plunge: 1600 })] }, 'The feed going down is set to 1,600 mm/min', 'plan-plunge-1'],
    ['two tools with one number', { tools: [{ ...tool({}), number: 3 }, { ...tool({}), number: 3 }] }, 'T3: Another tool of this job has this number too', '#fit-2'],
    ['a round end in a material for narrow cuts', { materialId: 'aluminium-6061', tools: [tool({}, {}, 'ball-harvey-71408')] }, 'The app can’t plan a ball end mill in Aluminium 6061 yet.', 'plan-tool-1'],
    ['a tool made for something else', { materialId: 'aluminium-6061', tools: [tool({}, {}, 'flat-6mm')] }, 'This tool isn’t known to be made for', 'plan-tool-1'],
    ['a tool that hardly sticks out', { tools: [tool({ stickOut: 0.5 })] }, 'its holder would touch the blank first', '#stickOut-1'],
  ])('%s', (_, change, why, place) => {
    const found = told(made(change));
    const own = found.find((f) => f.why.includes(why));
    expect(own, JSON.stringify(found)).toBeDefined();
    expect(own!.fix).not.toBe('');
    expect(own!.change.map((c) => (c.setup ? `#${c.setup}` : c.on!.id))[0]).toBe(place);
  });

  it('says which numbers behind it are still guesses', () => {
    const [found] = told(made(measured({ stockZ: 17, jawTop: 10 })));
    expect(found!.change.map((c) => c.name.includes('guess'))).toEqual([false, true, false]);
  });
});

describe('what it says to do solves the problem', () => {
  const past = (m: ReturnType<typeof made>) => m.problems.filter((f) => f.code === 'past-travel');
  const amount = (f: Finding) => Math.ceil(f.values!.distance! * 10) / 10;

  it.each([[55, 'to the left', -1], [-50, 'to the right', 1]] as const)('a blank at X %s goes %s', (centreX, words, way) => {
    const before = made(measured({ centreX }));
    const [found] = past(before);
    expect(findingWords(found!, before.settled).fix).toContain(`${amount(found!)} mm ${words}`);
    expect(past(made(measured({ centreX: centreX + way * amount(found!) })))).toEqual([]);
  });
  it.each([[60, 'to the front', -1], [-60, 'to the back', 1]] as const)('a blank at Y %s goes %s, also when a side sees it', (centreY, words, way) => {
    const before = made({ ...measured({ centreY }), sideIds: ['right'] });
    const [found] = past(before);
    expect(findingWords(found!, before.settled).fix).toContain(words);
    const most = Math.max(...past(before).filter((f) => f.toward === found!.toward).map(amount));
    expect(past(made({ ...measured({ centreY: centreY + way * most }), sideIds: ['right'] }))).toEqual([]);
  });
  it('a tall part asks for a tool that sticks out less', () => {
    const tall = block(20, 20, 70);
    const before = made({ tools: [tool({ stickOut: 26 })] }, tall);
    const [found] = past(before);
    expect(found).toMatchObject({ cause: 'lift', axis: 'z' });
    const stickOut = before.settled.tools[0]!.measured.stickOut - amount(found!);
    expect(findingWords(found!, before.settled).fix).toContain(`stick out ${amount(found!)} mm less`);
    expect(past(made({ tools: [tool({ stickOut })] }, tall))).toEqual([]);
  });
  it('a part that is far too tall doesn’t', () => {
    const before = made({}, block(20, 20, 95));
    expect(findingWords(past(before)[0]!, before.settled).fix).toContain('isn’t enough');
  });
  it('a blank that is too wide has to be smaller, because moving it doesn’t help', () => {
    const before = made(measured({ stockX: 125 }));
    const [found] = past(before);
    expect(found).toMatchObject({ cause: 'size', axis: 'x' });
    // the mill reaches further to one side than to the other
    const { min, max } = mill.travel.x;
    expect(past(made(measured({ stockX: 125 - amount(found!), centreX: (min + max) / 2 })))).toEqual([]);
  });
});

it('has words for every way a finding can come out', () => {
  const { settled } = made();
  const every: Finding[] = Object.keys(text.plan.findings).map((code) => ({ level: 'problem', code: code as Finding['code'], side: 'top', axis: 'x', tool: 1, toward: 'left', values: { distance: 1 } }));
  for (const finding of every) {
    const { why, fix } = findingWords(finding, settled);
    expect(why.length).toBeGreaterThan(20);
    expect(fix).not.toBe('');
    for (const { name } of changesFor(finding, settled)) expect(name, finding.code).toBeTruthy();
  }
});

it('never speaks of a vise when a bar is in a collet, and never sends anyone to a number the collet gives', () => {
  const job = heldIn(emptyJob, catalog.fixtures[0]!.id);
  const { settled } = made(job);
  const vise = /\b(vise|jaws?)\b/i;
  const asked = setupSteps(job, measurementsFor(mill, job));
  for (const step of asked) expect(nameOf(step, settled) + titleOf(step, settled)).not.toMatch(vise);
  const own = wordsOf(true);
  for (const words of [own.clamp, own.held, Object.values(own.groups), own.extras.how[0], ...asked.map((s) => (s.kind === 'measure' ? own.how[s.key] : ''))]) expect(JSON.stringify(words)).not.toMatch(vise);
  // these can't come up for a bar, or are only about a block
  const never = ['stock-below-table', 'stock-not-held', 'part-outside-stock'];
  for (const code of Object.keys(text.plan.findings).filter((c) => !never.includes(c) && !(`${c}-bar` in text.plan.findings && c.includes('-vise')))) {
    const finding: Finding = { level: 'problem', code: code as Finding['code'], side: 'top', axis: 'x', tool: 1, toward: 'left', values: { distance: 1 } };
    const { why, fix } = findingWords(finding, settled);
    if (code !== 'bar-not-for-collet') expect(why + fix, code).not.toMatch(vise);
    for (const { setup } of changesFor(finding, settled)) if (setup) expect(asked.map((s) => s.id), code).toContain(setup);
  }
});

it('says what the app was doing when it got stuck', () => {
  const { settled } = made();
  const during = { doing: 'plan', step: { doing: 'side', tool: 1, side: 'top' } } as const;
  expect(stepWords(during, settled)).toBe('Tool 1 from Top');
  expect(failureWords({ kind: 'memory', during, detail: '' }, settled).why).toBe('This device ran out of memory while it worked out the toolpath (Tool 1 from Top).');
  expect(failureWords({ kind: 'other', during: { doing: 'simulate' }, detail: '' }, settled).why).toContain('while it ran the gcode in the simulator');
});
