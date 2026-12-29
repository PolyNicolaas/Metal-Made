import { angledLooks, stepFor } from '@metal-made/advice';
import type { Mill } from '@metal-made/catalog';
import { apply, poseAt, type Side } from '@metal-made/toolpath';
import type { Job } from './job';
import { remembered } from './remember';
import type { LyingPart, SettledJob } from './settle';
import start from './starting-values.json';
import { angledSide, canGoAround, levelSides, lookOf, turnsBetween } from './turns';

/** Whether the tool comes from above on this side. */
export const looksDown = (mill: Mill, side: Pick<Side, 'angles'>) => apply(poseAt(mill, side.angles), 0, 0, 1)[2] === 1;
export const sideFor = (mill: Mill, { id, name, angles }: Mill['sides'][number]): Side => ({ id, name, angles, pose: poseAt(mill, angles) });

/** The sides to cut from: those the person chose, then the small turns between them, then those at an angle. */
export function settleSides({ sideIds, turned, improve }: Job, { triangles, lying }: LyingPart, mill: Mill, mayTilt: boolean): Pick<SettledJob, 'sides' | 'steps' | 'angled'> {
  const all = mill.sides.map((s) => sideFor(mill, s));
  let sides = all.filter((s) => looksDown(mill, s) || sideIds.includes(s.id));
  let steps: SettledJob['steps'] = null;
  if (improve.steps && canGoAround(mill, all)) {
    const looks = levelSides(all).map((s) => lookOf(s.pose));
    const suggested = remembered(triangles, `steps ${turned} ${looks}`, () => stepFor(lying, looks) ?? start.steps);
    const angle = Math.max(start.leastStep, improve.stepAngle ?? suggested);
    steps = { angle, suggested, least: start.leastStep };
    sides = [...sides, ...turnsBetween(mill, all, sides, angle)];
  }
  let angled: SettledJob['angled'] = null;
  if (improve.angled && mayTilt) {
    const own = all.map((s) => lookOf(s.pose));
    const { looks, down } = remembered(triangles, `angled ${turned} ${own}`, () => angledLooks(lying, own));
    const found = looks.map((l) => ({ side: angledSide(mill, l.look), for: l.for }));
    const able = found.flatMap(({ side, for: why }) => (side ? [{ side, for: why, on: !improve.skipAngles.includes(side.id) }] : []));
    angled = { sides: able, unreachable: down + found.length - able.length };
    // last, when the square sides have taken most away
    sides = [...sides, ...able.filter((s) => s.on).map((s) => s.side)];
  }
  return { sides, steps, angled };
}
