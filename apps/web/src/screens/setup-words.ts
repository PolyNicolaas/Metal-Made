import type { SettledJob, SettledTool, SetupStep } from '@metal-made/job';
import text from '../config/text.json';
import type { LengthUnit, ReadFrom, Units } from '../job/use-units';
import { fill, showNumber } from '../ui/format';

const t = text.setup;
/** What the places to measure between are called, in the drawing and beside it. */
export const LETTERS = ['A', 'B', 'C', 'D'];
const b = t.bar;
/** The same words, for a round bar in a collet. */
const ofBar: typeof t = {
  ...t,
  ...Object.fromEntries((['groups', 'tasks', 'values', 'titles', 'how', 'points', 'doubts', 'extras'] as const).map((k) => [k, { ...t[k], ...b[k] }])),
  clamp: b.clamp,
  clampAgain: b.clampAgain,
  held: b.held,
};
/** What Setup says about a block in the vise, or about a round bar. */
export const wordsOf = (bar: unknown): typeof t => (bar ? ofBar : t);

export const isMeasure = (step: SetupStep) => step.kind === 'measure' || step.kind === 'measure-tool';

/** What a step is called in the list. */
export function nameOf(step: SetupStep, { bar }: SettledJob): string {
  const { tasks, values } = wordsOf(step.bar);
  return step.kind === 'task' ? fill(tasks[step.task], { fixture: bar?.fixture.name ?? '' }) : step.kind === 'fit' ? tasks.fit : values[step.key];
}
/** What it asks, at the top of its own screen. */
export const titleOf = (step: SetupStep, settled: SettledJob): string => (step.kind === 'measure' || step.kind === 'measure-tool' ? wordsOf(step.bar).titles[step.key] : nameOf(step, settled));

/** Where the person reads the number of a step. */
export const readFrom = (step: SetupStep): ReadFrom => (step.kind === 'measure' && step.key === 'tableOffset' ? 'paper' : step.kind === 'measure-tool' && step.key === 'offset' ? 'screen' : 'calipers');

/** The number of a step as the job has it now, a guess included. */
export const valueOf = (step: SetupStep, settled: SettledJob): number | null =>
  step.kind === 'measure' ? settled.measured[step.key] : step.kind === 'measure-tool' ? settled.tools[step.tool]!.measured[step.key] : null;

export const looselyHeld = ({ tool, mostStickOut }: SettledTool) => fill(t.tool.looselyHeld, { length: showNumber(tool.overallLength?.value ?? 0, 1), most: showNumber(mostStickOut ?? 0, 1) });

export const other = (unit: LengthUnit): LengthUnit => (unit === 'mm' ? 'in' : 'mm');
export const showIn = (units: Units, step: SetupStep, mm: number) => units.show(mm, units.unit(readFrom(step)));

/** The next step that still has to be done, or null when only the list is left. */
export const openAfter = (steps: SetupStep[], id: string) => steps.slice(steps.findIndex((s) => s.id === id) + 1).find((s) => !s.done) ?? null;
