import type { Catalog, Mill } from '@metal-made/catalog';
import type { Storage } from '@metal-made/connections';
import type { Part } from '@metal-made/import';
import { emptyJob, forNewMill, forNewPart, readJob, settle, type Job } from '@metal-made/job';
import { useCallback, useEffect, useMemo, useState } from 'react';
import preferred from '../config/job.json';

/** Each mill keeps its own job, because measurements made on one are wrong on another. */
const keyFor = (mill: Mill) => (mill.id === preferred.mill ? 'job' : `job ${mill.id}`);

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
  const key = keyFor(mill);
  const [readFrom, setReadFrom] = useState<string | null>(null);
  useEffect(() => {
    let wanted = true;
    // a browser that blocks storage still gets a working page
    const start = (kept: Job | null) => {
      if (!wanted) return;
      setJob((now) => kept ?? (now === emptyJob ? now : forNewMill(now)));
      setReadFrom(key);
    };
    storage.read(key).then((text) => start(readJob(text)), () => start(null));
    return () => void (wanted = false);
  }, [storage, key]);

  const change = useCallback(
    (edit: (job: Job) => Job) =>
      setJob((now) => {
        const next = edit(now);
        storage.write(key, JSON.stringify(next)).catch(() => {});
        return next;
      }),
    [storage, key],
  );
  const newPart = useCallback(() => change(forNewPart), [change]);

  const triangles = useMemo(() => part && joined(part), [part]);
  /** What would follow from other choices. */
  const settleAs = useCallback((other: Job) => (triangles && readFrom === key ? settle(other, triangles, mill, catalog, preferred) : null), [triangles, mill, catalog, readFrom, key]);
  const settled = useMemo(() => settleAs(job), [settleAs, job]);
  return { job, change, newPart, triangles, settled, settleAs };
}
export type JobState = ReturnType<typeof useJob>;
