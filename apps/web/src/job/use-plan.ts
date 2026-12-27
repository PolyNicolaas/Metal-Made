import { gcodeJob, planInput } from '@metal-made/job';
import { useEffect, useMemo, useRef, useState } from 'react';
import settings from '../config/job.json';
import type { PlanAnswer, PlanRequest, SimulatedJob, WorkerMessage } from './plan-worker';
import type { JobState } from './use-job';

export interface PlanState {
  /** The latest finished plan. Out of date while `busy`. */
  answer: PlanAnswer | null;
  busy: boolean;
  /** The gcode of this plan run in the simulator. Null until that is done. */
  simulated: SimulatedJob | null;
  failed: boolean;
}
const NONE: PlanState = { answer: null, busy: false, simulated: null, failed: false };

/** Plans again after every change, away from the page. A newer change ends the work on an older one. */
export function usePlan({ job, triangles, settled }: JobState, partName: string, wanted: boolean): PlanState {
  const [state, setState] = useState<PlanState>(NONE);
  const request = useMemo(() => triangles && settled && { job, triangles, settled, partName }, [job, triangles, settled, partName]);
  const finished = useRef<typeof request>(null);
  const plannedPart = useRef(triangles);
  useEffect(() => {
    if (request && finished.current === request) return; // back from a screen that needed no plan
    finished.current = null;
    const samePart = plannedPart.current === request?.triangles;
    plannedPart.current = request?.triangles ?? null;
    if (!request) return setState(NONE);
    const { job, triangles, settled, partName } = request;
    setState((s) => ({ answer: samePart ? s.answer : null, busy: true, simulated: null, failed: false }));
    if (!wanted) return;
    let worker: Worker | undefined;
    const failed = (reason: unknown) => {
      console.error(reason);
      setState({ ...NONE, failed: true });
    };
    const timer = setTimeout(() => {
      worker = new Worker(new URL('./plan-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
        if ('planned' in data) setState({ ...NONE, answer: data.planned });
        else setState((s) => ({ ...s, simulated: data.simulated }));
        if ('planned' in data && data.planned.gcode !== null) return; // the simulation follows
        finished.current = request;
        worker?.terminate();
      };
      worker.onerror = (e) => failed(e.message);
      worker.postMessage({ input: planInput(job, settled, triangles), gcode: gcodeJob(settled, partName), settled } satisfies PlanRequest);
    }, settings.waitBeforePlanning);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [request, wanted]);
  return state;
}
