import type { Mill } from '@metal-made/catalog';
import { toolMeasurements, untouched, type Clamp, type ClampMeasurement, type Job, type JobTool, type Measurement, type Reading, type SetupTask, type ToolMeasurement, type ToolReading } from './job';
import { extrasChecked, type SettledJob } from './settle';
import type { SettledTool } from './settle-tools';
import start from './starting-values.json';
import { touchDisagrees } from './touch';

/** What each number that can't be measured in one go is worked out from. */
export const readingsFor = {
  viseCentreX: ['tableLeft', 'tableRight'],
  viseCentreY: ['tableFront', 'tableBack'],
  centreX: ['blankLeft'],
  centreY: ['blankFront'],
} as const satisfies Partial<Record<Measurement, readonly Reading[]>>;
export type WorkedOut = keyof typeof readingsFor;
export const isWorkedOut = (key: Measurement): key is WorkedOut => key in readingsFor;
export const toolReadings: readonly ToolReading[] = ['block', 'touch'];

/** Other measurements that a worked out number needs. */
export const alsoNeeds: Record<WorkedOut, readonly Measurement[]> = {
  viseCentreX: [],
  viseCentreY: [],
  centreX: ['viseX', 'viseCentreX', 'stockX'],
  centreY: ['viseY', 'viseCentreY', 'stockY'],
};

const round = (n: number) => Number(n.toFixed(4));
/** Null when one of the numbers is missing, so a guess never passes for a measurement. */
const from = (values: (number | null)[], work: (...all: number[]) => number) => (values.includes(null) ? null : round(work(...(values as number[]))));

const halfApart = (low: number, high: number) => (low - high) / 2;
const besideVise = (gap: number, vise: number, centre: number, blank: number) => centre - vise / 2 + gap + blank / 2;

/** Works out every number that has readings again. The vise comes first, because the blank is measured from it. */
function workOut(job: Job, mill: Mill): Job {
  const m = { ...job.measured };
  const r = job.readings;
  const used = (key: WorkedOut) => readingsFor[key].some((k) => r[k] !== null);
  if (used('viseCentreX')) m.viseCentreX = from([r.tableLeft, r.tableRight], halfApart);
  if (used('viseCentreY')) m.viseCentreY = from([r.tableFront, r.tableBack], halfApart);
  if (used('centreX')) m.centreX = from([r.blankLeft, m.viseX, m.viseCentreX, m.stockX], besideVise);
  if (used('centreY')) m.centreY = from([r.blankFront, m.viseY, m.viseCentreY, m.stockY], besideVise);
  const table = mill.turning.length ? m.tableOffset : 0;
  const tools = job.tools.map((own): JobTool => {
    const { block, touch } = own.readings;
    if (block === null && touch === null) return own;
    // the tip touches at the block's height above the table, and zero is the centre of rotation
    return { ...own, measured: { ...own.measured, offset: from([touch, block, table], (z, height, centre) => z - height + centre) } };
  });
  return { ...job, measured: m, tools };
}

/** Enters a number itself. Readings it was worked out from no longer count. */
export function enterMeasured(job: Job, mill: Mill, key: Measurement, value: number | null): Job {
  const cleared = isWorkedOut(key) ? Object.fromEntries(readingsFor[key].map((k) => [k, null])) : {};
  return workOut({ ...job, measured: { ...job.measured, [key]: value }, readings: { ...job.readings, ...cleared } }, mill);
}

/** Enters what a number is worked out from. */
export function enterReading(job: Job, mill: Mill, key: Reading, value: number | null): Job {
  const readings = { ...job.readings, [key]: value };
  const measured = { ...job.measured };
  for (const [of, needs] of Object.entries(readingsFor)) if (needs.some((k) => k === key)) measured[of as WorkedOut] = null;
  return workOut({ ...job, measured, readings }, mill);
}

const editTool = (job: Job, at: number, edit: (own: JobTool) => JobTool): Job => ({ ...job, tools: job.tools.map((own, i) => (i === at ? edit(own) : own)) });

/** Changes a tool and what follows. When that gives it another length, its tip has to touch the blank again. */
function forLength(job: Job, at: number, edit: (own: JobTool) => JobTool, mill?: Mill): Job {
  const edited = editTool(job, at, edit);
  const next = mill ? workOut(edited, mill) : edited;
  const same = next.tools[at]?.measured.offset === job.tools[at]?.measured.offset;
  return same || at !== job.touch.tool ? next : { ...next, touch: { ...next.touch, top: null } };
}

