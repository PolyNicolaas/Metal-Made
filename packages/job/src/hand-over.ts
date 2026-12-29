import { isRound, mayCut, type Material, type Tool } from '@metal-made/catalog';
import type { GcodeJob } from '@metal-made/gcode';
import type { SimulatorInput } from '@metal-made/simulator';
import { fromBelow, mostBend, move, type Plan, type PlanInput, type Triangles } from '@metal-made/toolpath';
import { deepestAdvised } from './cutting';
import type { Job, Measurement } from './job';
import { clamp, roundTo } from './numbers';
import type { SettledJob } from './settle';
import { pushOf } from './settle-tools';
import start from './starting-values.json';

/** The deepest cut that may be wider than the material allows. */
const shallowFor = ({ narrow, cutting: c }: Material, tool: Tool) => (narrow!.shallow.value * tool.diameter.value) / c.referenceDiameter.value;
/** How fast a tool goes back over ground that is already cleared. */
const linkFeed = ({ mill }: SettledJob, feed: number) => Math.min(mill.maxFeed.value, roundTo(feed * start.linkShare, start.roundFeedTo));

/** What the planner needs to know of a settled job. */
export function planInput(job: Job, settled: SettledJob, triangles: Triangles): PlanInput {
  const { mill, measured: m, bar } = settled;
  const from = ({ min, max }: { min: number; max: number }, centre: number) => ({ min: min - centre, max: max - centre });
  return {
    triangles: move(triangles, job.turned),
    stock: { size: [m.stockX, m.stockY, m.stockZ], centre: [m.centreX, m.centreY], top: m.stockTop, jawTop: m.jawTop, bar: bar && { min: bar.fixture.bar.min, max: bar.fixture.bar.max, grip: bar.fixture.grip.value, below: bar.fixture.below.value } },
    part: { shift: [0, 0], below: settled.above },
    post: settled.post && { width: settled.post.width },
    mill: { travel: { ...mill.travel, x: from(mill.travel.x, mill.centre.x.value), y: from(mill.travel.y, mill.centre.y.value) }, tableOffset: m.tableOffset, maxFeed: mill.maxFeed.value, spindle: mill.spindle },
    canCutMaterial: !settled.material.notReady,
    tools: settled.tools.map(({ tool, holder, number, measured, cutting: { leaveWalls, leaveFlats, finishDepth, finishStep, ...cutting } }) => {
      const narrow = settled.material.narrow ? { shallow: shallowFor(settled.material, tool), link: linkFeed(settled, cutting.feed) } : null;
      const finish = { leaveWalls, leaveFlats, depth: finishDepth, sidewaysStep: finishStep };
      return {
        tool: { number, diameter: tool.diameter.value, round: isRound(tool), cuttingLength: tool.cuttingLength.value, shankDiameter: tool.shankDiameter.value, ...measured, holderRadius: holder.nutRadius.value, suits: mayCut(tool, settled.material) },
        cutting: { ...cutting, narrow, finish: settled.finish ? finish : null },
      };
    }),
    sides: settled.sides,
    around: settled.around,
  };
}

/** What the gcode writer needs to know of it. */
export function gcodeJob(settled: SettledJob, partName: string): GcodeJob {
  const { mill, material, measured: m } = settled;
  return {
    part: partName,
    mill,
    materialName: material.name,
    tools: settled.tools.map(({ tool, number, measured, cutting }) => ({ number, name: tool.name, stickOut: measured.stickOut, offset: measured.offset, cutting: { ...cutting, link: linkFeed(settled, cutting.feed) } })),
    stock: { size: [m.stockX, m.stockY, m.stockZ], centre: [m.centreX, m.centreY], top: m.stockTop },
    tableOffset: m.tableOffset,
    guesses: settled.asked.guessed,
    beta: material.beta !== undefined,
  };
}

/** The first of two programs: what is cut from below, while the blank is still whole. It lies upside down in the same place. Null when there is nothing to cut there. */
export function underInput(settled: SettledJob, input: PlanInput, { stock, placed }: Pick<Plan, 'stock' | 'placed'>): PlanInput | null {
  const triangles = settled.under?.found ? fromBelow(placed, stock) : null;
  return triangles && { ...input, triangles, part: { shift: [0, 0], below: 0 }, post: null, goesOn: true, sides: input.sides.filter((s) => s.pose[8] === 1), around: null };
}

const VISE: Measurement[] = ['viseX', 'viseY', 'viseCentreX', 'viseCentreY', 'jawTop'];

/** What the simulator may know: the machine, the tools and the blank, but nothing about the planned path. */
export function simulatorInput(settled: SettledJob, { stock, bar, placed, post }: Pick<Plan, 'stock' | 'bar' | 'placed' | 'post'>): SimulatorInput {
  const { mill, material, measured: m, guesses } = settled;
  const table = -m.tableOffset;
  return {
    mill,
    tools: settled.tools.map(({ tool, holder, number, measured, cutting, suggested }) => ({
      number,
      diameter: tool.diameter.value,
      flutes: tool.flutes.value,
      round: isRound(tool),
      cuttingLength: tool.cuttingLength.value,
      shankDiameter: tool.shankDiameter.value,
      ...measured,
      holder: { radius: holder.nutRadius.value, length: holder.length.value },
      advised: { depthPerPass: deepestAdvised(material, tool), feed: suggested.cutting.feed, plunge: suggested.cutting.plunge, bite: suggested.cutting.feed / clamp(cutting.spindle, mill.spindle), narrow: material.narrow ? { width: material.narrow.width.value * tool.diameter.value, shallow: shallowFor(material, tool) } : null },
    })),
    table,
    stock,
    bar,
    vise: {
      round: bar,
      box: [m.viseCentreX - m.viseX / 2, m.viseCentreY - m.viseY / 2, table, m.viseCentreX + m.viseX / 2, m.viseCentreY + m.viseY / 2, table + m.jawTop],
      guessed: VISE.some((k) => guesses.includes(k)),
    },
    clamps: settled.clamps.flatMap(({ x, y, top, centreX, centreY }, i) =>
      x === null || y === null || top === null || centreX === null || centreY === null ? [] : [{ name: String(i + 1), box: [centreX - x / 2, centreY - y / 2, table, centreX + x / 2, centreY + y / 2, table + top] }],
    ),
    part: placed,
    post,
    push: { force: pushOf(material, settled.tools), perArea: material.cuttingForce.value, stiffness: material.stiffness.value },
    mostBend,
    checksThin: settled.checksThin,
  };
}
