import { apply, SAME, type Matrix } from './geometry';
import type { SidePlan } from './types';

/** Turns a view about the tool, so that up from the table is up in the view, as far as it isn't towards the tool. */
export function tableDown(pose: Matrix): Matrix {
  const across = Math.hypot(pose[2], pose[5]);
  const [x, y] = [pose[2] / across, pose[5] / across];
  return x === 0 && y === 1 ? SAME : [y, -x, 0, x, y, 0, 0, 0, 1];
}
/** Moves a path from one view to another. */
export const turnPath = (path: SidePlan['path'], m: Matrix): SidePlan['path'] =>
  m.every((v, i) => v === SAME[i])
    ? path
    : path.map((item) => {
        if (item.kind === 'stage') return item;
        const [x, y, z] = apply(m, item.x, item.y, item.z);
        return { ...item, x, y, z };
      });
