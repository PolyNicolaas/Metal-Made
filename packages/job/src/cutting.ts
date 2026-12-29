import { isRound, type Amount, type Material, type Mill, type Tool } from '@metal-made/catalog';
import { cuttingValues, finishingValues, type CuttingValue, type JobTool } from './job';
import { clamp, roundTo } from './numbers';
import start from './starting-values.json';

type Speeds = Partial<Pick<JobTool['cutting'], 'spindle' | 'feed'>>;

/**
 * Starting values for a material and tool, within what the mill can do. The feed follows the spindle speed that is
 * chosen, so that each tooth keeps cutting the same chip, and the feed going down is never raised by a faster feed.
 */
export function suggestCutting({ cutting: c }: Material, tool: Tool, mill: Mill, chosen: Speeds = {}): Record<CuttingValue, number> {
  const scale = tool.diameter.value / c.referenceDiameter.value;
  const spindle = clamp(c.spindle.value, mill.spindle);
  const turning = clamp(chosen.spindle ?? spindle, mill.spindle);
  // passes of a round end leave ridges between them, so they lie closer together
  const closest = (ridge: number) => (isRound(tool) ? roundTo(Math.min(c.sidewaysStep.value, Math.sqrt(4 * ridge * (tool.diameter.value - ridge)) / tool.diameter.value), start.roundShareTo) : c.sidewaysStep.value);
  const finishDepth = c.finishDepth?.value ?? start.finish.depth;
  const feed = Math.min(mill.maxFeed.value, roundTo(turning * tool.flutes.value * c.chipPerTooth.value * scale, start.roundFeedTo));
  return {
    spindle,
    feed,
    plunge: roundTo(Math.min(feed, chosen.feed ?? feed) * start.plungeShare, start.roundFeedTo),
    depthPerPass: roundTo((c.carefulDepth ?? c.depthPerPass).value * scale, start.roundDepthTo),
    sidewaysStep: closest(start.ridge.rough),
    rampAngle: c.rampAngle.value,
    leaveWalls: scale < start.finish.smallToolShare ? start.finish.leaveWallsSmallTool : start.finish.leaveWalls,
    leaveFlats: start.finish.leaveFlats,
    finishDepth: isRound(tool) ? Math.min(finishDepth, roundTo(closest(start.ridge.finish) * tool.diameter.value, start.roundDepthTo)) : finishDepth,
    finishStep: closest(start.ridge.finish),
  };
}

/** Where a suggestion comes from: a value of the material's file, or null when the app chose it. */
export function sourceOfCutting({ cutting: c }: Material, key: CuttingValue): Amount | null {
  switch (key) {
    case 'spindle':
      return c.spindle;
    case 'feed':
      return c.chipPerTooth;
    case 'depthPerPass':
      return c.carefulDepth ?? c.depthPerPass;
    case 'sidewaysStep':
    case 'finishStep':
      return c.sidewaysStep;
    case 'rampAngle':
      return c.rampAngle;
    case 'finishDepth':
      return c.finishDepth ?? null;
    default:
      return null;
  }
}

/** The deepest advised pass, which can be more than what the app suggests. */
export const deepestAdvised = ({ cutting: c }: Material, tool: Tool) => roundTo((c.depthPerPass.value * tool.diameter.value) / c.referenceDiameter.value, start.roundDepthTo);

/** Changed values that ask more of the tool, or leave a rougher part, than what is advised. The advised feed already follows the chosen spindle speed. */
export const pastAdvice = (chosen: Record<CuttingValue, number>, advised: Record<CuttingValue, number>, finish: boolean) =>
  cuttingValues.filter((k) => (finish || !finishingValues.includes(k)) && chosen[k] > advised[k]);
