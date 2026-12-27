import type { Mill } from '@metal-made/catalog';
import type { Storage } from '@metal-made/connections';
import { useEffect, useState } from 'react';

const KEY = 'tool-change-tested';

/** Whether a tool change has worked on this mill: known from the catalog, or tested by the person. */
export function useChangeTested(storage: Storage, { id, controller }: Mill) {
  const [mills, setMills] = useState<string[]>([]);
  useEffect(() => {
    storage.read(KEY).then(
      (text) => {
        const kept: unknown = JSON.parse(text ?? '[]');
        if (Array.isArray(kept)) setMills(kept.filter((m) => typeof m === 'string'));
      },
      () => {},
    ).catch(() => {});
  }, [storage]);
  const known = controller.toolChange.tested;
  return {
    tested: known || mills.includes(id),
    known,
    setTested(worked: boolean) {
      const next = [...mills.filter((m) => m !== id), ...(worked ? [id] : [])];
      setMills(next);
      storage.write(KEY, JSON.stringify(next)).catch(() => {});
    },
  };
}
export type ChangeTested = ReturnType<typeof useChangeTested>;
