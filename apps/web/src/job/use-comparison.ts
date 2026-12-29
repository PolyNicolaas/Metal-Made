import { gcodeJob, planInput, plainCut } from '@metal-made/job';
import { useEffect, useRef, useState } from 'react';
import type { Failure } from './failure';
import type { PlanRequest, SimulatedJob, WorkerMessage } from './plan-worker';
import { canRun } from './programs';
import { runWorker } from './run-worker';
import type { JobState } from './use-job';

export interface ComparisonState {
  /** The job run without its improvements. Null when that plan has a problem. */
  plain: SimulatedJob['result'] | null;
  state: 'idle' | 'busy' | 'done';
  /** Why it didn't get done. */
  failed: Failure | null;
  start: () => void;
}

const IDLE: Omit<ComparisonState, 'start'> = { plain: null, state: 'idle', failed: null };

/** Plans and simulates the job once more without the post and the small turns, when the person asks. */
export function useComparison({ job, triangles, settleAs }: JobState): ComparisonState {
  const [found, setFound] = useState<Omit<ComparisonState, 'start'>>(IDLE);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    setFound(IDLE);
    return () => {
      stop.current?.();
      stop.current = null;
    };
  }, [job, triangles]);
  const start = () => {
    const plainJob = plainCut(job);
    const settled = settleAs(plainJob);
    if (!settled || !triangles || stop.current) return;
    const finish = (next: typeof found) => {
      stop.current?.();
      stop.current = null;
      setFound(next);
    };
    setFound({ ...IDLE, state: 'busy' });
    const request: PlanRequest = { input: planInput(plainJob, settled, triangles), gcode: gcodeJob(settled, ''), settled };
    stop.current = runWorker<WorkerMessage>(() => new Worker(new URL('./plan-worker.ts', import.meta.url), { type: 'module' }), request, { doing: 'plan' }, {
      onAnswer: (data) => {
        if ('simulated' in data) finish({ ...IDLE, plain: data.simulated.result, state: 'done' });
        else if (!canRun(data.planned)) finish({ ...IDLE, state: 'done' });
      },
      onFailure: (failed) => finish({ ...IDLE, failed }),
    });
  };
  return { ...found, start };
}
