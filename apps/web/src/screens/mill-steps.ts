import { touchOff, type Job, type SettledJob, type TouchKey } from '@metal-made/job';
import text from '../config/text.json';
import { markOf, type MilledState } from '../job/use-milled';
import type { PlanState } from '../job/use-plan';

const t = text.mill;
export type MillGroup = keyof typeof t.groups;

/** One thing to do at the mill. Its name is also its place in the address. */
export type MillStep = { id: string; name: string; group: MillGroup; done: boolean } & ({ kind: 'touch'; key: TouchKey } | { kind: 'ready' | 'correct' | 'save' | 'practice' | 'cut' });

/** Everything between a finished Setup and a finished part, in the order it is done at the mill. */
export function millSteps(job: Job, settled: SettledJob, { answer, busy }: PlanState, { saved, practised }: MilledState): MillStep[] {
  const off = touchOff(settled);
  const mark = answer && !busy ? markOf(answer) : null;
  const names = t.steps;
  return [
    { id: 'touch', name: names.ready, group: 'touch', kind: 'ready', done: job.done.touch },
    ...off.touches.map(({ key, read, doubt }): MillStep => ({ id: `touch-${key}`, name: names[key], group: 'touch', kind: 'touch', key, done: read !== null && !doubt })),
    { id: 'correct', name: names.correct, group: 'touch', kind: 'correct', done: off.corrected },
    { id: 'save', name: names.save, group: 'cut', kind: 'save', done: mark !== null && saved === mark },
    { id: 'practice', name: names.practice, group: 'cut', kind: 'practice', done: mark !== null && practised === mark },
    { id: 'cut', name: names.cut, group: 'cut', kind: 'cut', done: false },
  ];
}
