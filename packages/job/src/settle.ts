import type { Catalog, Holder, Material, Mill, Tool } from '@metal-made/catalog';
import type { GcodeJob } from '@metal-made/gcode';
import type { SimulatorInput } from '@metal-made/simulator';
import { apply, boxOf, move, poseAt, type Plan, type PlanInput, type Triangles } from '@metal-made/toolpath';
import { measurements, type CuttingValue, type Job, type Measurement } from './job';
import start from './starting-values.json';

const clamp = (v: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, v));
const roundTo = (v: number, step: number) => Number(Math.max(step, Math.round(v / step) * step).toFixed(6));
const roundUpTo = (v: number, step: number) => Number((Math.ceil(v / step - 1e-6) * step).toFixed(6));

/** Starting values for a material and tool, within what the mill can do. */
export function suggestCutting({ cutting: c }: Material, tool: Tool, mill: Mill): Record<CuttingValue, number> {
  const scale = tool.diameter.value / c.referenceDiameter.value;
  const spindle = clamp(c.spindle.value, mill.spindle);
  const feed = Math.min(mill.maxFeed.value, roundTo(spindle * tool.flutes.value * c.chipPerTooth.value * scale, start.roundFeedTo));
  return {
    spindle,
    feed,
    plunge: roundTo(feed * start.plungeShare, start.roundFeedTo),
    depthPerPass: roundTo(c.depthPerPass.value * scale, start.roundDepthTo),
    sidewaysStep: c.sidewaysStep.value,
    rampAngle: c.rampAngle.value,
  };
}

export interface SettledJob {
  mill: Mill;
  holder: Holder;
  tool: Tool;
  material: Material;
  toolNumber: number;
  measured: Record<Measurement, number>;
  cutting: Record<CuttingValue, number>;
  /** What the app works with where the person has not said otherwise. */
  suggested: { measured: Record<Measurement, number>; cutting: Record<CuttingValue, number> };
  /** Measurements that are still the app's guess. */
  guesses: Measurement[];
  sides: Mill['sides'];
  finish: boolean;
}

const choose = <T extends { id: string }>(list: T[], id: string | null, fallback?: string): T =>
  list.find((e) => e.id === id) ?? list.find((e) => e.id === fallback) ?? list[0]!;
const prefer = <K extends string>(chosen: Record<K, number | null>, suggested: Record<K, number>) =>
  Object.fromEntries(Object.entries(suggested).map(([k, v]) => [k, chosen[k as K] ?? v])) as Record<K, number>;

export const looksDown = ({ tilt, turn }: Mill['sides'][number]) => apply(poseAt(tilt, turn), 0, 0, 1)[2] === 1;

/** Fills in everything the person left open. */
export function settle(job: Job, triangles: Triangles, mill: Mill, catalog: Catalog, preferred: { material?: string; tool?: string } = {}): SettledJob {
  const material = choose(catalog.materials, job.materialId, preferred.material);
  const tool = choose(catalog.tools, job.toolId, preferred.tool);
  const holder = choose(mill.holders.map((id) => catalog.holders.find((h) => h.id === id)!), job.holderId);
  const m = job.measured;

  const b = boxOf(move(triangles, job.turned));
  const stock = (size: number) => roundUpTo(size + 2 * start.besidePart, start.roundStockTo);
  const stockZ = roundUpTo(b[5] - b[2] + start.abovePart + start.belowPart + start.held, start.roundStockTo);
  const stockTop = start.underside + (m.stockZ ?? stockZ);
  const underside = (m.stockTop ?? stockTop) - (m.stockZ ?? stockZ);
  const stickOut = m.stickOut ?? start.stickOut;
  const suggested = {
    cutting: suggestCutting(material, tool, mill),
    measured: {
      tableOffset: mill.tableOffset.value,
      stockX: stock(b[3] - b[0]),
      stockY: stock(b[4] - b[1]),
      stockZ,
      stockTop,
      jawTop: underside + start.held,
      centreX: 0,
      centreY: 0,
      viseX: start.vise[0]!,
      viseY: start.vise[1]!,
      viseCentreX: 0,
      viseCentreY: 0,
      stickOut: start.stickOut,
      toolOffset: Number((holder.length.value + stickOut - mill.spindleFace.value).toFixed(3)),
    },
  };
  return {
    mill,
    holder,
    tool,
    material,
    toolNumber: job.toolNumber ?? start.toolNumber,
    measured: prefer(m, suggested.measured),
    cutting: prefer(job.cutting, suggested.cutting),
    suggested,
    guesses: measurements.filter((k) => m[k] === null),
    sides: mill.sides.filter((s) => looksDown(s) || job.sideIds.includes(s.id)),
    finish: job.finish,
  };
}

export function planInput(job: Job, settled: SettledJob, triangles: Triangles): PlanInput {
  const { mill, tool, holder, measured: m, cutting } = settled;
  const small = tool.diameter.value / settled.material.cutting.referenceDiameter.value < start.finish.smallToolShare;
  return {
    triangles: move(triangles, job.turned),
    stock: { size: [m.stockX, m.stockY, m.stockZ], centre: [m.centreX, m.centreY], top: m.stockTop, jawTop: m.jawTop },
    part: { shift: [0, 0], below: start.abovePart },
    mill: { travel: mill.travel, tableOffset: m.tableOffset, maxFeed: mill.maxFeed.value, spindle: mill.spindle },
    tool: { diameter: tool.diameter.value, cuttingLength: tool.cuttingLength.value, stickOut: m.stickOut, offset: m.toolOffset, holderRadius: holder.nutRadius.value },
    cutting: {
      ...cutting,
      finish: settled.finish
        ? { leave: small ? start.finish.leaveSmallTool : start.finish.leave, depth: Math.min(start.finish.depth, cutting.depthPerPass) }
        : null,
    },
    sides: settled.sides.map(({ id, tilt, turn }) => ({ id, tilt, turn })),
  };
}

export function gcodeJob(settled: SettledJob, partName: string): GcodeJob {
  const { mill, material, tool, toolNumber, measured: m, cutting } = settled;
  return {
    part: partName,
    mill,
    materialName: material.name,
    tool: { number: toolNumber, name: tool.name, stickOut: m.stickOut },
    cutting,
    stock: { size: [m.stockX, m.stockY, m.stockZ], centre: [m.centreX, m.centreY], top: m.stockTop },
    tableOffset: m.tableOffset,
    guesses: settled.guesses.length,
  };
}

const VISE: Measurement[] = ['viseX', 'viseY', 'viseCentreX', 'viseCentreY', 'jawTop'];

/** What the simulator may know: the machine, the tool and the blank, but nothing about the planned path. */
export function simulatorInput(settled: SettledJob, { stock, placed }: Pick<Plan, 'stock' | 'placed'>): SimulatorInput {
  const { mill, tool, holder, toolNumber, measured: m, guesses } = settled;
  const table = -m.tableOffset;
  return {
    mill,
    tool: {
      number: toolNumber,
      diameter: tool.diameter.value,
      stickOut: m.stickOut,
      offset: m.toolOffset,
      holder: { radius: holder.nutRadius.value, length: holder.length.value },
    },
    table,
    stock,
    vise: {
      box: [m.viseCentreX - m.viseX / 2, m.viseCentreY - m.viseY / 2, table, m.viseCentreX + m.viseX / 2, m.viseCentreY + m.viseY / 2, table + m.jawTop],
      guessed: VISE.some((k) => guesses.includes(k)),
    },
    part: placed,
  };
}
