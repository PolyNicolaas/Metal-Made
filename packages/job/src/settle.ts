import type { Slanted } from '@metal-made/advice';
import { colletForBar, isRound, mayCut, toolsToPlanWith, type Catalog, type Fixture, type Material, type Mill, type Tool } from '@metal-made/catalog';
import { aboveForUnder, bestPost, boxOf, cutThin, growsInto, hasMouths, move, postHeight, postWidth, roundWidth, thinHeight, widestPost, type Box, type PlanInput, type Side, type Triangles } from '@metal-made/toolpath';
import { choose, prefer } from './choose';
import { clampMeasurements, measurements, toolMeasurements, type Clamp, type Job, type Measurement, type Touches } from './job';
import { leastPostWidth, type Limit } from './limits';
import { roundUpTo } from './numbers';
import { remembered } from './remember';
import { settleSides, sideFor } from './settle-sides';
import { pushOf, settleTools, type SettledTool } from './settle-tools';
import start from './starting-values.json';
import { canGoAround, canTilt, goingAround } from './turns';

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
  /** The fixture that holds a round bar. Null for a block in the vise. */
  bar: {
    fixture: Fixture;
    /** The smallest collet sold for it that takes this bar. */
    collet: number | null;
    /** The thinnest bar that the part fits in. */
    least: number;
  } | null;
  /** What else is fixed to the table. The simulator only knows those with every number measured. */
  clamps: Clamp[];
  /** What the person read off the mill when the tool touched the blank. */
  touch: Touches;
  /** For each tool, whether its length is still a guess. */
  offsetGuessed: boolean[];
  /** Whether the person looked for anything outside the vise's box, and measured all of it. */
  extrasChecked: boolean;
  /** Whether the person said that the opened part is their design, at the right size. */
  confirmed: boolean;
  /** Whether thin places in the part itself are checked. */
  checksThin: boolean;
  /** Every measurement the job asks for, those of the tools and clamps included. */
  asked: { all: number; guessed: number };
  /** The chosen sides, then the small turns between them. */
  sides: Side[];
  finish: boolean;
  /** Size of the part the way it lies. */
  partSize: [number, number, number];
  /** The post under the part, when it is on. `thin` is how much of its height is cut to its width. */
  post: { width: number; suggested: number; widest: number; height: number; suggestedHeight: number; leastHeight: number; round: boolean; intoPart: number; slanted: boolean; thin: number; limits: Record<'width' | 'height', Limit> } | null;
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

/** The part the way the person laid it. What takes a moment to work out is kept with the triangles it came in. */
export interface LyingPart {
  triangles: Triangles;
  lying: Triangles;
  box: Box;
}

/** What a collet gives by itself: a bar is as deep as it is wide, and stands in the middle. */
const BY_COLLET: Measurement[] = ['stockY', 'centreX', 'centreY', 'viseX', 'viseY', 'viseCentreX', 'viseCentreY'];
/** What the person has to measure on this mill, for a block in the vise or a bar in a collet. */
export const measurementsFor = (mill: Mill, { fixtureId }: Pick<Job, 'fixtureId'>) =>
  measurements.filter((k) => (k !== 'tableOffset' || mill.turning.length > 0) && !(holdsBar(mill, fixtureId) && BY_COLLET.includes(k)));
/** Whether this mill can take the chosen fixture. A kept job can name one that is gone. */
const holdsBar = (mill: Mill, fixtureId: string | null) => fixtureId !== null && mill.fixtures.includes(fixtureId);

const openIn = (clamp: Clamp) => (['x', 'y', 'top', 'centreX', 'centreY'] as const).filter((k) => clamp[k] === null).length;
export const extrasChecked = ({ done, clamps }: Pick<Job, 'done' | 'clamps'>): boolean => done.extras && clamps.every((c) => !openIn(c));