/** Enters a number of a tool. A tool that sticks out differently has another length, so that has to be measured again. */
export const enterToolMeasured = (job: Job, at: number, key: ToolMeasurement, value: number | null): Job =>
  forLength(job, at, (own) => {
    if (value === own.measured[key]) return own;
    const noReadings = { block: null, touch: null };
    return key === 'stickOut' ? { ...own, measured: { stickOut: value, offset: null }, readings: noReadings } : { ...own, measured: { ...own.measured, offset: value }, readings: noReadings };
  });

export const enterToolReading = (job: Job, mill: Mill, at: number, key: ToolReading, value: number | null): Job =>
  forLength(job, at, (own) => ({ ...own, measured: { ...own.measured, offset: null }, readings: { ...own.readings, [key]: value } }), mill);

export const setFitted = (job: Job, at: number, fitted: boolean): Job => editTool(job, at, (own) => ({ ...own, fitted }));
/** A blank that is clamped again stands in another place, so what was touched before says nothing. */
export const setDone = (job: Job, task: SetupTask, done: boolean): Job => ({ ...job, done: { ...job.done, [task]: done }, ...(task === 'clamp' && { touch: { ...untouched, tool: job.touch.tool, paper: job.touch.paper } }) });

/** Adds something else that is fixed to the table, with nothing measured yet. */
export function addClamp(job: Job): Job {
  const taken = new Set(job.clamps.map((c) => c.id));
  let n = 1;
  while (taken.has(String(n))) n++;
  const added: Clamp = { id: String(n), x: null, y: null, top: null, centreX: null, centreY: null, left: null, front: null };
  return { ...job, clamps: [...job.clamps, added] };
}
export const removeClamp = (job: Job, id: string): Job => ({ ...job, clamps: job.clamps.filter((c) => c.id !== id) });
/** The left and the front edge of the table, from its middle. */
const tableEdges = ({ shapes: { table } }: Mill): [number, number] => (table.shape === 'box' ? [table.min[0], table.min[1]] : [-table.radius, -table.radius]);
/** How far a piece is from an edge. Older jobs only kept its middle. */
export function clampReading(clamp: Clamp, mill: Mill, key: ClampMeasurement): number | null {
  if (key !== 'left' && key !== 'front') return clamp[key];
  const [left, front] = tableEdges(mill);
  const [size, centre, edge] = key === 'left' ? [clamp.x, clamp.centreX, left] : [clamp.y, clamp.centreY, front];
  return clamp[key] ?? (size === null || centre === null ? null : centre - size / 2 - edge);
}
export function enterClamp(job: Job, mill: Mill, id: string, key: ClampMeasurement, value: number | null): Job {
  const [left, front] = tableEdges(mill);
  const enter = (own: Clamp): Clamp => {
    const next = { ...own, left: clampReading(own, mill, 'left'), front: clampReading(own, mill, 'front'), [key]: value };
    return { ...next, centreX: from([next.left, next.x], (gap, size) => left + gap + size / 2), centreY: from([next.front, next.y], (gap, size) => front + gap + size / 2) };
  };
  return { ...job, clamps: job.clamps.map((c) => (c.id === id ? enter(c) : c)) };
}

/** Tasks before the job is planned. Touching the blank comes later, at the mill. */
export type MountTask = Exclude<SetupTask, 'touch'>;
export type SetupGroup = 'mill' | 'tool' | 'blank' | 'mount' | 'vise' | 'place';
/** One small thing to do or measure. A tool is named by its place in the job. */
export type SetupStep = { id: string; group: SetupGroup; done: boolean; /** Whether it is about a round bar in a collet, which has its own words. */ bar?: boolean } & (
  | { kind: 'task'; task: MountTask }
  | { kind: 'fit'; tool: number }
  | { kind: 'measure'; key: Measurement }
  | { kind: 'measure-tool'; key: ToolMeasurement; tool: number }
);

/**
 * The whole setup in the order it is done on the mill. The tools come before the vise, because measuring one by hand
 * takes an empty table. The vise is measured with the blank in it, because its jaws move. A collet asks for much less.
 */
