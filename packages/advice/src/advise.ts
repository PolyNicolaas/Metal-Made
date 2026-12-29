import { boxOf, canCarry, growsInto, move, widestPost, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import rules from './rules.json';
import { stepFor } from './steps';
import { Survey, type Spots } from './survey';

const ABOVE: Point = [0, 0, 1];
/** Turns that bring each side of the part up, starting with the way it lies now. */
const TURNS: Matrix[] = [
  [1, 0, 0, 0, 1, 0, 0, 0, 1],
  [1, 0, 0, 0, -1, 0, 0, 0, -1],
  [1, 0, 0, 0, 0, -1, 0, 1, 0],
  [1, 0, 0, 0, 0, 1, 0, -1, 0],
  [0, 0, -1, 0, 1, 0, 1, 0, 0],
  [0, 0, 1, 0, 1, 0, -1, 0, 0],
];

export interface AdviceTool {
  id: string;
  diameter: number;
  cuttingLength: number;
}
export interface AdviceInput {
  /** The part, the way it lies now. */
  triangles: Triangles;
  /** The level sides this mill can cut from, with the direction from the part to the tool. */
  sides: { id: string; look: Point }[];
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
  /** Whether a post holds the part up. */
  post: boolean;
  /** The largest part that has room on this mill with this tool, in the way it lies. */
  room: Point;
}

/** What would make for a better cut. The app that shows it chooses the words. */
export interface Advice {
  /** Another way to lay the part, as a turn from how it lies now. Volumes are what the tool can't get to. */
  lie: { turn: Matrix; sides: string[]; left: number; leftNow: number } | null;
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

/** Picks the sides that a part needs in the way it lies, the most useful first. */
function sidesFor(survey: Survey, { sides, post }: AdviceInput, tool: AdviceTool, chosen: string[] = []): Looked {
  let rest = survey.empty();
  const least = Math.max(rules.side.least, rules.side.leastShare * survey.volumeOf(rest.length)) / survey.cell ** 3;
  const clear = (look: Point, most: number) => {
    const depth = survey.depths(rest, look, tool.diameter / 2, post);
    return { left: within(rest, (i) => depth[i]! > most), gain: depth.reduce((n, d) => n + (d <= most ? 1 : 0), 0) };
  };
  rest = clear(ABOVE, Number.MAX_VALUE).left;
  for (const { id, look } of sides) if (chosen.includes(id)) rest = clear(look, Number.MAX_VALUE).left;
  const picked: string[] = [];
  // first what each side reaches without the shank going in, then what is deeper
  for (const depth of [tool.cuttingLength, Number.MAX_VALUE])
    for (;;) {
      const open = sides.filter((s) => !picked.includes(s.id) && !chosen.includes(s.id)).map((s) => ({ id: s.id, ...clear(s.look, depth) }));
      const best = open.reduce<(typeof open)[number] | null>((a, b) => (b.gain > (a?.gain ?? 0) ? b : a), null);
      if (!best || best.gain < least) break;
      picked.push(best.id);
      rest = best.left;
    }
  return { sides: picked, left: survey.volumeOf(rest.length) };
}

function lieFor(input: AdviceInput, tool: AdviceTool): Advice['lie'] {
  const tried = TURNS.map((turn, i) => {
    const triangles = i ? move(input.triangles, turn) : input.triangles;
    const survey = new Survey(triangles, rules.survey.coarseCells);
    const b = survey.box;
    const size: Point = [b[3] - b[0], b[4] - b[1], b[5] - b[2]];
    const { sides, left } = sidesFor(survey, input, tool);
    const over = size.filter((v, k) => v > input.room[k]!).length;
    const cost = (rules.lie.left * left) / (size[0] * size[1] * size[2]) + rules.lie.side * sides.length + (rules.lie.tall * size[2]) / Math.max(...size) + rules.lie.unfit * over;
    return { turn, sides, left, cost };
  });
  const [now] = tried;
  // fewer sides save time, which is no reason to leave more on the part
  const best = tried.filter((t) => t.left <= now!.left + rules.survey.leastSpot).reduce((a, b) => (b.cost < a.cost ? b : a));
  return now!.cost - best.cost > rules.lie.better ? { turn: best.turn, sides: best.sides, left: best.left, leftNow: now!.left } : null;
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

  const fromAbove = survey.depths(cells, ABOVE, 0, post);
  const fromSides = within(cells, (i) => fromAbove[i] === Infinity);
  const level = sides.map((s) => survey.depths(fromSides, s.look, 0, true));
  const reached = within(fromSides, (i) => level.some((d) => d[i]! < Infinity));
  const low = survey.spots(reached.filter((k) => survey.middleOf(k)[2] - box[2] < input.holderRadius));

  const room = widestPost(triangles);
  const roomForPost = canCarry(room);

  return {
    lie: lieFor(input, first),
    addSides: sidesFor(new Survey(triangles, rules.survey.coarseCells), input, first, chosen).sides,
    tool: tools.length === 1 && own && (best.left < own.left - rules.tool.spare || (best.tool.diameter > first.diameter && best.left <= own.left + rules.survey.leastSpot)) ? { id: best.tool.id, left: best.left, leftNow: own.left } : null,
    // a part that stands on an edge or a corner has nothing else to hold it
    post: (low.count > 0 || growsInto(room)) && roomForPost,
    postMissing: low.count > 0 && !roomForPost,
    step: input.canTurn ? stepFor(triangles, sides.map((s) => s.look)) : null,
    corner: [box[0], box[1], box[2]],
    details: { tight, tightTool: tight.count && clears ? clears.tool.id : null, hidden: survey.spots([...unseen], true) },
  };
}
