import { angledLooks, stepFor, type Slanted } from '@metal-made/advice';
import { isRound, mayCut, toolsToPlanWith, type Amount, type Catalog, type Holder, type Material, type Mill, type Tool } from '@metal-made/catalog';
import type { GcodeJob } from '@metal-made/gcode';
import type { SimulatorInput } from '@metal-made/simulator';
import { aboveForUnder, apply, bestPost, boxOf, fromBelow, growsInto, hasMouths, mostBend, move, poseAt, postHeight, postWidth, thinHeight, widestPost, type Plan, type PlanInput, type Side, type Triangles } from '@metal-made/toolpath';
import { clampMeasurements, cuttingValues, finishingValues, measurements, toolMeasurements, type Clamp, type CuttingValue, type Job, type JobTool, type Measurement, type ToolMeasurement } from './job';
import start from './starting-values.json';
import { angledSide, canGoAround, goingAround, canTilt, levelSides, lookOf, turnsBetween } from './turns';

const clamp = (v: number, { min, max }: { min: number; max: number }) => Math.min(max, Math.max(min, v));
const roundTo = (v: number, step: number) => Number(Math.max(step, Math.round(v / step) * step).toFixed(6));
const roundUpTo = (v: number, step: number) => Number((Math.ceil(v / step - 1e-6) * step).toFixed(6));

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
const deepestAdvised = ({ cutting: c }: Material, tool: Tool) => roundTo((c.depthPerPass.value * tool.diameter.value) / c.referenceDiameter.value, start.roundDepthTo);

/** Changed values that ask more of the tool, or leave a rougher part, than what is advised. The advised feed already follows the chosen spindle speed. */
const pastAdvice = (chosen: Record<CuttingValue, number>, advised: Record<CuttingValue, number>, finish: boolean) =>
  cuttingValues.filter((k) => (finish || !finishingValues.includes(k)) && chosen[k] > advised[k]);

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

export interface SettledJob {
  mill: Mill;
  material: Material;
  /** In the order they are used. */
  tools: SettledTool[];
  measured: Record<Measurement, number>;
  /** What the app works with where the person has not said otherwise. */
  suggested: { measured: Record<Measurement, number> };
  /** Measurements that are still the app's guess. */
  guesses: Measurement[];
  /** What else is fixed to the table. The simulator only knows those with every number measured. */
  clamps: Clamp[];
  /** Whether the person looked for anything outside the vise's box, and measured all of it. */
  extrasChecked: boolean;
  /** Every measurement the job asks for, those of the tools and clamps included. */
  asked: { all: number; guessed: number };
  /** The chosen sides, then the small turns between them. */
  sides: Side[];
  finish: boolean;
  /** Size of the part the way it lies. */
  partSize: [number, number, number];
  /** The post under the part, when it is on. */
  post: { width: number; suggested: number; widest: number; height: number; suggestedHeight: number; leastHeight: number; round: boolean; intoPart: number; slanted: boolean } | null;
  /** What a post under this part has to stand, with the suggested cutting values. */
  carry: { height: number; thin: number; force: number; stiffness: number };
  /** The small turns, when they are on and the mill can make them. */
  steps: { angle: number; suggested: number; least: number } | null;
  canStep: boolean;
  /** Cutting the underside first, when it is on, and whether this part has anything there to cut. */
  under: { found: boolean } | null;
  /** How far below the top of the blank the part starts. */
  above: number;
  /** Sides at an angle that this part asks for, when they are on. The mill can't turn to some, and others look down. */
  angled: { sides: { side: Side; for: Slanted[]; on: boolean }[]; unreachable: number } | null;
  canTilt: boolean;
  /** The last pass, with the table turning, when it is on. It needs the small steps, which leave little enough for it. */
  around: NonNullable<PlanInput['around']> | null;
  canTurnAround: boolean;
  /** The tools that may cut this material. */
  suitable: Tool[];
}

const choose = <T extends { id: string }>(list: T[], id: string | null, fallback?: string): T =>
  list.find((e) => e.id === id) ?? list.find((e) => e.id === fallback) ?? list[0]!;
const prefer = <K extends string>(chosen: Record<K, number | null>, suggested: Record<K, number>) =>
  Object.fromEntries(Object.entries(suggested).map(([k, v]) => [k, chosen[k as K] ?? v])) as Record<K, number>;

/** Whether the tool sticks out so far that the collet holds too little of it. */
export const isLooselyHeld = ({ measured, mostStickOut }: SettledTool) => mostStickOut !== null && measured.stickOut > mostStickOut;
/** Whether the tool comes from above on this side. */
export const looksDown = (mill: Mill, side: Pick<Side, 'angles'>) => apply(poseAt(mill, side.angles), 0, 0, 1)[2] === 1;
export const sideFor = (mill: Mill, { id, name, angles }: Mill['sides'][number]): Side => ({ id, name, angles, pose: poseAt(mill, angles) });
/** What the person has to measure on this mill. */
export const measurementsFor = (mill: Mill) => measurements.filter((k) => k !== 'tableOffset' || mill.turning.length > 0);

