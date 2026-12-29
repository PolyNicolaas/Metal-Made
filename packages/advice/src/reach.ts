import type { Mill } from '@metal-made/catalog';

type Size = readonly [number, number, number];
const ORDERS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]] as const;

/**
 * The largest block the mill can pass over with the part in the middle of the table. It leaves out the
 * tool, the vise and the stock around the part, so a part must be smaller than this to have a chance.
 */
export function reachOf({ travel: { x, y, z }, centre }: Mill): Size {
  const around = ({ min, max }: { min: number; max: number }, middle: number) => 2 * Math.max(0, Math.min(middle - min, max - middle));
  return [around(x, centre.x.value), around(y, centre.y.value), z.max - z.min];
}

/** Whether a part of this size is within reach in at least one way of laying it down. */
export function withinReach(size: Size, mill: Mill): boolean {
  const reach = reachOf(mill);
  return ORDERS.some((order) => order.every((from, axis) => size[from] <= reach[axis]!));
}
/** Whether a part of this size is within reach in the way it lies. */
export const withinReachAsLaid = (size: Size, mill: Mill): boolean => reachOf(mill).every((most, axis) => size[axis]! <= most);
