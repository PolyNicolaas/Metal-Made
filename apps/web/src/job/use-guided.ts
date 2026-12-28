import type { Storage } from '@metal-made/connections';
import { useEffect, useState } from 'react';

const KEY = 'setup-guided';

/** Whether the setup goes one step at a time. On until the person turns it off on this device. */
export function useGuided(storage: Storage) {
  const [on, setOn] = useState(true);
  useEffect(() => {
    // a browser that blocks storage still gets a working page
    storage.read(KEY).then((kept) => setOn(kept !== 'no'), () => {});
  }, [storage]);
  return {
    on,
    set(next: boolean) {
      setOn(next);
      storage.write(KEY, next ? 'yes' : 'no').catch(() => {});
    },
  };
}
export type Guided = ReturnType<typeof useGuided>;
