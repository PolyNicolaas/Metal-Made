import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

const subscribe = (changed: () => void) => {
  addEventListener('hashchange', changed);
  return () => removeEventListener('hashchange', changed);
};

/** The screen named in the address, so the back button and links work. */
export function usePlace<T extends string>(places: readonly T[], fallback: T): T {
  const name = useSyncExternalStore(subscribe, () => location.hash.slice(1));
  const place = places.find((p) => p === name) ?? fallback;
  // a new screen starts at its top, but a reload keeps its place
  const shown = useRef(place);
  useLayoutEffect(() => {
    if (shown.current !== place) scrollTo(0, 0);
    shown.current = place;
  }, [place]);
  return place;
}
