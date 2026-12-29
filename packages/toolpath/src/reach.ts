import type { Box } from './geometry';
import type { Layout } from './layout';
import rules from './rules.json';
import type { Finding, PlanInput, Side, SideInput, ToolUse } from './types';

const NOTHING_TO_DO = rules.reach.nothingToDo;
const OPPOSITE = 0.9999;

/** Whether two sides look at the part from opposite directions. */
const facesAway = ({ pose: a }: Side, { pose: b }: Side) => a[6] * b[6] + a[7] * b[7] + a[8] * b[8] < -OPPOSITE;

/** How far the tool moves clear of the blank. */
export const clearance = rules.clearance;
/** The lowest a tool's tip can come, for the travel of the mill. Measured along the tool, from the centre of rotation. */
export const lowestByTravel = ({ travel }: Pick<PlanInput['mill'], 'travel'>, { offset }: Pick<ToolUse['tool'], 'offset'>) => travel.z.min - offset + rules.travelMargin;
/** The deepest a tool can go into a blank before its holder comes too close. */
export const deepestByStickOut = ({ stickOut }: Pick<ToolUse['tool'], 'stickOut'>) => stickOut - rules.blankGap;

/** How deep this side may cut, and what sets that limit. */
export function depthLimit(input: SideInput, layout: Layout, side: Side, fromAbove: boolean, stock: Box, part: Box) {
  const { tool, mill, sides } = input;
  const findings: Finding[] = [];
  const top = stock[5];
  const byTravel = lowestByTravel(mill, tool);
  const byStickOut = top - deepestByStickOut(tool);
  // a round end goes that much deeper, because it cuts a wall to size only above its middle
  const deeper = tool.round ? tool.diameter / 2 : 0;
  let floor = fromAbove ? Math.max(layout.part[2] - deeper, layout.aboveJaws) : stock[2];
  if (fromAbove && floor > layout.part[2] + NOTHING_TO_DO) findings.push({ level: 'note', code: 'bottom-gripped', side: side.id, values: { height: floor - layout.part[2] } });
  let limit: 'limited-by-travel' | 'limited-by-stick-out' | null = null;
  if (byTravel > floor) [floor, limit] = [byTravel, 'limited-by-travel'];
  if (byStickOut > floor) [floor, limit] = [byStickOut, 'limited-by-stick-out'];
  // the turn from the other side cuts the far half
  if (side.between && sides.some((s) => facesAway(s, side))) floor = Math.max(floor, (part[2] + part[5]) / 2 - rules.pastMiddle - deeper);
  if (!fromAbove && floor < part[2] - deeper) floor = part[2] - deeper;
  if (floor >= top - NOTHING_TO_DO) {
    const cause = limit === 'limited-by-travel' ? 'travel' : limit ? 'stick-out' : 'vise';
    return { floor, findings: [{ level: 'note', code: 'out-of-reach', side: side.id, cause, values: { distance: floor - top } } satisfies Finding], reachable: false };
  }
  // at an angle, the depth counts from the corner of the tilted blank and says little
  // no news when the side across cuts the rest
  const restCut = !fromAbove && sides.some((s) => facesAway(s, side)) && floor < (part[2] + part[5]) / 2;
  if (limit && !side.angled && !restCut) findings.push({ level: 'note', code: limit, side: side.id, values: { depth: top - floor } });
  return { floor, findings, reachable: true };
}

/** The lowest height above the table that may be cut from beside it, and how far the middle of the tool stays above that. */
export function lowestOf(layout: Layout, tool: ToolUse['tool']) {
  // the smooth shank must stay clear too, when it is wider than the cutting edges
  const wider = tool.shankDiameter > tool.diameter ? (tool.shankDiameter - tool.diameter) / 2 + rules.shankGap : 0;
  return { lowestCut: layout.post ? layout.aboveJaws : Math.max(layout.part[2], layout.aboveJaws), cutterAbove: tool.diameter / 2 + wider };
}
/** How near to the table the middle of the tool may come from a level side. */
export function levelReach(layout: Layout, tool: ToolUse['tool']): number {
  const { lowestCut, cutterAbove } = lowestOf(layout, tool);
  // over a post there is room to pass the holder above the jaws, wherever the vise ends
  const lowestHolder = layout.post ? layout.aboveJaws - rules.gripGap : layout.table;
  return Math.max(lowestCut + cutterAbove, lowestHolder + tool.holderRadius + rules.holderGap);
}
