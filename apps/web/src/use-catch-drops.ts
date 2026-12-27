import { useEffect } from 'react';

const stop = (e: Event) => e.preventDefault();

/** Keeps the browser from leaving the app when a file lands beside the 3D view. */
export function useCatchDrops() {
  useEffect(() => {
    addEventListener('dragover', stop);
    addEventListener('drop', stop);
    return () => {
      removeEventListener('dragover', stop);
      removeEventListener('drop', stop);
    };
  }, []);
}
