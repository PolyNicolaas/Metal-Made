import { planAround } from './around';
import { roundWidth } from './geometry';
import { layOut, type Layout } from './layout';
import { leftover } from './leftover';
import rules from './rules.json';
import { canCarry, postHeight } from './post';
import { planSide } from './side';
import { pastTravel } from './travel';
import type { AroundPlan, Finding, Plan, PlanInput, PlanStep, SidePlan, ToolUse } from './types';

const SLACK = rules.plan.slack;

/** What is wrong before any path is made. */
function check({ stock, part: place, mill, tools, sides, post: wanted, canCutMaterial }: PlanInput, { stock: s, part: p, room, aboveJaws, triangles }: Layout): Finding[] {
  const out: Finding[] = [];
  const problem = (wrong: boolean, code: Finding['code'], more?: Partial<Finding>) => {
    if (wrong) out.push({ level: 'problem', code, ...more });
  };
  const underside = stock.top - stock.size[2];
  problem(!canCutMaterial, 'material-not-ready');
  const { bar } = stock;
  if (bar) {
    const wide = roundWidth(triangles, p);
    problem(wide > stock.size[0] + SLACK, 'part-outside-bar', { values: { part: wide, blank: stock.size[0] } });
    problem(stock.size[0] < bar.min - SLACK || stock.size[0] > bar.max + SLACK, 'bar-not-for-collet', { values: { blank: stock.size[0], min: bar.min, max: bar.max } });
    problem(-underside > bar.below + SLACK, 'bar-too-low', { values: { distance: -underside - bar.below, blank: stock.size[2], below: bar.below } });
    problem(stock.jawTop - underside < bar.grip - SLACK, 'bar-too-short', { values: { held: Math.max(0, stock.jawTop - underside), needed: bar.grip, distance: bar.grip - (stock.jawTop - underside) } });
  } else (['x', 'y'] as const).forEach((axis, k) => problem(p[k]! < s[k]! - SLACK || p[k + 3]! > s[k + 3]! + SLACK, 'part-outside-stock', { axis, values: { part: p[k + 3]! - p[k]!, blank: stock.size[k]! } }));
  problem(p[2] < s[2] - SLACK, 'part-too-tall', { values: { part: p[5] - p[2], needed: p[5] - p[2] + place.below, blank: stock.size[2] } });
  problem(!bar && underside < -SLACK, 'stock-below-table', { values: { distance: -underside, top: stock.top, blank: stock.size[2] } });
  problem(!bar && stock.jawTop < underside - SLACK, 'stock-not-held', { values: { distance: underside - stock.jawTop, jaws: stock.jawTop, underside } });
  if (wanted) {
    const warn = (code: Finding['code'], values?: Record<string, number>) => out.push({ level: 'warning', code, ...(values && { values }) });
    const missing = Math.max(...tools.map(({ tool }) => postHeight(tool))) - (p[2] - (aboveJaws - rules.gripGap));
    if (missing > rules.postSlack) warn('post-too-short', { height: missing });
    if (room && !canCarry(room)) warn('post-no-room', { width: room.width, needed: rules.thinnestPost });
    if (sides.every(({ pose }) => pose[8] === 1)) warn('post-not-shaped');
  }
  tools.forEach(({ tool, cutting }, i) => {
    // a round end cuts a wall to size only above its middle, so it has to go that much below the part
    const room = p[2] - Math.max(aboveJaws, s[2]);
    if (tool.round && room < tool.diameter / 2 - SLACK) out.push({ level: 'warning', code: 'round-foot', tool: tool.number, values: { height: tool.diameter / 2 - Math.max(0, room) } });
    problem(cutting.spindle < mill.spindle.min || cutting.spindle > mill.spindle.max, 'spindle-speed', { tool: tool.number, values: { now: cutting.spindle, min: mill.spindle.min, max: mill.spindle.max } });
    problem(cutting.feed > mill.maxFeed, 'feed-too-fast', { tool: tool.number, values: { now: cutting.feed, max: mill.maxFeed } });
    problem(cutting.plunge > mill.maxFeed, 'plunge-too-fast', { tool: tool.number, values: { now: cutting.plunge, max: mill.maxFeed } });
    problem(tool.suits === false, 'tool-not-for-material', { tool: tool.number });
    problem(tools.findIndex((t) => t.tool.number === tool.number) < i, 'same-tool-number', { tool: tool.number, values: { place: i + 1 } });
    if (cutting.depthPerPass > tool.cuttingLength) out.push({ level: 'warning', code: 'deeper-than-tool', tool: tool.number, values: { depth: cutting.depthPerPass, length: tool.cuttingLength } });
  });
  return out;
}

