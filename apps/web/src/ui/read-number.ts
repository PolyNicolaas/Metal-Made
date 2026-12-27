/** A number as people type it: with a comma, or with the longer minus that phones make. Null when it isn't one. */
export function readNumber(typed: string): number | null {
  const plain = typed.trim().replace(',', '.').replace(/^[−–—]/, '-');
  const n = Number(plain);
  return plain !== '' && Number.isFinite(n) ? n : null;
}
