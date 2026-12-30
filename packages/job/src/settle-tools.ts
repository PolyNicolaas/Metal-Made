import { mayCut, toolsToPlanWith, type Catalog, type Holder, type Material, type Mill, type Tool } from '@metal-made/catalog';
import { choose, prefer } from './choose';
import { deepestAdvised, suggestCutting } from './cutting';
import { cuttingValues, finishingValues, type CuttingValue, type Job, type JobTool, type ToolMeasurement } from './job';
import { isPast, limitsOf, type Limit } from './limits';
import start from './starting-values.json';

export interface SettledTool {
  tool: Tool;
  holder: Holder;
  number: number;
  measured: Record<ToolMeasurement, number>;
  cutting: Record<CuttingValue, number>;
  /** Which cutting values are fine. The advised feed already follows the chosen spindle speed. */
  limits: Record<CuttingValue, Limit>;
  /** Cutting values that ask more of the tool, or leave a rougher part, than what is advised. */
  past: CuttingValue[];
  /** Whether it moves so slowly for its spindle speed that its teeth rub instead of cut. */
  rubs: boolean;
  /** The furthest it can stick out with enough of it left in the holder. Null when its length isn't known. */
  mostStickOut: number | null;
  suggested: { number: number; measured: Record<ToolMeasurement, number>; cutting: Record<CuttingValue, number> };
}

/** Whether the tool sticks out so far that the collet holds too little of it. */
export const isLooselyHeld = ({ measured, mostStickOut }: SettledTool) => mostStickOut !== null && measured.stickOut > mostStickOut;

/** Fills in what the person left open about every tool of the job. */
export function settleTools(job: Job, material: Material, mill: Mill, catalog: Catalog, preferred?: string): SettledTool[] {
  const holders = mill.holders.map((id) => catalog.holders.find((h) => h.id === id)!);
  const usable = toolsToPlanWith(catalog, mill);
  const taken = new Set(job.tools.map((t) => t.number));
  let free = start.toolNumber;
  return job.tools.map((own: JobTool) => {
    // when the person hasn't chosen, a material that is picky about tools gets the thickest one made for it
    const made = material.narrow ? usable.filter((o) => mayCut(o, material)).sort((a, b) => b.diameter.value - a.diameter.value)[0] : undefined;
    const tool = choose(usable, own.toolId, made?.id ?? preferred);
    const holder = choose(holders, own.holderId);
    while (taken.has(free)) free++;
    const suggestedNumber = free;
    const number = own.number ?? free++;
    const mostStickOut = tool.overallLength ? Math.max(1, Math.floor(tool.overallLength.value - holder.grip.value)) : null;
    const suggestedStickOut = Math.min(start.stickOut, mostStickOut ?? Infinity);
    const stickOut = own.measured.stickOut ?? suggestedStickOut;
    const suggested = {
      number: suggestedNumber,
      cutting: suggestCutting(material, tool, mill, own.cutting),
      measured: { stickOut: suggestedStickOut, offset: Number((holder.length.value + stickOut - mill.spindleFace.value).toFixed(3)) },
    };
    // the finishing passes are never deeper than the rough ones, unless the person says so
    suggested.cutting.finishDepth = Math.min(suggested.cutting.finishDepth, own.cutting.depthPerPass ?? suggested.cutting.depthPerPass);
    const cutting = prefer(own.cutting, suggested.cutting);
    const limits = limitsOf(material, cutting, { ...suggested.cutting, depthPerPass: deepestAdvised(material, tool) });
    const past = cuttingValues.filter((k) => (job.finish || !finishingValues.includes(k)) && isPast(cutting[k], limits[k]));
    return { tool, holder, number, measured: prefer(own.measured, suggested.measured), cutting, limits, past, rubs: cutting.feed < suggested.cutting.feed * start.leastFeedShare, mostStickOut, suggested };
  });
}

/** The most any of the tools pushes on the part, in newton. A rough estimate for one tooth at full depth. */
export const pushOf = ({ cuttingForce }: Material, tools: SettledTool[]) =>
  Math.max(...tools.map(({ tool, cutting }) => (cuttingForce.value * cutting.depthPerPass * cutting.feed) / (cutting.spindle * tool.flutes.value)));
