import { describe, expect, it } from 'vitest';
import { PathWriter, type Cut, type Track } from './path';
import type { Move } from './types';

const DEPTH = 1;
const loop: Track = { closed: true, points: [[0, 0], [0, 10], [10, 10], [10, 0]] };
const cut: Cut = { z: 0, from: DEPTH, wall: [], probe: () => 'stock', leadIn: 0.5 };
/** Writes one cut through stock that stands this high everywhere. */
function write(standing: number, how: Partial<Cut> = {}): Move[] {
  const seen = (_: unknown, from: number) => Math.max(from, standing);
  const writer = new PathWriter({ clear: 10, sidewaysStep: 1, rampAngle: 10, depthPerPass: DEPTH, highest: seen, tallest: seen, onMove: () => {} });
  writer.cut(loop, { ...cut, ...how });
  return writer.path as Move[];
}
const levelsOf = (moves: Move[]) => [...new Set(moves.filter((m) => m.kind === 'feed').map((m) => Math.round(m.z * 100) / 100))];

describe('a cut', () => {
  it('takes what stands too high in passes, and never goes straight down into it', () => {
    const moves = write(3.5);
    const levels = [3.5, ...levelsOf(moves)];
    expect(levels.at(-1)).toBe(0);
    for (const [i, z] of levels.slice(1).entries()) expect(levels[i]! - z).toBeLessThanOrEqual(DEPTH * 1.25 + 0.01);
    moves.forEach((m, i) => {
      const before = moves[i - 1];
      if (m.kind === 'plunge' && before && m.x === before.x && m.y === before.y) expect(before.z - m.z).toBeLessThanOrEqual(1);
    });
  });

  it('comes down beside the wall and leaves the same way when little is left', () => {
    const moves = write(DEPTH);
    expect(levelsOf(moves)).toEqual([0]);
    const down = moves.find((m) => m.kind === 'plunge')!;
    expect(moves.at(-1)).toMatchObject({ kind: 'feed', x: down.x, y: down.y });
    expect(down).not.toMatchObject({ x: 0, y: 0 });
  });
});
