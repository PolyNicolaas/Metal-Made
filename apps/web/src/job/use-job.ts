import type { Catalog, Mill } from '@metal-made/catalog';
import type { Storage } from '@metal-made/connections';
import type { Part } from '@metal-made/import';
import { emptyJob, forNewPart, readJob, settle, type Job } from '@metal-made/job';
import { useCallback, useEffect, useMemo, useState } from 'react';
import preferred from '../config/job.json';

const KEY = 'job';

/** All bodies as one, because they are cut together. */
function joined(part: Part): Float32Array {
  const out = new Float32Array(part.bodies.reduce((n, b) => n + b.triangles.length, 0));
  let at = 0;
  for (const { triangles } of part.bodies) {
    out.set(triangles, at);
    at += triangles.length;
  }
  return out;
}

/** The person's choices, kept on this device, and the numbers that follow from them. */
export function useJob(storage: Storage, catalog: Catalog, mill: Mill, part: Part | null) {
  const [job, setJob] = useState<Job>(emptyJob);
  useEffect(() => {
    storage.read(KEY).then(
      (text) => setJob((now) => (now === emptyJob ? (readJob(text) ?? now) : now)),
      () => {},
    );
  }, [storage]);

  const change = useCallback(
    (edit: (job: Job) => Job) =>
      setJob((now) => {
        const next = edit(now);
        storage.write(KEY, JSON.stringify(next)).catch(() => {});
        return next;
      }),
    [storage],
  );
  const newPart = useCallback(() => change(forNewPart), [change]);

  const triangles = useMemo(() => part && joined(part), [part]);
  const settled = useMemo(() => triangles && settle(job, triangles, mill, catalog, preferred), [job, triangles, mill, catalog]);
  return { job, change, newPart, triangles, settled };
}
export type JobState = ReturnType<typeof useJob>;
