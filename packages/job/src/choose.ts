/** The entry the person chose, or else the preferred one, or else the first. */
export const choose = <T extends { id: string }>(list: T[], id: string | null, fallback?: string): T =>
  list.find((e) => e.id === id) ?? list.find((e) => e.id === fallback) ?? list[0]!;
/** What the person entered, with suggestions for the rest. */
export const prefer = <K extends string>(chosen: Record<K, number | null>, suggested: Record<K, number>) =>
  Object.fromEntries(Object.entries(suggested).map(([k, v]) => [k, chosen[k as K] ?? v])) as Record<K, number>;