/** The measurements the app expects, for a blank with this much room above and below the part. */
function suggestMeasured({ stockZ: ownZ, stockTop: ownTop }: Job['measured'], [x0, y0, z0, x1, y1, z1]: Box, mill: Mill, above: number, clear: number): Record<Measurement, number> {
  const sideways = (size: number) => roundUpTo(size + 2 * start.besidePart, start.roundStockTo);
  const stockZ = roundUpTo(z1 - z0 + above + clear + start.held, start.roundStockTo);
  const stockTop = start.underside + (ownZ ?? stockZ);
  const underside = (ownTop ?? stockTop) - (ownZ ?? stockZ);
  return {
    tableOffset: mill.tableOffset.value,
    stockX: sideways(x1 - x0),
    stockY: sideways(y1 - y0),
    stockZ,
    stockTop,
    jawTop: underside + start.held,
    centreX: 0,
    centreY: 0,
    viseX: start.vise[0]!,
    viseY: start.vise[1]!,
    viseCentreX: 0,
    viseCentreY: 0,
  };
}

/** The same for a bar in a collet. It sticks out as far as the part asks for, and the rest goes down into the collet. */
function suggestBar({ stockX: ownX, stockTop: ownTop, jawTop: ownJaws }: Job['measured'], lying: Triangles, box: Box, { nut, collets, bar, grip }: Fixture, mill: Mill, above: number, clear: number): Record<Measurement, number> {
  const needed = roundWidth(lying, box) + 2 * start.besideInBar;
  const sold = [...collets.sizes].sort((a, b) => a - b).find((s) => s >= needed && s <= bar.max);
  const jawTop = ownJaws ?? nut.top.value;
  const stockTop = roundUpTo(jawTop + clear + box[5] - box[2] + above, start.roundStockTo);
  const across = 2 * nut.radius.value;
  const stockX = sold ?? roundUpTo(needed, start.roundStockTo);
  return {
    tableOffset: mill.tableOffset.value,
    stockX,
    stockY: ownX ?? stockX,
    stockZ: roundUpTo((ownTop ?? stockTop) - jawTop + grip.value, start.roundStockTo),
    stockTop,
    jawTop: nut.top.value,
    centreX: 0,
    centreY: 0,
    viseX: across,
    viseY: across,
    viseCentreX: 0,
    viseCentreY: 0,
  };
}

/** The post under the part: as wide as it has to be to stay stiff, as far as there is room for it. */
function settlePost({ improve, turned }: Job, { triangles, lying, box }: LyingPart, material: Material, tools: SettledTool[], height: number, suggestedHeight: number): NonNullable<SettledJob['post']> {
  const stiff = roundUpTo(postWidth(height, box[5] - box[2], { force: pushOf(material, tools), stiffness: material.stiffness.value }), start.roundStockTo);
  const roomFor = (needed: number) => remembered(triangles, `post ${turned} ${needed}`, () => widestPost(lying, needed));
  const { width: widest, round } = roomFor(Infinity);
  const best = () => remembered(triangles, `best ${turned} ${stiff}`, () => bestPost(lying, stiff)).width;
  const suggested = round ? widest : Math.min(stiff, Math.floor(Math.min(widest, best()) * 10) / 10);
  const width = round ? widest : Math.min(improve.postWidth ?? suggested, widest);
  // no further into the part than this width asks for
  const room = roomFor(width);
  const sizes = tools.map(({ tool, holder }) => ({ diameter: tool.diameter.value, holderRadius: holder.nutRadius.value }));
  const push = { force: pushOf(material, tools), stiffness: material.stiffness.value };
  const limits: NonNullable<SettledJob['post']>['limits'] = {
    width: { warns: suggested, stops: leastPostWidth(Math.max(...sizes.map((s) => thinHeight(height, s))), box[5] - box[2], push), bad: 'below' },
    height: { warns: suggestedHeight, stops: null, bad: 'below' },
  };
  return { limits, thin: Math.min(...sizes.map((s) => cutThin(height, s))), width, suggested, widest, height, suggestedHeight, leastHeight: start.leastPostHeight, round, intoPart: growsInto(room) ? room.rise : 0, slanted: room.slanted === true };
}

/** What a post of this height has to stand, with the suggested cutting values. */
function carryOf(material: Material, tools: SettledTool[], height: number): SettledJob['carry'] {
  const advised = tools.map((t) => ({ ...t, cutting: { ...t.cutting, ...t.suggested.cutting } }));
  const thin = tools.map(({ tool, holder }) => thinHeight(height, { diameter: tool.diameter.value, holderRadius: holder.nutRadius.value }));
  return { height, thin: Math.max(...thin), force: pushOf(material, advised), stiffness: material.stiffness.value };
}