export function setupSteps(job: Job, asks: Measurement[]): SetupStep[] {
  const bar = !asks.includes('viseX');
  const task = (group: SetupGroup, name: MountTask): SetupStep => ({ id: name, group, bar, done: job.done[name], kind: 'task', task: name });
  const measure = (group: SetupGroup, ...keys: Measurement[]) =>
    keys.filter((k) => asks.includes(k)).map((key): SetupStep => ({ id: key, group, bar, done: job.measured[key] !== null, kind: 'measure', key }));
  return [
    task('mill', 'ready'),
    ...measure('mill', 'tableOffset'),
    ...job.tools.flatMap((own, tool): SetupStep[] => [
      { id: `fit-${tool + 1}`, group: 'tool', done: own.fitted, kind: 'fit', tool },
      ...toolMeasurements.map((key): SetupStep => ({ id: `${key}-${tool + 1}`, group: 'tool', done: own.measured[key] !== null, kind: 'measure-tool', key, tool })),
    ]),
    ...measure('blank', 'stockX', 'stockY', 'stockZ'),
    task('mount', 'mount'),
    task('mount', 'level'),
    task('mount', 'clamp'),
    ...measure('vise', 'viseX', 'viseY', 'viseCentreX', 'viseCentreY', 'jawTop'),
    { ...task('vise', 'extras'), done: extrasChecked(job) },
    ...measure('place', 'stockTop', 'centreX', 'centreY'),
  ];
}

const MM_PER_INCH = 25.4;
/** Whether a number looks like it was entered in the other unit. */
export function unitSlip(value: number, guess: number): 'inches' | 'millimetres' | null {
  if (!guess) return null;
  const near = (v: number) => Math.abs(v / guess - 1) < start.unitSlip;
  return near(value) ? null : near(value * MM_PER_INCH) ? 'inches' : near(value / MM_PER_INCH) ? 'millimetres' : null;
}

export type Doubt = { code: 'inches' | 'millimetres' | 'too-small' | 'below-table' | 'not-held' | 'jaws-above' | 'part-in-bar' | 'bar-size' | 'bar-low' | 'bar-grip'; value?: number };
const SIZES: Measurement[] = ['stockX', 'stockY', 'stockZ'];
const HEIGHTS: Measurement[] = ['stockZ', 'stockTop', 'jawTop'];

/** What can't be right about a number that was just entered, given the others. */
export function doubtsAbout(key: Measurement, { measured: m, suggested, guesses, partSize, bar }: SettledJob): Doubt[] {
  if (guesses.includes(key)) return [];
  const slip = unitSlip(m[key], suggested.measured[key]);
  if (slip) return [{ code: slip }];
  const doubts: Doubt[] = [];
  const size = bar && key === 'stockX' ? bar.least : partSize[SIZES.indexOf(key)];
  if (size !== undefined && m[key] < size) doubts.push({ code: bar ? 'part-in-bar' : 'too-small', value: size });
  if (bar && key === 'stockX' && (m.stockX < bar.fixture.bar.min || m.stockX > bar.fixture.bar.max)) doubts.push({ code: 'bar-size', value: bar.fixture.bar.max });
  const known = (...keys: Measurement[]) => keys.includes(key) && !keys.some((k) => guesses.includes(k));
  if (known('stockTop', 'jawTop') && m.jawTop >= m.stockTop) doubts.push({ code: 'jaws-above' });
  const underside = m.stockTop - m.stockZ;
  if (bar) {
    const { below, grip } = bar.fixture;
    if (known('stockTop', 'stockZ') && -underside > below.value) doubts.push({ code: 'bar-low', value: -underside - below.value });
    if (known(...HEIGHTS) && m.jawTop - underside < grip.value) doubts.push({ code: 'bar-grip', value: grip.value - (m.jawTop - underside) });
    return doubts;
  }
  if (known('stockTop', 'stockZ') && underside < 0) doubts.push({ code: 'below-table', value: -underside });
  if (known(...HEIGHTS) && underside >= m.jawTop) doubts.push({ code: 'not-held', value: underside - m.jawTop });
  return doubts;
}

/** How far a measured tool length is from what the holder and the tool should give, once that is too far. */
export function offsetFar({ measured, suggested }: SettledTool): number | null {
  const away = Math.abs(measured.offset - suggested.measured.offset);
  return away > start.offsetTolerance ? away : null;
}

/** Whether any number can't be right. No program should be made from it. */
export const hasDoubts = (settled: SettledJob): boolean => settled.tools.some((t) => offsetFar(t) !== null || unitSlip(t.measured.stickOut, t.suggested.measured.stickOut) !== null) || Object.keys(settled.measured).some((k) => doubtsAbout(k as Measurement, settled).length > 0) || touchDisagrees(settled);

/** How much of the blank's height is between the jaws, once that is measured. */
export const heldBy = ({ measured: m, guesses, bar }: SettledJob): number | null => (HEIGHTS.some((k) => guesses.includes(k)) ? null : m.jawTop - (bar ? m.stockTop - m.stockZ : Math.max(0, m.stockTop - m.stockZ)));
