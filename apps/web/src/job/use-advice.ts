import type { Advice } from '@metal-made/advice';
import type { Catalog } from '@metal-made/catalog';
import { adviceInput, startAdvised } from '@metal-made/job';
import { useEffect, useMemo, useState } from 'react';
import settings from '../config/job.json';
import type { JobState } from './use-job';

export interface AdviceState {
  /** Null while it is being worked out, and when the person wants none. */
  advice: Advice | null;
  busy: boolean;
}

/** Looks at the part again after every change that matters to it, away from the page. */
export function useAdvice({ job, change, triangles, settled }: JobState, catalog: Catalog, open: boolean): AdviceState {
  const wanted = open && (job.asAdvised || job.improve.advice || job.improve.details);
  // cutting values and most measurements change nothing here, so typing them starts nothing
  const input = useMemo(() => (wanted && settled && triangles ? adviceInput(job, settled, triangles, catalog) : null), [wanted, job, settled, triangles, catalog]);
  const key = input && JSON.stringify({ ...input, triangles: job.turned });
  const [done, setDone] = useState<{ key: string; part: typeof triangles; advice: Advice | null } | null>(null);
  const known = done && done.key === key && done.part === triangles ? done : null;
  useEffect(() => {
    if (!input || !key || known) return;
    let worker: Worker | undefined;
    const finish = (advice: Advice | null) => {
      setDone({ key, part: triangles, advice });
      worker?.terminate();
    };
    const timer = setTimeout(() => {
      worker = new Worker(new URL('./advice-worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }: MessageEvent<Advice>) => finish(data);
      worker.onerror = (e) => {
        console.error(e.message);
        finish(null); // a job can do without advice
      };
      worker.postMessage(input);
    }, settings.waitBeforePlanning);
    return () => {
      clearTimeout(timer);
      worker?.terminate();
    };
  }, [key, triangles, known]);
  // a new part starts with what makes its cut safer and closer to the design
  useEffect(() => {
    if (known && job.asAdvised) change((j) => startAdvised(j, known.advice));
  }, [known, job.asAdvised, change]);
  return { advice: known?.advice ?? null, busy: key !== null && !known };
}
