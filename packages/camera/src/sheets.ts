import type { Point } from '@metal-made/toolpath';
import sheets from './sheets.json';
import type { Matches, Markers, Pixel } from './types';

/** Markers printed in a grid, in mm. X runs right and Y runs down the paper. */
export interface Grid {
  firstMarker: number;
  columns: number;
  rows: number;
  marker: number;
  pitch: number;
}
export const { board, still } = sheets;
export const cards: Record<string, Grid & { size: number }> = sheets.cards;
/** Length of both lines the person measures on the printed sheet. */
export const boardLine = (board.columns - 1) * board.pitch + board.marker;

/** How much larger the paper came out than drawn, across and down. */
export type PrintScale = [number, number];

/** The four corners of every marker of a grid, top left first, then clockwise. */
export function cornersOf(g: Grid): { id: number; corners: Pixel[] }[] {
  return Array.from({ length: g.columns * g.rows }, (_, i) => {
    const x = (i % g.columns) * g.pitch;
    const y = Math.floor(i / g.columns) * g.pitch;
    const s = g.marker;
    return { id: g.firstMarker + i, corners: [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] };
  });
}

/** The corners of a printed grid that a picture shows. */
export function matchesOf(markers: Markers, grid: Grid, [across, down]: PrintScale = [1, 1]): Matches {
  const out: Matches = { points: [], pixels: [] };
  for (const { id, corners } of cornersOf(grid)) {
    markers[id]?.forEach((pixel, k) => {
      const [x, y] = corners[k]!;
      out.points.push([x * across, y * down, 0] satisfies Point);
      out.pixels.push(pixel);
    });
  }
  return out;
}

/** The card with the most corners in the picture. */
export const cardIn = (markers: Markers, print: PrintScale): Matches =>
  Object.values(cards)
    .map((c) => matchesOf(markers, c, print))
    .sort((a, b) => b.points.length - a.points.length)[0]!;

/** How many markers of the calibration sheet a picture shows. */
export const boardMarkers = (markers: Markers) => cornersOf(board).filter(({ id }) => markers[id]).map(({ id }) => id);