function secondsOf(path: SidePlan['path'], { cutting }: ToolUse, maxFeed: number): number {
  const speed = { rapid: maxFeed, plunge: cutting.plunge, feed: cutting.feed, link: cutting.narrow?.link ?? cutting.feed };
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

/** Plans the cuts, one tool after the other. Slow for detailed parts, so run it away from the screen. `onStep` hears what it starts on. */
export function plan(input: PlanInput, onStep: (step: PlanStep) => void = () => {}): Plan {
  const layout = layOut(input, rules.gripGap);
  const findings = check(input, layout);
  const sides: SidePlan[] = [];
  let around: AroundPlan | null = null;
  const result = (seconds: number): Plan => ({
    sides,
    around,
    findings,
    usable: !findings.some((f) => f.level === 'problem'),
    seconds,
    stock: layout.stock,
    bar: layout.bar,
    part: layout.part,
    placed: layout.triangles,
    post: layout.post,
  });
  if (findings.some((f) => f.level === 'problem')) return result(0);

  // as fine as the part needs, however much of the blank is below it
  const cell = gridFor([input.stock.size[0], input.stock.size[1], layout.stock[5] - layout.part[2]]);
  let seconds = 0;
  // a later tool has nothing to add when an earlier one met the same limit, or left nothing
  const said = (f: Finding) =>
    findings.some((g) => g.code === f.code && g.side === f.side && JSON.stringify(g.values) === JSON.stringify(f.values)) || (f.code === 'nothing-left' && sides.some((s) => s.side.id === f.side));
  input.tools.forEach((use) => {
    const { tool } = use;
    const own: SidePlan[] = [];
    let offWalls = 0;
    for (const side of input.sides) {
      if (side.angled && tool.round) continue; // square sides already do slopes with a round end
      onStep({ doing: 'side', tool: tool.number, side: side.id });
      const made = planSide({ ...input, ...use }, layout, side, sides, cell);
      // the small turns between sides are the app's own, so what they can't do is no news
      if (!side.between)
        for (const f of made.findings) if (!said(f)) findings.push({ ...f, tool: tool.number });
      if (!side.between) offWalls = Math.max(offWalls, made.offWalls);
      if (made.plan) {
        own.push(made.plan);
        sides.push(made.plan);
        seconds += secondsOf(made.plan.path, use, input.mill.maxFeed);
      }
      if (made.gouge > rules.maxGouge) findings.push({ level: 'problem', code: 'cuts-into-part', side: side.id, tool: tool.number, values: { depth: made.gouge } });
    }
    if (offWalls) findings.push({ level: offWalls > rules.offWallsWarning && !input.goesOn ? 'warning' : 'note', code: 'kept-off-walls', tool: tool.number, values: { length: tool.cuttingLength, gap: offWalls } });
    if (!own.length && input.tools.length > 1) findings.push({ level: 'warning', code: 'tool-not-needed', tool: tool.number });

    findings.push(...pastTravel(own, tool, input.mill.travel));
  });
  if (!sides.length) {
    const cause = findings.find((f) => f.code === 'out-of-reach')?.cause ?? 'empty';
    findings.push({ level: 'problem', code: 'nothing-to-cut', cause });
  }
  // the tool that is still in the spindle does it
  const last = input.tools.find(({ tool }) => tool.number === sides.at(-1)?.tool);
  if (input.around && last) {
    onStep({ doing: 'around', tool: last.tool.number });
    around = last.tool.round ? null : planAround(input, layout, last, sides);
    if (around) {
      seconds += around.seconds + rules.secondsPerSide;
      findings.push(...pastTravel([around], last.tool, input.mill.travel));
    } else findings.push({ level: 'note', code: 'around-not-possible' });
  }
  if (sides.length && !input.goesOn) {
    const volume = leftover(layout.solid, layout, sides);
    if (volume > rules.leftoverReport) findings.push({ level: 'warning', code: 'material-left', values: { volume } });
  }
  return result(seconds);
}
