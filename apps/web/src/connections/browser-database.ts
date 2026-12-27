/** One table in this browser's database, for things too large for its small storage. */
export function browserTable(name: string, table: string, options?: IDBObjectStoreParameters) {
  return <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>) =>
    new Promise<T>((done, failed) => {
      const opening = indexedDB.open(name, 1);
      opening.onupgradeneeded = () => opening.result.createObjectStore(table, options);
      opening.onerror = () => failed(opening.error);
      opening.onsuccess = () => {
        const database = opening.result;
        const transaction = database.transaction(table, mode);
        const request = work(transaction.objectStore(table));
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
}
