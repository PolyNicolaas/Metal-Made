import type { Storage } from '@metal-made/connections';

/** Keeps values in this browser. Every key starts with the app's id, because sites on one address share storage. */
export function browserStorage(appId: string): Storage {
  const name = (key: string) => `${appId}:${key}`;
  return {
    read: async (key) => localStorage.getItem(name(key)),
    write: async (key, value) => localStorage.setItem(name(key), value),
    remove: async (key) => localStorage.removeItem(name(key)),
  };
}
