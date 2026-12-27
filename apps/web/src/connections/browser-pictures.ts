import type { CutPicture, PictureStore } from '@metal-made/connections';
import { browserTable } from './browser-database';

/** Keeps pictures in this browser's database. */
export function browserPictures(appId: string): PictureStore {
  const run = browserTable(`${appId}:pictures`, 'cut', { keyPath: 'takenAt' satisfies keyof CutPicture });
  return {
    list: () => run<CutPicture[]>('readonly', (s) => s.getAll()),
    add: async (picture) => void (await run('readwrite', (s) => s.put(picture))),
    remove: async (takenAt) => void (await run('readwrite', (s) => s.delete(takenAt))),
    clear: async () => void (await run('readwrite', (s) => s.clear())),
  };
}
