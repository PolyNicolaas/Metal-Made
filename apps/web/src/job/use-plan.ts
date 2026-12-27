import { gcodeJob, planInput } from '@metal-made/job';
import { useEffect, useRef, useState } from 'react';
import settings from '../config/job.json';
import type { PlanAnswer, PlanRequest } from './plan-worker';
import type { JobState } from './use-job';

export interface PlanState {
  /** The latest finished plan. Out of date while `busy`. */
  answer: PlanAnswer | null;
  busy: boolean;
  failed: boolean;
}
const NONE: PlanState = { answer: null, busy: false, failed: false };

/** Plans again after every change, away from the page. A newer change ends the work on an older one. */
export function usePlan({ job, triangles, settled }: JobState, partName: string, wanted: boolean): PlanState {
  const [state, setState] = useState<PlanState>(NONE);
  const plannedPart = useRef(triangles);
  useEffect(() => {
    const samePart = plannedPart.current === triangles;
    plannedPart.current = triangles;
    if (!triangles || !settled) return setState(NONE);
    setState((s) => ({ answer: samePart ? s.answer : null, busy: true, failed: false }));
    if (!wanted) return;
    let worker: Worker | undefined;
    const failed = (reason: unknown) => {
      console.error(reason);
      setState({ answer: null, busy: false, failed: true });
    };
    const timer = setTimeout(() => {
      worker = new Worker(new URL('./plan-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<PlanAnswer>) => {
        worker?.terminate();
        setState({ answer: data, busy: false, failed: false });
      };
      worker.onerror = (e) => failed(e.message);
      worker.postMessage({ input: planInput(job, settled, triangles), gcode: gcodeJob(settled, partName) } satisfies PlanRequest);
    }, settings.waitBeforePlanning);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [job, triangles, settled, partName, wanted]);
  return state;
}
