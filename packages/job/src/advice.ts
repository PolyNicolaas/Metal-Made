import type { AdviceInput } from '@metal-made/advice';
import { reachOf } from '@metal-made/advice';
import type { Catalog, Tool } from '@metal-made/catalog';
import { move, type Triangles } from '@metal-made/toolpath';
import type { Job } from './job';
import { sideFor, type SettledJob } from './settle';
import start from './starting-values.json';
import { levelSides, lookOf } from './turns';

const CLEARANCE = 5; // above the blank
const asTool = ({ id, diameter, cuttingLength }: Tool) => ({ id, diameter: diameter.value, cuttingLength: cuttingLength.value });

/** What the advice needs to know about a job. */
export function adviceInput(job: Job, settled: SettledJob, triangles: Triangles, catalog: Catalog): AdviceInput {
  const { mill, tools, sides, measured, suggested, post, canStep } = settled;
  const [x, y] = reachOf(mill);
  const around = Math.max(...tools.map((t) => t.tool.diameter.value)) + 2 * start.besidePart;
  const offset = Math.max(...tools.map((t) => t.measured.offset));
  // the blank reaches this far above and below the part, whichever way the part lies
  const lying = move(triangles, job.turned);
  let [low, high] = [Infinity, -Infinity];
  for (let i = 2; i < lying.length; i += 3) [low, high] = [Math.min(low, lying[i]!), Math.max(high, lying[i]!)];
  const spare = suggested.measured.stockTop - (high - low);
  return {
    triangles: lying,
    sides: levelSides(mill.sides.map((s) => sideFor(mill, s))).map(({ id, pose }) => ({ id, look: lookOf(pose) })),
    chosen: job.sideIds,
    between: sides.filter((s) => s.between).map((s) => lookOf(s.pose)),
    canTurn: canStep,
    tools: tools.map((t) => asTool(t.tool)),
    allTools: catalog.tools.map(asTool),
    holderRadius: Math.max(...tools.map((t) => t.holder.nutRadius.value)),
    post: post !== null,
    room: [x - around, y - around, mill.travel.z.max - offset - CLEARANCE + measured.tableOffset - spare],
  };
}
