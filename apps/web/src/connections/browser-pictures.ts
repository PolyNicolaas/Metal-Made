import type { CutPicture, PictureStore } from '@metal-made/connections';

const STORE = 'cut';

/** Keeps pictures in this browser's database, because they are too large for its small storage. */
export function browserPictures(appId: string): PictureStore {
  const run = <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) =>
    new Promise<T>((done, failed) => {
      const opening = indexedDB.open(`${appId}:pictures`, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(STORE, { keyPath: 'takenAt' satisfies keyof CutPicture });
      opening.onerror = () => failed(opening.error);
      opening.onsuccess = () => {
        const database = opening.result;
        const transaction = database.transaction(STORE, mode);
        const request = work(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          done(request.result);
          database.close();
        };
        transaction.onabort = () => {
          failed(transaction.error);
          database.close();
        };
      };
    });
  return {
    list: () => run<CutPicture[]>('readonly', (s) => s.getAll()),
    add: async (picture) => void (await run('readwrite', (s) => s.put(picture))),
    remove: async (takenAt) => void (await run('readwrite', (s) => s.delete(takenAt))),
    clear: async () => void (await run('readwrite', (s) => s.clear())),
  };
}
