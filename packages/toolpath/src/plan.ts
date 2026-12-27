import { layOut } from './layout';
import { leftover } from './leftover';
import rules from './rules.json';
import { planSide } from './side';
import type { Finding, Plan, PlanInput, SidePlan } from './types';

const SLACK = 0.01;
const TRAVEL_SLACK = 0.005;
const AXES = ['x', 'y', 'z'] as const;

/** What is wrong before any path is made. */
function check({ stock, cutting, mill, tool }: PlanInput, { stock: s, part: p }: Pick<Plan, 'stock' | 'part'>): Finding[] {
  const out: Finding[] = [];
  const problem = (wrong: boolean, code: Finding['code'], values?: Record<string, number>) => {
    if (wrong) out.push({ level: 'problem', code, ...(values && { values }) });
  };
  const underside = stock.top - stock.size[2];
  problem(p[0] < s[0] - SLACK || p[3] > s[3] + SLACK || p[1] < s[1] - SLACK || p[4] > s[4] + SLACK, 'part-outside-stock');
  problem(p[2] < s[2] - SLACK, 'part-too-tall');
  problem(underside < -SLACK, 'stock-below-table');
  problem(stock.jawTop < underside - SLACK, 'stock-not-held');
  problem(cutting.spindle < mill.spindle.min || cutting.spindle > mill.spindle.max, 'spindle-speed', { min: mill.spindle.min, max: mill.spindle.max });
  problem(Math.max(cutting.feed, cutting.plunge) > mill.maxFeed, 'feed-too-fast', { max: mill.maxFeed });
  if (cutting.depthPerPass > tool.cuttingLength) out.push({ level: 'warning', code: 'deeper-than-tool', values: { length: tool.cuttingLength } });
  return out;
}

function secondsOf(path: SidePlan['path'], { mill, cutting }: PlanInput): number {
  const speed = { rapid: mill.maxFeed, plunge: cutting.plunge, feed: cutting.feed };
  let minutes = 0;
  let last = null;
  for (const m of path) {
    if (m.kind === 'stage') continue;
    if (last) minutes += Math.hypot(m.x - last.x, m.y - last.y, m.z - last.z) / speed[m.kind];
    last = m;
  }
  return minutes * 60 + rules.secondsPerSide;
}

/** Cell size for height maps of a blank this big. */
export const gridFor = (size: readonly number[]) => Math.min(rules.coarsestGrid, Math.max(rules.finestGrid, Math.max(...size) / rules.gridShare));

/** Plans the cuts for one tool. Slow for detailed parts, so run it away from the screen. */
export function plan(input: PlanInput): Plan {
  const layout = layOut(input, rules.gripGap);
  const findings = check(input, layout);
  const sides: SidePlan[] = [];
  const result = (seconds: number): Plan => ({
    sides,
    findings,
    usable: !findings.some((f) => f.level === 'problem'),
    seconds,
    stock: layout.stock,
    part: layout.part,
    placed: layout.triangles,
  });
  if (findings.some((f) => f.level === 'problem')) return result(0);

  const cell = gridFor(input.stock.size);
  let deepest = 0;
  for (const side of input.sides) {
    const made = planSide(input, layout, side, sides, cell);
    findings.push(...made.findings);
    if (made.plan) sides.push(made.plan);
    if (made.gouge > rules.maxGouge) findings.push({ level: 'problem', code: 'cuts-into-part', side: side.id, values: { depth: made.gouge } });
    deepest = Math.max(deepest, made.depth);
  }
  if (!sides.length) findings.push({ level: 'problem', code: 'nothing-to-cut' });

  const moves = sides.flatMap((s) => s.path).filter((m) => m.kind !== 'stage');
  for (const axis of AXES) {
    const { min, max } = input.mill.travel[axis];
    const lift = axis === 'z' ? input.tool.offset : 0;
    const over = moves.reduce((worst, m) => Math.max(worst, min - (m[axis] + lift), m[axis] + lift - max), 0);
    if (over > TRAVEL_SLACK) findings.push({ level: 'problem', code: 'past-travel', axis, values: { distance: over } });
  }
  if (deepest > input.tool.cuttingLength + SLACK) findings.push({ level: 'warning', code: 'shank-may-rub', values: { depth: deepest, length: input.tool.cuttingLength } });
  if (sides.length) {
    const volume = leftover(layout.triangles, layout.stock, layout.part[2], sides);
    if (volume > rules.leftoverReport) findings.push({ level: 'warning', code: 'material-left', values: { volume } });
  }
  return result(sides.reduce((sum, s) => sum + secondsOf(s.path, input), 0));
}
