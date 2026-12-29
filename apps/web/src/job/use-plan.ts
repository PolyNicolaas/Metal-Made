import { gcodeJob, planInput } from '@metal-made/job';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import settings from '../config/job.json';
import type { Doing, Failure } from './failure';
import type { PlanAnswer, PlanRequest, SimulatedJob, WorkerMessage } from './plan-worker';
import { canRun } from './programs';
import { runWorker } from './run-worker';
import type { JobState } from './use-job';

export interface PlanState {
  /** The latest finished plan. Out of date while `busy`. */
  answer: PlanAnswer | null;
  busy: boolean;
  /** What it is working on right now. */
  doing: Doing | null;
  /** The gcode of this plan run in the simulator. Null until that is done. */
  simulated: SimulatedJob | null;
  /** Why there is no plan, or only a plan that was never simulated. */
  failed: Failure | null;
  retry: () => void;
}
const NONE: Omit<PlanState, 'retry'> = { answer: null, busy: false, doing: null, simulated: null, failed: null };

/** Plans again after every change, away from the page. A newer change ends the work on an older one. */
export function usePlan({ job, triangles, settled }: JobState, partName: string, wanted: boolean): PlanState {
  const [state, setState] = useState(NONE);
  const [tries, setTries] = useState(0);
  const request = useMemo(() => triangles && settled && { job, triangles, settled, partName, tries }, [job, triangles, settled, partName, tries]);
  const finished = useRef<typeof request>(null);
  const plannedPart = useRef(triangles);
  useEffect(() => {
    if (request && finished.current === request) return; // back from a screen that needed no plan
    finished.current = null;
    const samePart = plannedPart.current === request?.triangles;
    plannedPart.current = request?.triangles ?? null;
    if (!request) return setState(NONE);
    const { job, triangles, settled, partName } = request;
    setState((s) => ({ ...NONE, answer: samePart ? s.answer : null, busy: true }));
    if (!wanted) return;
    let stop = () => {};
    const timer = setTimeout(() => {
      stop = runWorker<WorkerMessage>(
        () => new Worker(new URL('./plan-worker.ts', import.meta.url), { type: 'module' }),
        { input: planInput(job, settled, triangles), gcode: gcodeJob(settled, partName), settled } satisfies PlanRequest,
        { doing: 'plan' },
        {
          onAnswer: (data) => {
            if ('planned' in data) setState({ ...NONE, answer: data.planned });
            else setState((s) => ({ ...s, doing: null, simulated: data.simulated }));
            if ('planned' in data && canRun(data.planned)) return; // the simulation follows
            finished.current = request;
            stop();
          },
          onDoing: (doing) => setState((s) => ({ ...s, doing })),
          // a plan that is done stays, but without a simulation it can't be saved
          onFailure: (failed) => {
            finished.current = request;
            setState((s) => ({ ...NONE, answer: s.busy ? null : s.answer, failed }));
          },
        },
      );
    }, settings.waitBeforePlanning);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [request, wanted]);
  const retry = useCallback(() => setTries((n) => n + 1), []);
  return { ...state, retry };
}
