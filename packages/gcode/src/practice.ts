import type { Move, PathItem, Plan } from '@metal-made/toolpath';
import { writeProgram } from './program';
import type { GcodeJob } from './types';

/** Once around everything a path covers, at the height where it starts, which is clear of the blank. */
export function outline(path: PathItem[]): Move[] {
  const moves = path.filter((item) => item.kind !== 'stage');
  const [start] = moves;
  if (!start) return [];
  const [xs, ys] = [moves.map((m) => m.x), moves.map((m) => m.y)];
  const least = (v: number[]) => v.reduce((a, b) => Math.min(a, b));
  const most = (v: number[]) => v.reduce((a, b) => Math.max(a, b));
  const [x0, x1, y0, y1] = [least(xs), most(xs), least(ys), most(ys)];
  const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]] as const;
  return [start, ...corners.map(([x, y]): Move => ({ kind: 'feed', x, y, z: start.z }))];
}

/**
 * The same job without a cut: every stop, tool change, check and turn of the table, but the spindle stays off and each
 * tool only goes once around above the blank. It shows a wrong turn, a wrong length or a blank in another place.
 */
export function writePractice(plan: Plan, job: GcodeJob): string {
  const sides = plan.sides.map((s) => ({ ...s, path: outline(s.path) }));
  return writeProgram({ ...plan, sides, around: null }, { ...job, practice: true }, sides);
}
