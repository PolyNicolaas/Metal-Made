import { apply, inverse } from './geometry';
import type { AroundPlan, Finding, PlanInput, SidePlan, ToolUse, Toward } from './types';
import rules from './rules.json';

const SLACK = rules.travel.slack;
const STRAIGHT = rules.travel.straight; // tilted further than this from the table's own directions, a side has no simple way to move the blank
const AXES = ['x', 'y', 'z'] as const;
/** Ways to move the blank on the table, along X, Y and up, each with the way back. */
const WAYS: [Toward, Toward][] = [['left', 'right'], ['front', 'back'], ['down', 'up']];
const wayBack = (way: Toward) => WAYS.flatMap(([a, b]) => (a === way ? [b] : b === way ? [a] : []))[0]!;

/** Where one tool's path leaves the mill's travel, and what would bring it back: for each cause and direction, the worst place. */
export function pastTravel(plans: Pick<SidePlan | AroundPlan, 'side' | 'path'>[], tool: ToolUse['tool'], travel: PlanInput['mill']['travel']): Finding[] {
  const worst = new Map<string, Finding & { values: { distance: number } }>();
  const add = (finding: Omit<Finding, 'level' | 'code' | 'tool' | 'values'>, distance: number) => {
    const key = `${finding.cause} ${finding.axis} ${finding.toward}`;
    if (distance > (worst.get(key)?.values.distance ?? 0)) worst.set(key, { level: 'problem', code: 'past-travel', tool: tool.number, ...finding, values: { distance } });
  };
  for (const { side, path } of plans) {
    AXES.forEach((axis, k) => {
      const { min, max } = travel[axis];
      const lift = axis === 'z' ? tool.offset : 0;
      let [low, high] = [Infinity, -Infinity];
      for (const m of path) if (m.kind !== 'stage') [low, high] = [Math.min(low, m[axis] + lift), Math.max(high, m[axis] + lift)];
      const [under, over] = [min - low, high - max];
      if (Math.max(under, over) <= SLACK) return;
      if (axis === 'z' && over > SLACK) return add({ cause: 'lift', axis, side: side.id }, over);
      if (high - low > max - min) return add({ cause: 'size', axis, side: side.id }, high - low - (max - min));
      // the blank goes back by as much as the path is over, seen from the table
      const back = apply(inverse(side.pose), ...(AXES.map((_, i) => (i === k ? (over > SLACK ? -1 : 1) : 0)) as [number, number, number]));
      const along = back.findIndex((v) => Math.abs(v) > STRAIGHT);
      add({ cause: 'place', axis, side: side.id, ...(along >= 0 && { toward: WAYS[along]![back[along]! < 0 ? 0 : 1]! }) }, Math.max(under, over));
    });
  }
  // when two sides want the blank to go opposite ways, only a smaller one fits
  const found = [...worst.values()];
  return found.flatMap((f): Finding[] => {
    const other = f.toward && found.find((g) => g.toward === wayBack(f.toward!));
    if (!other) return [f];
    const { toward, ...rest } = f;
    return found.indexOf(f) < found.indexOf(other) ? [{ ...rest, cause: 'size', values: { distance: f.values.distance + other.values.distance } }] : [];
  });
}
