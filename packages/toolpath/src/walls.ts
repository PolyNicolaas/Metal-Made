import { areaOf, grow, union, type Shape } from './flat';
import { boxOf, type Triangles } from './geometry';
import type { Wall } from './clear';
import type { Levels } from './levels';
import { RoundReach } from './round';
import { shadowsAt, type FlatFace } from './slices';
import type { ToolUse } from './types';
import rules from './rules.json';

const ROUND_CELLS = rules.walls.roundCells; // in the radius of a round end
/** Two shapes that differ less than this, in mm², are the same wall. */
export const SAME_AREA = rules.walls.sameArea;

export interface Walls {
  /** Where the middle of the tool may not come with its tip at a height. */
  at: (z: number) => Wall;
  /** What the part covers at a height the tool stops at, for a flat end. */
  shadows: Map<number, Shape>;
  /** Null for a flat end. */
  round: ((z: number) => Shape) | null;
  /** How far the tool stays off the wall at some heights, to keep its shank from rubbing. */
  offWall: Map<number, number>;
}

interface Asked {
  tool: ToolUse['tool'];
  /** How much further from the wall the smooth shank must stay than the cutter. 0 when it is clear anyway. */
  wider: number;
  top: number;
  flats: FlatFace[];
  narrow: boolean;
}

/** Works out where the walls of the part keep the tool, at every height it stops at. */
export function wallsFor(triangles: Triangles, { rough, fine }: Levels, { tool, wider, top, flats, narrow }: Asked): Walls {
  const radius = tool.diameter / 2;
  const offWall = new Map<number, number>();
  if (tool.round) {
    const reach = new RoundReach(triangles, boxOf(triangles), radius, radius / ROUND_CELLS);
    const round = keepRoundOff(reach, rough.map((l) => l.cut), { wider, cuttingLength: tool.cuttingLength, radius, top }, offWall);
    return { at: (z) => ({ shape: round(z), by: 0 }), shadows: new Map(), round, offWall };
  }
  const depths = [...new Set([...rough.flatMap((l) => [l.cut, l.z]), ...fine, ...flats.map((f) => f.z)])].sort((a, b) => b - a);
  const shadows = shadowsAt(triangles, depths);
  // stock beside the shank stands as wide as the first pass below that height left it, which kept its own distance too
  if (wider && !narrow)
    for (const z of depths) {
      const shank = z + tool.cuttingLength;
      const beside = shank < top && rough.find((l) => l.cut <= shank);
      if (!beside || beside.cut <= z) continue;
      const kept = union(grow(shadows.get(beside.cut)!, wider), shadows.get(z)!);
      if (areaOf(kept) - areaOf(shadows.get(z)!) > SAME_AREA) offWall.set(z, wider + (offWall.get(beside.cut) ?? 0));
      shadows.set(z, kept);
    }
  return { at: (z) => ({ shape: shadows.get(z)!, by: radius }), shadows, round: null, offWall };
}

/** Where the middle of a tool with a round end may not come, for a tip at each height. Its shank stays clear of what the passes above it left. */
function keepRoundOff(reach: RoundReach, passes: number[], { wider, cuttingLength, radius, top }: { wider: number; cuttingLength: number; radius: number; top: number }, offWall: Map<number, number>) {
  const known = new Map<number, Shape>();
  return function at(z: number): Shape {
    const seen = known.get(z);
    if (seen) return seen;
    let shape = reach.keepOff(z);
    // a pass takes a wall to its full width from the middle of the round end up
    const beside = z + cuttingLength < top ? passes.find((cut) => cut <= z + cuttingLength - radius) : undefined;
    if (wider && beside !== undefined && beside > z) {
      const kept = union(grow(at(beside), wider), shape);
      if (areaOf(kept) - areaOf(shape) > SAME_AREA) offWall.set(z, wider + (offWall.get(beside) ?? 0));
      shape = kept;
    }
    known.set(z, shape);
    return shape;
  };
}
