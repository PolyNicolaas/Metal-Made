import { MAX_LOAD } from './load';
import rules from './rules.json';

/** How many times what is advised a job may ask for before the simulator can stop it. For an app that wants to say so while a value is chosen. Only the simulator itself decides. */
export const stopsAt = {
  /** How hard the tool works. A little lower than where it stops, because the grid can make a cut look heavier. */
  load: MAX_LOAD / rules.load.overcounts,
  /** How wide a narrow cut is. */
  width: rules.mover.wide,
  /** How far the part moves on its post. */
  bend: rules.judge.farBent,
};