function settleTools(job: Job, material: Material, mill: Mill, catalog: Catalog, preferred?: string): SettledTool[] {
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

const known = new WeakMap<Triangles, Map<string, unknown>>();
/** Works something out about a part once, because a job is settled again at every key the person presses. */
function remembered<T>(triangles: Triangles, key: string, work: () => T): T {
  const own = known.get(triangles) ?? new Map<string, unknown>();
  known.set(triangles, own);
  if (!own.has(key)) own.set(key, work());
  return own.get(key) as T;
}

/** The most any of the tools pushes on the part, in newton. A rough estimate for one tooth at full depth. */
const pushOf = ({ cuttingForce }: Material, tools: SettledTool[]) =>
  Math.max(...tools.map(({ tool, cutting }) => (cuttingForce.value * cutting.depthPerPass * cutting.feed) / (cutting.spindle * tool.flutes.value)));

const openIn = (clamp: Clamp) => clampMeasurements.filter((k) => clamp[k] === null).length;
export const extrasChecked = ({ done, clamps }: Pick<Job, 'done' | 'clamps'>): boolean => done.extras && clamps.every((c) => !openIn(c));

/** Fills in everything the person left open. */
export function settle(job: Job, triangles: Triangles, mill: Mill, catalog: Catalog, preferred: { material?: string; tool?: string } = {}): SettledJob {
  const material = choose(catalog.materials, job.materialId, preferred.material);
  const m = job.measured;

  const tools = settleTools(job, material, mill, catalog, preferred.tool);
  const lying = move(triangles, job.turned);
  const b = boxOf(lying);
  const suggestedHeight = roundUpTo(Math.max(start.leastPostHeight, ...tools.map(({ tool, holder }) => postHeight({ diameter: tool.diameter.value, holderRadius: holder.nutRadius.value }))), start.roundStockTo);
  const height = Math.max(start.leastPostHeight, job.improve.postHeight ?? suggestedHeight);
  // a round end has to go that much below the part to cut its walls to size
  const clear = job.improve.post ? height : start.belowPart + Math.max(0, ...tools.map(({ tool }) => (isRound(tool) ? tool.diameter.value / 2 : 0)));
  const stock = (size: number) => roundUpTo(size + 2 * start.besidePart, start.roundStockTo);
  // looked at only when it is asked for, because it takes a moment
  const under = job.improve.under && !material.notReady ? { found: remembered(triangles, `under ${job.turned}`, () => hasMouths(lying)) } : null;
  const above = under?.found ? Math.max(start.abovePart, aboveForUnder(b[5] - b[2], start.held)) : start.abovePart;
  const stockZ = roundUpTo(b[5] - b[2] + above + clear + start.held, start.roundStockTo);
  const stockTop = start.underside + (m.stockZ ?? stockZ);
  const underside = (m.stockTop ?? stockTop) - (m.stockZ ?? stockZ);
  const suggested = {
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
    },
  };
  const asks = measurementsFor(mill);
  const all = mill.sides.map((s) => sideFor(mill, s));
  let sides = all.filter((s) => looksDown(mill, s) || job.sideIds.includes(s.id));
  let steps: SettledJob['steps'] = null;
  if (job.improve.steps && canGoAround(mill, all)) {
    const looks = levelSides(all).map((s) => lookOf(s.pose));
    const suggestedAngle = remembered(triangles, `steps ${job.turned} ${looks}`, () => stepFor(lying, looks) ?? start.steps);
    const angle = Math.max(start.leastStep, job.improve.stepAngle ?? suggestedAngle);
    steps = { angle, suggested: suggestedAngle, least: start.leastStep };
    sides = [...sides, ...turnsBetween(mill, all, sides, angle)];
  }
  let angled: SettledJob['angled'] = null;
  // narrow cuts and round ends are only planned square to the table so far
  const mayTilt = canTilt(mill) && !material.narrow && tools.some(({ tool }) => !isRound(tool));
  if (job.improve.angled && mayTilt) {
    const own = all.map((s) => lookOf(s.pose));
    const { looks, down } = remembered(triangles, `angled ${job.turned} ${own}`, () => angledLooks(lying, own));
    const found = looks.map((l) => ({ side: angledSide(mill, l.look), for: l.for }));
    const able = found.flatMap(({ side, for: why }) => (side ? [{ side, for: why, on: !job.improve.skipAngles.includes(side.id) }] : []));
    angled = { sides: able, unreachable: down + found.length - able.length };
    // last, when the square sides have taken most away
    sides = [...sides, ...able.filter((s) => s.on).map((s) => s.side)];
  }
  let post: SettledJob['post'] = null;
  if (job.improve.post) {
    const stiff = roundUpTo(postWidth(clear, b[5] - b[2], { force: pushOf(material, tools), stiffness: material.stiffness.value }), start.roundStockTo);
    const roomFor = (needed: number) => remembered(triangles, `post ${job.turned} ${needed}`, () => widestPost(lying, needed));
    const { width: widest, round } = roomFor(Infinity);
    const suggestedWidth = round ? widest : Math.min(stiff, Math.floor(Math.min(widest, remembered(triangles, `best ${job.turned} ${stiff}`, () => bestPost(lying, stiff)).width) * 10) / 10);
    const width = round ? widest : Math.min(job.improve.postWidth ?? suggestedWidth, widest);
    // no further into the part than this width asks for
    const room = roomFor(width);
    post = { width, suggested: suggestedWidth, widest, height, suggestedHeight, leastHeight: start.leastPostHeight, round, intoPart: growsInto(room) ? room.rise : 0, slanted: room.slanted === true };
  }
  const round = goingAround(mill, all);
  // the tool that is still in the spindle does that pass
  const mayTurn = !material.narrow && !isRound(tools.at(-1)!.tool);
  const standing = job.improve.post ? height : suggestedHeight;
  const guesses = asks.filter((k) => m[k] === null);
  return {
    mill,
    material,
    tools,
    measured: prefer(m, suggested.measured),
    suggested,
    guesses,
    clamps: job.clamps,
    extrasChecked: extrasChecked(job),
    asked: {
      all: asks.length + job.tools.length * toolMeasurements.length + job.clamps.length * clampMeasurements.length,
      guessed: guesses.length + job.tools.reduce((n, t) => n + toolMeasurements.filter((k) => t.measured[k] === null).length, 0) + job.clamps.reduce((n, c) => n + openIn(c), 0),
    },
    sides,
    finish: job.finish,
    partSize: [b[3] - b[0], b[4] - b[1], b[5] - b[2]],
    post,
    carry: { height: standing, thin: Math.max(...tools.map(({ tool, holder }) => thinHeight(standing, { diameter: tool.diameter.value, holderRadius: holder.nutRadius.value }))), force: pushOf(material, tools.map((t) => ({ ...t, cutting: { ...t.cutting, ...t.suggested.cutting } }))), stiffness: material.stiffness.value },
    steps,
    canStep: canGoAround(mill, all),
    under,
    above,
    angled,
    canTilt: mayTilt,
    around: job.improve.around && steps && mayTurn ? round : null,
    canTurnAround: round !== null && mayTurn,
    suitable: toolsToPlanWith(catalog, mill).filter((o) => mayCut(o, material)),
  };
}