/** Fills in everything the person left open. */
export function settle(job: Job, triangles: Triangles, mill: Mill, catalog: Catalog, preferred: { material?: string; tool?: string } = {}): SettledJob {
  const { improve, measured, clamps } = job;
  const material = choose(catalog.materials, job.materialId, preferred.material);
  const tools = settleTools(job, material, mill, catalog, preferred.tool);
  const lying = move(triangles, job.turned);
  const box = boxOf(lying);
  const part: LyingPart = { triangles, lying, box };
  const partSize: SettledJob['partSize'] = [box[3] - box[0], box[4] - box[1], box[5] - box[2]];

  const suggestedHeight = roundUpTo(Math.max(start.leastPostHeight, ...tools.map(({ tool, holder }) => postHeight({ diameter: tool.diameter.value, holderRadius: holder.nutRadius.value }))), start.roundStockTo);
  const height = Math.max(start.leastPostHeight, improve.postHeight ?? suggestedHeight);
  // a round end has to go that much below the part to cut its walls to size
  const clear = improve.post ? height : start.belowPart + Math.max(0, ...tools.map(({ tool }) => (isRound(tool) ? tool.diameter.value / 2 : 0)));
  // looked at only when it is asked for, because it takes a moment
  const fixture = holdsBar(mill, job.fixtureId) ? catalog.fixtures.find((f) => f.id === job.fixtureId)! : null;
  // a bar can't go back into its collet upside down, at the same height
  const under = improve.under && !fixture && !material.notReady ? { found: remembered(triangles, `under ${job.turned}`, () => hasMouths(lying)) } : null;
  const above = under?.found ? Math.max(start.abovePart, aboveForUnder(partSize[2], start.held)) : start.abovePart;
  const suggested = fixture ? suggestBar(measured, lying, box, fixture, mill, above, clear) : suggestMeasured(measured, box, mill, above, clear);
  const asks = measurementsFor(mill, job);
  const now = prefer(measured, suggested);
  // what the collet gives is never the person's own number
  if (fixture) for (const k of BY_COLLET) now[k] = suggested[k];

  // narrow cuts and round ends are only planned square to the table so far
  const mayTilt = canTilt(mill) && !material.narrow && tools.some(({ tool }) => !isRound(tool));
  const { sides, steps, angled } = settleSides(job, part, mill, mayTilt);
  const all = mill.sides.map((s) => sideFor(mill, s));
  const around = goingAround(mill, all);
  // the tool that is still in the spindle does that pass
  const mayTurn = !material.narrow && !isRound(tools.at(-1)!.tool);

  const guesses = asks.filter((k) => measured[k] === null);
  const guessedOfTools = job.tools.reduce((n, t) => n + toolMeasurements.filter((k) => t.measured[k] === null).length, 0);
  return {
    mill,
    material,
    tools,
    measured: now,
    suggested: { measured: suggested },
    guesses,
    bar: fixture && { fixture, collet: colletForBar(now.stockX, fixture), least: roundWidth(lying, box) },
    clamps,
    touch: job.touch,
    offsetGuessed: job.tools.map((t) => t.measured.offset === null),
    extrasChecked: extrasChecked(job),
    confirmed: job.confirmed,
    checksThin: improve.thin,
    asked: {
      all: asks.length + job.tools.length * toolMeasurements.length + clamps.length * clampMeasurements.length,
      guessed: guesses.length + guessedOfTools + clamps.reduce((n, c) => n + openIn(c), 0),
    },
    sides,
    finish: job.finish,
    partSize,
    post: improve.post ? settlePost(job, part, material, tools, height, suggestedHeight) : null,
    carry: carryOf(material, tools, improve.post ? height : suggestedHeight),
    steps,
    canStep: canGoAround(mill, all),
    under,
    above,
    angled,
    canTilt: mayTilt,
    around: improve.around && steps && mayTurn ? around : null,
    canTurnAround: around !== null && mayTurn,
    suitable: toolsToPlanWith(catalog, mill).filter((o) => mayCut(o, material)),
  };
}
