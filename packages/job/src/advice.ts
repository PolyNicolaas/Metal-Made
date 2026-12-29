import type { Advice, AdviceInput } from '@metal-made/advice';
import { reachOf } from '@metal-made/advice';
import { isRound, madeForOther, mayCut, toolsToPlanWith, type Catalog, type Tool } from '@metal-made/catalog';
import { deepestByStickOut, inverse, lowestByTravel, move, multiply, type Triangles } from '@metal-made/toolpath';
import { laid, otherTool, type Job } from './job';
import type { SettledJob } from './settle';
import { sideFor } from './settle-sides';
import start from './starting-values.json';
import { levelSides, lookOf } from './turns';

const CLEARANCE = 5; // above the blank
const asTool = ({ id, diameter, cuttingLength }: Tool) => ({ id, diameter: diameter.value, cuttingLength: cuttingLength.value });

/** The tools worth advising, with the same kind of end as the first one, because the advice only compares diameters: one for each diameter. The chosen ones come first, then those known to suit the material. */
function toolsToAdvise({ mill, material, tools }: SettledJob, catalog: Catalog): Tool[] {
  const chosen = tools.map((t) => t.tool);
  const others = toolsToPlanWith(catalog, mill).filter((tool) => !madeForOther(tool, material) && mayCut(tool, material) && isRound(tool) === isRound(chosen[0]!));
  const inOrder = [...chosen, ...others.filter((tool) => tool.cuts), ...others.filter((tool) => !tool.cuts)];
  return inOrder.filter((tool, i) => inOrder.findIndex((o) => o.diameter.value === tool.diameter.value) === i);
}

/** What the advice needs to know about a job. */
export function adviceInput(job: Job, settled: SettledJob, triangles: Triangles, catalog: Catalog): AdviceInput {
  const { mill, tools, sides, measured, suggested, post, carry, canStep, above, bar } = settled;
  const [x, y] = reachOf(mill);
  const around = Math.max(...tools.map((t) => t.tool.diameter.value)) + 2 * start.besidePart;
  const offset = Math.max(...tools.map((t) => t.measured.offset));
  // the blank reaches this far above and below the part, whichever way the part lies
  const lying = move(triangles, job.turned);
  let [low, high] = [Infinity, -Infinity];
  for (let i = 2; i < lying.length; i += 3) [low, high] = [Math.min(low, lying[i]!), Math.max(high, lying[i]!)];
  // the deepest that all of the tools can go
  const stickOut = Math.min(...tools.map((t) => deepestByStickOut(t.measured)));
  const lowest = Math.max(...tools.map((t) => lowestByTravel(mill, t.measured)));
  const widest = bar ? bar.fixture.bar.max - 2 * start.besideInBar : Infinity;
  const spare = suggested.measured.stockTop - (high - low);
  return {
    drawn: inverse(job.turned),
    triangles: lying,
    sides: levelSides(mill.sides.map((s) => sideFor(mill, s))).map(({ id, pose }) => ({ id, look: lookOf(pose) })),
    reach: {
      belowTop: stickOut - above,
      aboveBottom: Math.max(0, lowest + measured.tableOffset - (spare - above)),
      belowFace: stickOut - start.besidePart,
      pastMiddle: -lowest,
    },
    chosen: job.sideIds,
    between: sides.filter((s) => s.between).map((s) => lookOf(s.pose)),
    canTurn: canStep,
    tools: tools.map((t) => asTool(t.tool)),
    allTools: toolsToAdvise(settled, catalog).map(asTool),
    holderRadius: Math.max(...tools.map((t) => t.holder.nutRadius.value)),
    carry,
    post: post !== null,
    room: [Math.min(x - around, widest), Math.min(y - around, widest), mill.travel.z.max - offset - CLEARANCE + measured.tableOffset - spare],
  };
}

/** Cuts what the advice found, without changing the tool or the way the part lies. */
export const startAdvised = (job: Job, advice: Advice | null): Job => ({
  ...job,
  asAdvised: false,
  sideIds: [...job.sideIds, ...(advice?.addSides ?? []).filter((id) => !job.sideIds.includes(id))],
  improve: { ...job.improve, post: job.improve.post || advice?.post === true, steps: job.improve.steps || advice?.step != null },
});
export const layAdvised = (job: Job, { turn, sides }: NonNullable<Advice['lie']>): Job => ({ ...laid(job, multiply(turn, job.turned)), sideIds: sides });
/** Changed cutting values belong to the tool they were set for. */
export const toolAdvised = (job: Job, toolId: string): Job => ({ ...job, tools: job.tools.map((own, i) => (i ? own : otherTool(own, toolId))) });

/** Follows everything in the advice. With another tool or another way to lie, the app looks at the part once more. */
export function followAdvice(job: Job, advice: Advice): Job {
  const { lie, tool } = advice;
  if (!lie && !tool) return startAdvised(job, advice);
  const turned = lie ? layAdvised(job, lie) : job;
  return { ...(tool ? toolAdvised(turned, tool.id) : turned), asAdvised: true };
}
/** Whether the advice asks for anything that the job doesn't do yet. */
export const hasMore = ({ improve }: Job, { lie, tool, addSides, post, step }: Advice) => Boolean(lie || tool || addSides.length || (post && !improve.post) || (step !== null && !improve.steps));
