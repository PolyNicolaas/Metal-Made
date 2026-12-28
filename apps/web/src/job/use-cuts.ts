import type { Storage } from '@metal-made/connections';
import { readCuts, type CutRecord } from '@metal-made/job';
import { useEffect, useState } from 'react';

const KEY = 'cuts';

/** What the person wrote down about real cuts, newest first, kept on this device. */
export function useCuts(storage: Storage) {
  const [cuts, setCuts] = useState<CutRecord[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    storage.read(KEY).then((text) => setCuts(readCuts(text)), () => {});
  }, [storage]);
  const keep = async (edit: (cuts: CutRecord[]) => CutRecord[]) => {
    try {
      // read again, because another tab may have added one
      const next = edit(readCuts(await storage.read(KEY)));
      await storage.write(KEY, JSON.stringify(next));
      setCuts(next);
      setFailed(false);
      return true;
    } catch {
      setFailed(true);
      return false;
    }
  };
  return {
    cuts,
    failed,
    add: (cut: CutRecord) => keep((all) => [cut, ...all]),
    remove: (at: number) => keep((all) => all.filter((c) => c.at !== at)),
  };
}
export type CutsState = ReturnType<typeof useCuts>;
