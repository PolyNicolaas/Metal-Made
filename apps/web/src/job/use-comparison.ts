import { gcodeJob, planInput, plainCut } from '@metal-made/job';
import { useEffect, useRef, useState } from 'react';
import type { PlanRequest, SimulatedJob, WorkerMessage } from './plan-worker';
import type { JobState } from './use-job';

export interface ComparisonState {
  /** The job run without its improvements. Null when that plan has a problem. */
  plain: SimulatedJob['result'] | null;
  state: 'idle' | 'busy' | 'done' | 'failed';
  start: () => void;
}

/** Plans and simulates the job once more without the post and the small turns, when the person asks. */
export function useComparison({ job, triangles, settleAs }: JobState): ComparisonState {
  const [found, setFound] = useState<Omit<ComparisonState, 'start'>>({ plain: null, state: 'idle' });
  const worker = useRef<Worker | null>(null);
  useEffect(() => {
    setFound({ plain: null, state: 'idle' });
    return () => {
      worker.current?.terminate();
      worker.current = null;
    };
  }, [job, triangles]);
  const start = () => {
    const plainJob = plainCut(job);
    const settled = settleAs(plainJob);
    if (!settled || !triangles || worker.current) return;
    const finish = (next: typeof found) => {
      worker.current?.terminate();
      worker.current = null;
      setFound(next);
    };
    setFound({ plain: null, state: 'busy' });
    worker.current = new Worker(new URL('./plan-worker.ts', import.meta.url), { type: 'module' });
    worker.current.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if ('simulated' in data) finish({ plain: data.simulated.result, state: 'done' });
      else if (data.planned.gcode === null) finish({ plain: null, state: 'done' });
    };
    worker.current.onerror = (e) => {
      console.error(e.message);
      finish({ plain: null, state: 'failed' });
    };
    worker.current.postMessage({ input: planInput(plainJob, settled, triangles), gcode: gcodeJob(settled, ''), settled } satisfies PlanRequest);
  };
  return { ...found, start };
}
