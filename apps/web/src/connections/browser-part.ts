import type { KeptPart, PartStore } from '@metal-made/connections';
import { browserTable } from './browser-database';

const LAST = 'last';

/** Keeps the opened file in this browser's database, because phones often reload a page they had put aside. */
export function browserPart(appId: string): PartStore {
  const run = browserTable(`${appId}:part`, 'files');
  return {
    read: async () => (await run<KeptPart | undefined>('readonly', (s) => s.get(LAST))) ?? null,
    write: async (part) => void (await run('readwrite', (s) => s.put(part, LAST))),
  };
}
