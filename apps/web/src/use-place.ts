import { useSyncExternalStore } from 'react';

const subscribe = (changed: () => void) => {
  addEventListener('hashchange', changed);
  return () => removeEventListener('hashchange', changed);
};

/** The screen named in the address, so the back button and links work. */
export function usePlace<T extends string>(places: readonly T[], fallback: T): T {
  const name = useSyncExternalStore(subscribe, () => location.hash.slice(1));
  return places.find((p) => p === name) ?? fallback;
}
