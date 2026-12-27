/// <reference path="./js-aruco2.d.ts" />
import { AR } from 'js-aruco2';
import { cornersOf, type Grid } from './sheets';
import sheets from './sheets.json';

let dictionary: InstanceType<typeof AR.Dictionary> | undefined;

/** Whether a marker is black at a place, given as shares of its width and height. */
export function isBlack(id: number, across: number, down: number): boolean {
  dictionary ??= new AR.Dictionary(sheets.dictionary);
  const cells = dictionary.markSize;
  const x = Math.floor(across * cells);
  const y = Math.floor(down * cells);
  if (x < 0 || y < 0 || x >= cells || y >= cells) return false;
  if (x === 0 || y === 0 || x === cells - 1 || y === cells - 1) return true;
  return dictionary.codeList[id]![(y - 1) * (cells - 2) + x - 1] !== '1';
}

/** Whether a printed grid is black at a place, in mm from its first corner. */
export function isInk(g: Grid, x: number, y: number): boolean {
  const column = Math.floor(x / g.pitch);
  const row = Math.floor(y / g.pitch);
  if (column < 0 || row < 0 || column >= g.columns || row >= g.rows) return false;
  return isBlack(g.firstMarker + row * g.columns + column, (x - column * g.pitch) / g.marker, (y - row * g.pitch) / g.marker);
}

/** The black parts of a printed grid as strips, in mm: x, y, width and height. */
export function strips(g: Grid): [number, number, number, number][] {
  dictionary ??= new AR.Dictionary(sheets.dictionary);
  const cells = dictionary.markSize;
  const cell = g.marker / cells;
  return cornersOf(g).flatMap(({ id, corners }) => {
    const [x0, y0] = corners[0]!;
    const out: [number, number, number, number][] = [];
    for (let row = 0; row < cells; row++)
      for (let from = 0; from < cells; from++) {
        let to = from;
        while (to < cells && isBlack(id, (to + 0.5) / cells, (row + 0.5) / cells)) to++;
        if (to > from) out.push([x0 + from * cell, y0 + row * cell, (to - from) * cell, cell]);
        from = to;
      }
    return out;
  });
}
