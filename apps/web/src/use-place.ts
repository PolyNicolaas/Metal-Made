import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

const subscribe = (changed: () => void) => {
  addEventListener('hashchange', changed);
  return () => removeEventListener('hashchange', changed);
};

/** The screen named in the address, and the spot in it after a slash, so the back button and links work. */
export function usePlace<T extends string>(places: readonly T[], fallback: T): [place: T, spot: string | null] {
  const name = useSyncExternalStore(subscribe, () => location.hash.slice(1));
  const [first, spot = null] = name.split('/');
  const place = places.find((p) => p === first) ?? fallback;
  // a new screen starts at its top, but a reload keeps its place
  const shown = useRef(name);
  useLayoutEffect(() => {
    if (shown.current !== name) scrollTo(0, 0);
    shown.current = name;
  }, [name]);
  return [place, spot];
}
