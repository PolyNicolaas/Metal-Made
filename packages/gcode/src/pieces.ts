import type { Move, PathItem, Plan } from '@metal-made/toolpath';

/** `goesOn` says that a file before this one cut part of the same side. */
export type Piece = Plan['sides'][number] & { goesOn?: boolean };

/** A plan in pieces that each start and end with the tool clear of the blank. */
export function inPieces(sides: Plan['sides'], count: number): Piece[][] {
  const isMove = (item: PathItem): item is Move => item.kind !== 'stage';
  const total = sides.reduce((n, s) => n + s.path.length, 0);
  const pieces: Piece[][] = [[]];
  let gone = 0;
  for (const side of sides) {
    const clear = side.path.reduce((top, item) => (isMove(item) ? Math.max(top, item.z) : top), -Infinity);
    let from = 0;
    let stage: PathItem | null = null;
    const take = (to: number, open: PathItem | null) => {
      const path = side.path.slice(from, to);
      if (path.some(isMove)) pieces.at(-1)!.push({ ...side, path: open ? [open, ...path] : path, goesOn: from > 0 });
    };
    let open: PathItem | null = null;
    side.path.forEach((item, i) => {
      const last = side.path[i - 1];
      // the tool is up, and this move takes it to where it comes down next
      if (gone >= (total * pieces.length) / count && item.kind === 'rapid' && item.z >= clear && (!last || (isMove(last) && last.z >= clear))) {
        take(i, open);
        [from, open] = [i, stage];
        pieces.push([]);
      }
      if (item.kind === 'stage') stage = item;
      gone++;
    });
    take(side.path.length, open);
  }
  return pieces.filter((piece) => piece.length);
}
