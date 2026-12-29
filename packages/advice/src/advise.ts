import { apply, boxOf, canCarry, inverse, move, needsPost, widestPost, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import { facings, holdOf, steppedShare, waysToLie, type Carry } from './lies';
import rules from './rules.json';
import { stepFor } from './steps';
import { Survey, type Spots } from './survey';

const ABOVE: Point = [0, 0, 1];
export interface AdviceTool {
  id: string;
  diameter: number;
  cuttingLength: number;
}
export interface AdviceInput {
  /** Turns the part from how it lies now back to how it was drawn. */
  drawn: Matrix;
  /** The part, the way it lies now. */
  triangles: Triangles;
  /** The level sides this mill can cut from, with the direction from the part to the tool. */
  sides: { id: string; look: Point }[];
  /** How deep the tools can go, in mm. */
  reach: {
    /** From above, below the top of the part. */
    belowTop: number;
    /** From above, how far it stays off the bottom of the part. */
    aboveBottom: number;
    /** From a side, below the face of the part on that side. */
    belowFace: number;
    /** From a side, past the middle of the part. */
    pastMiddle: number;
  };
  chosen: string[];
  /** The small turns between them, if any. */
  between: Point[];
  /** Whether the mill can make those turns. */
  canTurn: boolean;
  /** What the job cuts with, in order. */
  tools: AdviceTool[];
  /** Every tool there is. */
  allTools: AdviceTool[];
  holderRadius: number;
  carry: Carry;
  /** Whether a post holds the part up. */
  post: boolean;
  /** The largest part that has room on this mill with this tool, in the way it lies. */
  room: Point;
}

/** A way to lay the part. */
export interface Lie {
  /** From how it lies now. */
  turn: Matrix;
  sides: string[];
  /** What the tool can't get to, in mm³. */
  left: number;
  /** Share of the surface that is cut in small steps. */
  stepped: number;
  /** How far the top of the part moves on a post, as a share of the most it may move. No post fits when this is Infinity. */
  bend: number;
  /** How far the post has to grow into the part. */
  intoPart: number;
}

/** What would make for a better cut. The app that shows it chooses the words. */
export interface Advice {
  /** Another way to lay the part, as a turn from how it lies now. Volumes are what the tool can't get to. */
  lie: (Lie & { leftNow: number; steppedNow: number; bendNow: number; intoPartNow: number; fitsNow: boolean }) | null;
  /** Sides that reach what the chosen ones don't. */
  addSides: string[];
  /** A better first tool. */
  tool: { id: string; left: number; leftNow: number } | null;
  /** Something low on the part is cut from a side, where the holder would be close to the vise, or the part has no foot to stand on. */
  post: boolean;
  /** The same, but there is no room for a post under the way the part lies. */
  postMissing: boolean;
  /** Degrees between turns, for round shapes that are hidden from above. */
  step: number | null;
  /** Lowest corner of the part as it was looked at, to find the details with. */
  corner: Point;
  details: {
    /** Corners and gaps that are too narrow for the tools. */
    tight: Spots;
    /** The thickest tool that clears nearly all of them. */
    tightTool: string | null;
    /** What no chosen side can see. */
    hidden: Spots;
  };
}

interface Looked {
  sides: string[];
  left: number;
}
const within = (cells: number[], keep: (i: number) => boolean) => cells.filter((_, i) => keep(i));

/** How far below the top of the part the tools come from above. */
const deepestFromAbove = ({ reach }: Pick<AdviceInput, 'reach'>, box: readonly number[]) => Math.min(reach.belowTop, box[5]! - box[2]! - reach.aboveBottom);

/** Picks the sides that a part needs in the way it lies, the most useful first. */
function sidesFor(survey: Survey, { sides, post, reach }: AdviceInput, tool: AdviceTool, chosen: string[] = []): Looked {
  let rest = survey.empty();
  const least = Math.max(rules.side.least, rules.side.leastShare * survey.volumeOf(rest.length)) / survey.cell ** 3;
  const b = survey.box;
  const deepest = ([x, y, z]: Point) => (z ? deepestFromAbove({ reach }, b) : Math.min(reach.belowFace, reach.pastMiddle + (Math.abs(x) * (b[3] - b[0]) + Math.abs(y) * (b[4] - b[1])) / 2));
  const clear = (look: Point, wanted = Infinity) => {
    const most = Math.min(wanted, deepest(look));
    const depth = survey.depths(rest, look, tool.diameter / 2, post);
    return { left: within(rest, (i) => !(depth[i]! <= most)), gain: depth.reduce((n, d) => n + (d <= most ? 1 : 0), 0) };
  };
  rest = clear(ABOVE).left;
  for (const { id, look } of sides) if (chosen.includes(id)) rest = clear(look).left;
  const picked: string[] = [];
  // first what each side reaches without the shank going in, then what is deeper
  for (const depth of [tool.cuttingLength, Infinity])
    for (;;) {
      const open = sides.filter((s) => !picked.includes(s.id) && !chosen.includes(s.id)).map((s) => ({ id: s.id, ...clear(s.look, depth) }));
      const best = open.reduce<(typeof open)[number] | null>((a, b) => (b.gain > (a?.gain ?? 0) ? b : a), null);
      if (!best || best.gain < least) break;
      picked.push(best.id);
      rest = best.left;
    }
  return { sides: picked, left: survey.spots(rest, true).volume };
}

type Shape = Pick<Lie, 'turn' | 'sides' | 'left' | 'stepped'> & { fits: boolean; cost: number };
/** A way to lay the part, with what it is worth when it would stand firm. How firm it stands takes longest to work out, so that comes last. */
interface Way extends Shape {
  held: () => Lie & Shape;
}

/** Every way to lay the part that is worth a look, how it lies now first. */
export function waysFor(input: AdviceInput): Way[] {
  const [tool] = input.tools as [AdviceTool, ...AdviceTool[]];
  const { lie: r } = rules;
  const b = boxOf(input.triangles);
  const own = (b[3] - b[0]) * (b[4] - b[1]) * (b[5] - b[2]);
  const all = facings(input.triangles);
  return waysToLie(input.triangles, all, input.drawn).map((turn, i) => {
    const triangles = i ? move(input.triangles, turn) : input.triangles;
    const survey = new Survey(triangles, rules.survey.coarseCells, rules.survey.beside);
    const [x0, y0, z0, x1, y1, z1] = survey.box;
    const size: Point = [x1 - x0, y1 - y0, z1 - z0];
    // with a post, a level tool can dip under the part
    const { sides, left } = sidesFor(survey, { ...input, post: true }, tool);
    const level = input.sides.filter((s) => sides.includes(s.id)).map((s) => s.look);
    const back = inverse(turn);
    const stepped = steppedShare(all, [ABOVE, ...level].map((l) => apply(back, ...l)));
    const over = size.filter((v, k) => v > input.room[k]!).length;
    const cost = (r.left * left) / own + r.stepped * stepped + r.side * sides.length + (r.tall * size[2]) / Math.max(...size) + r.unfit * over;
    const shape = { turn, sides, left, stepped, fits: !over, cost };
    const held = () => {
      const hold = holdOf(triangles, input.carry);
      // cut from above alone, a part stays on the whole width of the blank
      const bend = sides.length || hold.needed ? hold.bend(level) : 0;
      return { ...shape, bend, intoPart: hold.intoPart, cost: cost + (hold.intoPart ? r.byHand : 0) + r.loose * Math.min(1, Math.max(0, bend - 1)) };
    };
    return { ...shape, held };
  });
}

function lieFor(input: AdviceInput): Advice['lie'] {
  const [first, ...others] = waysFor(input) as [Way, ...Way[]];
  const now = first.held();
  let best = now;
  // safe comes first: only what fits, stands firm and leaves no more on the part is worth a look
  for (const way of others.filter((t) => t.fits && t.left <= now.left + rules.survey.leastSpot).sort((a, b) => a.cost - b.cost)) {
    if (way.cost >= Math.min(best.cost, now.cost - rules.lie.better)) break;
    const lie = way.held();
    if ((lie.bend <= 1 || lie.bend < now.bend) && lie.cost < best.cost) best = lie;
  }
  if (now.cost - best.cost <= rules.lie.better) return null;
  const { cost: _, fits: __, ...lie } = best;
  return { ...lie, leftNow: now.left, steppedNow: now.stepped, bendNow: now.bend, intoPartNow: now.intoPart, fitsNow: now.fits };
}

/** Looks at a part before anything is cut. Everything follows from its shape, on a grid, so small amounts are rough. */
export function advise(input: AdviceInput): Advice {
  const { triangles, sides, tools, allTools, between, post, chosen } = input;
  const [first] = tools as [AdviceTool, ...AdviceTool[]];
  const survey = new Survey(triangles);
  const box = boxOf(triangles);
  const cells = survey.empty();
  const looks = [ABOVE, ...sides.filter((s) => chosen.includes(s.id)).map((s) => s.look), ...between];
  const leftBy = (from: number[], radius: number, directions = looks) =>
    directions.reduce((rest, look) => {
      const depth = survey.depths(rest, look, radius, post);
      return within(rest, (i) => depth[i] === Infinity);
    }, from);

  // what even the thinnest tool can't see from here, and what only a thinner one can get to
  const unseen = new Set(leftBy(cells, 0));
  const tightOf = (radius: number, from = cells) => leftBy(from, radius).filter((k) => !unseen.has(k));
  const tightNow = tools.reduce((rest, tool) => tightOf(tool.diameter / 2, rest), cells);
  const tight = survey.spots(tightNow);
  const byTool = allTools.map((tool) => ({ tool, left: survey.spots(tightOf(tool.diameter / 2)).volume })).sort((a, b) => b.tool.diameter - a.tool.diameter);
  const thinnest = byTool.at(-1)!.tool;
  const clears = byTool.find(({ tool, left }) => tool.diameter < Math.min(...tools.map((t) => t.diameter)) && left <= tight.volume * rules.tool.clears);

  const longest = Math.max(box[3] - box[0], box[4] - box[1], box[5] - box[2]);
  const suited = byTool.filter(({ tool }) => tool === thinnest || tool.diameter <= Math.max(rules.tool.always, longest * rules.tool.widest));
  const least = Math.min(...suited.map((t) => t.left));
  const best = suited.find(({ left }) => left <= Math.max(rules.tool.spare, survey.volumeOf(cells.length) * rules.tool.share, least * rules.tool.over))!;
  const own = byTool.find(({ tool }) => tool.id === first.id);

  const { sides: addSides } = sidesFor(new Survey(triangles, rules.survey.coarseCells, rules.survey.beside), input, first, chosen);
  // what is hidden from above comes from the sides, and so does what lies deeper than the tool reaches
  const above = chosen.length || addSides.length ? deepestFromAbove(input, box) : Infinity;
  const fromAbove = survey.depths(cells, ABOVE, 0, post);
  const fromSides = within(cells, (i) => fromAbove[i]! > above || fromAbove[i] === Infinity);
  const level = sides.map((s) => survey.depths(fromSides, s.look, 0, true));
  const reached = within(fromSides, (i) => level.some((d) => d[i]! < Infinity));
  const low = survey.spots(reached.filter((k) => survey.middleOf(k)[2] - box[2] < input.holderRadius));

  const room = widestPost(triangles);
  const roomForPost = canCarry(room);

  return {
    lie: lieFor(input),
    addSides,
    tool: tools.length === 1 && own && (best.left < own.left - rules.tool.spare || (best.tool.diameter > first.diameter && best.left <= own.left + rules.survey.leastSpot)) ? { id: best.tool.id, left: best.left, leftNow: own.left } : null,
    // a part that stands on an edge or a corner has nothing else to hold it
    post: (low.count > 0 || needsPost(room)) && roomForPost,
    postMissing: low.count > 0 && !roomForPost,
    step: input.canTurn ? stepFor(triangles, sides.map((s) => s.look), box[5] - above) : null,
    corner: [box[0], box[1], box[2]],
    details: { tight, tightTool: tight.count && clears ? clears.tool.id : null, hidden: survey.spots([...unseen], true) },
  };
}