/** The deepest cut that may be wider than the material allows. */
const shallowFor = ({ narrow, cutting: c }: Material, tool: Tool) => (narrow!.shallow.value * tool.diameter.value) / c.referenceDiameter.value;
/** How fast a tool goes back over ground that is already cleared. */
const linkFeed = ({ mill }: SettledJob, feed: number) => Math.min(mill.maxFeed.value, roundTo(feed * start.linkShare, start.roundFeedTo));

export function planInput(job: Job, settled: SettledJob, triangles: Triangles): PlanInput {
  const { mill, measured: m } = settled;
  const from = ({ min, max }: { min: number; max: number }, centre: number) => ({ min: min - centre, max: max - centre });
  return {
    triangles: move(triangles, job.turned),
    stock: { size: [m.stockX, m.stockY, m.stockZ], centre: [m.centreX, m.centreY], top: m.stockTop, jawTop: m.jawTop },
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
export function simulatorInput(settled: SettledJob, { stock, placed, post }: Pick<Plan, 'stock' | 'placed' | 'post'>): SimulatorInput {
  const { mill, material, measured: m, guesses } = settled;
  const table = -m.tableOffset;
  return {
    mill,
    tools: settled.tools.map(({ tool, holder, number, measured, cutting, suggested }) => ({
      number,
      diameter: tool.diameter.value,
      round: isRound(tool),
      cuttingLength: tool.cuttingLength.value,
      shankDiameter: tool.shankDiameter.value,
      ...measured,
      holder: { radius: holder.nutRadius.value, length: holder.length.value },
      advised: { depthPerPass: deepestAdvised(material, tool), feed: suggested.cutting.feed, plunge: suggested.cutting.plunge, bite: suggested.cutting.feed / clamp(cutting.spindle, mill.spindle), narrow: material.narrow ? { width: material.narrow.width.value * tool.diameter.value, shallow: shallowFor(material, tool) } : null },
    })),
    table,
    stock,
    vise: {
      box: [m.viseCentreX - m.viseX / 2, m.viseCentreY - m.viseY / 2, table, m.viseCentreX + m.viseX / 2, m.viseCentreY + m.viseY / 2, table + m.jawTop],
      guessed: VISE.some((k) => guesses.includes(k)),
    },
    clamps: settled.clamps.flatMap(({ x, y, top, centreX, centreY }, i) =>
      x === null || y === null || top === null || centreX === null || centreY === null ? [] : [{ name: String(i + 1), box: [centreX - x / 2, centreY - y / 2, table, centreX + x / 2, centreY + y / 2, table + top] }],
    ),
    part: placed,
    post,
    push: { force: pushOf(material, settled.tools), stiffness: material.stiffness.value },
    mostBend,
  };
}
