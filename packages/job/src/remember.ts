import type { Triangles } from '@metal-made/toolpath';

const known = new WeakMap<Triangles, Map<string, unknown>>();
/** Works something out about a part once, because a job is settled again at every key the person presses. */
export function remembered<T>(triangles: Triangles, key: string, work: () => T): T {
  const own = known.get(triangles) ?? new Map<string, unknown>();
  known.set(triangles, own);
  if (!own.has(key)) own.set(key, work());
  return own.get(key) as T;
}
