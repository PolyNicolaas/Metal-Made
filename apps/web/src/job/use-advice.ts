import type { Advice } from '@metal-made/advice';
import type { Catalog } from '@metal-made/catalog';
import { adviceInput, startAdvised } from '@metal-made/job';
import { useCallback, useEffect, useMemo, useState } from 'react';
import settings from '../config/job.json';
import type { AdviceAnswer } from './advice-worker';
import { needsReload, type Failure } from './failure';
import { runWorker } from './run-worker';
import type { JobState } from './use-job';

export interface AdviceState {
  /** Null while it is being worked out, and when the person wants none. */
  advice: Advice | null;
  busy: boolean;
  /** Why there is no advice, although it was asked for. */
  failed: Failure | null;
  retry: () => void;
}

/** Looks at the part again after every change that matters to it, away from the page. */
export function useAdvice({ job, change, triangles, settled }: JobState, catalog: Catalog, open: boolean): AdviceState {
  const wanted = open && (job.asAdvised || job.improve.advice || job.improve.details);
  // cutting values and most measurements change nothing here, so typing them starts nothing
  const input = useMemo(() => (wanted && settled && triangles ? adviceInput(job, settled, triangles, catalog) : null), [wanted, job, settled, triangles, catalog]);
  const key = input && JSON.stringify({ ...input, triangles: job.turned });
  const [done, setDone] = useState<{ key: string; part: typeof triangles; advice: Advice | null; failed: Failure | null } | null>(null);
  const known = done && done.key === key && done.part === triangles ? done : null;
  useEffect(() => {
    if (!input || !key || known) return;
    let stop = () => {};
    const finish = (advice: Advice | null, failed: Failure | null) => {
      setDone({ key, part: triangles, advice, failed });
      stop();
    };
    const timer = setTimeout(() => {
      stop = runWorker<AdviceAnswer>(() => new Worker(new URL('./advice-worker.ts', import.meta.url), { type: 'module' }), input, { doing: 'advice' }, {
        onAnswer: ({ advice }) => finish(advice, null),
        onFailure: (failure) => finish(null, failure),
      });
    }, settings.waitBeforePlanning);
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [key, triangles, known]);
  // a new part starts with what makes its cut safer and closer to the design
  useEffect(() => {
    // a job can do without advice, but not when the page only has to be loaded again to get it
    if (known && job.asAdvised && !(known.failed && needsReload(known.failed))) change((j) => startAdvised(j, known.advice));
  }, [known, job.asAdvised, change]);
  const retry = useCallback(() => setDone(null), []);
  return { advice: known?.advice ?? null, busy: key !== null && !known, failed: known?.failed ?? null, retry };
}
