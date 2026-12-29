import { mayCut, toolsToPlanWith, type Catalog, type Holder, type Material, type Mill, type Tool } from '@metal-made/catalog';
import { choose, prefer } from './choose';
import { deepestAdvised, pastAdvice, suggestCutting } from './cutting';
import type { CuttingValue, Job, JobTool, ToolMeasurement } from './job';
import start from './starting-values.json';

export interface SettledTool {
  tool: Tool;
  holder: Holder;
  number: number;
  measured: Record<ToolMeasurement, number>;
  cutting: Record<CuttingValue, number>;
  /** Cutting values past what is advised. */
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
    return { tool, holder, number, measured: prefer(own.measured, suggested.measured), cutting, past: pastAdvice(cutting, { ...suggested.cutting, depthPerPass: deepestAdvised(material, tool) }, job.finish), rubs: cutting.feed < suggested.cutting.feed * start.leastFeedShare, mostStickOut, suggested };
  });
}

/** The most any of the tools pushes on the part, in newton. A rough estimate for one tooth at full depth. */
export const pushOf = ({ cuttingForce }: Material, tools: SettledTool[]) =>
  Math.max(...tools.map(({ tool, cutting }) => (cuttingForce.value * cutting.depthPerPass * cutting.feed) / (cutting.spindle * tool.flutes.value)));
