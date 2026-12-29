import type { Storage } from '@metal-made/connections';
import { useEffect, useState } from 'react';
import type { PlanAnswer } from './plan-worker';
import { inOrder } from './programs';

const KEY = 'milled';
type Milled = { saved: string | null; practised: string | null };
const NOTHING: Milled = { saved: null, practised: null };

/** A short mark that changes with any letter of the gcode, so that an older file is never taken for this one. */
export function markOf(answer: PlanAnswer): string {
  let [a, b] = [0x811c9dc5, 5381];
  for (const { gcode } of inOrder<{ gcode: string | null }>(answer)) {
    for (let i = 0; i < (gcode?.length ?? 0); i++) {
      const c = gcode!.charCodeAt(i);
      a = Math.imul(a ^ c, 0x01000193);
      b = (Math.imul(b, 33) + c) | 0;
    }
  }
  return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
}

/** Which gcode the person last saved, and which they last ran without a cut. Kept on this device. */
export function useMilled(storage: Storage) {
  const [milled, setMilled] = useState(NOTHING);
  useEffect(() => {
    storage
      .read(KEY)
      .then((text) => {
        const { saved, practised } = JSON.parse(text ?? '{}') as Partial<Record<keyof Milled, unknown>>;
        const mark = (v: unknown) => (typeof v === 'string' ? v : null);
        setMilled({ saved: mark(saved), practised: mark(practised) });
      })
      .catch(() => {}); // a browser that blocks storage still gets a working page
  }, [storage]);
  const set = (key: keyof Milled) => (mark: string | null) => {
    const next = { ...milled, [key]: mark };
    setMilled(next);
    storage.write(KEY, JSON.stringify(next)).catch(() => {});
  };
  return { ...milled, setSaved: set('saved'), setPractised: set('practised') };
}
export type MilledState = ReturnType<typeof useMilled>;
