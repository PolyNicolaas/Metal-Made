import type { Mill } from '@metal-made/catalog';
import type { Barrel } from './barrel';
import type { StockMesh } from './stock-mesh';
import type { Box, HeightMap, Matrix, Point, Post, Triangles } from '@metal-made/toolpath';

export interface SimulatorTool {
  number: number;
  diameter: number;
  flutes: number;
  /** Whether its end is half a ball, rather than flat. */
  round?: boolean;
  cuttingLength: number;
  shankDiameter: number;
  stickOut: number;
  /** The tool length offset the mill uses. */
  offset: number;
  holder: { radius: number; length: number };
  /** What is advised for this tool in this material, whatever the person chose. */
  advised: {
    depthPerPass: number;
    feed: number;
    /** How fast it may go down into the blank, in mm/min. */
    plunge: number;
    /** How far it may move in one turn of the spindle, in mm. */
    bite: number;
    /** For a material that a tool may never cut at its full width: the widest cut, and the deepest one that may be wider. In mm. */
    narrow?: { width: number; shallow: number } | null;
  };
}

/** Everything but the gcode. Positions are measured from the centre of rotation, with Z up from the table. */
export interface SimulatorInput {
  mill: Mill;
  /** Every tool of the job, by its number in the mill's tool list. */
  tools: SimulatorTool[];
  /** Height of the table. */
  table: number;
  stock: Box;
  /** Whether the blank is a round bar, as wide as that box. */
  bar?: boolean;
  /** What holds the blank. A round one, such as a collet nut, is as wide as its box. */
  vise: { box: Box; round?: boolean; guessed: boolean };
  /** Whatever else is fixed to the table, by the name the person gave it. */
  clamps: { name: string; box: Box }[];
  part: Triangles;
  /** What must stay under the part to hold it. */
  post: Post | null;
  /** How hard the tools push at most, in newton, how hard they push for every square mm that a tooth cuts, and how hard the material is to bend, in newton per square mm. Rough estimates. */
  push: { force: number; perArea: number; stiffness: number };
  /** The most the part may move from that, in mm. */
  mostBend: number;
  /** False when the person doesn't want to hear about thin places in the part itself. What holds the part is always checked. */
  checksThin?: boolean;
  /** What an earlier program took from below, before the blank was turned over. The checks for collisions and load count on a whole blank. */
  before?: Left | null;
  /** Another program goes on with this blank, so what is left on the part says nothing yet. */
  goesOn?: boolean;
}

/** What a program took from the blank, to go on from in the next one. */
export type Left = (View & { fine: HeightMap; box: Box })[];

export type Moving = 'tool' | 'shank' | 'holder' | 'spindle';
/** `clamp` is one the person added, and `mill` any other piece of the mill. Both are named in the issue's detail. */
export type Obstacle = 'stock' | 'vise' | 'clamp' | 'table' | 'mill';
export type IssueCode =
  | 'unreadable-line'
  | 'line-too-long'
  | 'stops-itself'
  | 'unknown-code'
  | 'no-units'
  | 'no-end'
  | 'change-without-number'
  | 'change-while-turning'
  | 'change-without-pause'
  | 'change-too-low'
  | 'wrong-tool'
  | 'no-tool-length'
  | 'spindle-speed'
  | 'no-feed'
  | 'feed-too-fast'
  | 'pause-while-turning'
  | 'past-travel'
  | 'hits'
  | 'hits-guessed-vise'
  /** Something only just misses the vise, a clamp, the table or the mill. */
  | 'passes-close'
  | 'shank-rubs'
  | 'cuts-with-spindle-off'
  | 'turns-inside-stock'
  | 'rapid-through-stock'
  | 'cuts-into-part'
  | 'cuts-into-post'
  | 'overloaded'
  | 'cuts-too-wide'
  | 'bites-too-much'
  | 'plunges-too-fast'
  | 'unfinished'
  | 'not-to-size'
  | 'bends'
  /** The part itself is too thin somewhere, rather than what holds it. */
  | 'part-bends'
  | 'cut-loose';

/** Something wrong in the program. The app that shows it chooses the words. */
export interface Issue {
  level: 'problem' | 'warning';
  code: IssueCode;
  /** First place it happens: line of the file, counted from 1, and seconds into the job. */
  line: number;
  time: number;
  /** How often it happens. */
  count: number;
  moving?: Moving;
  obstacle?: Obstacle;
  /** What the message needs to say, such as an axis or a code. */
  detail?: string;
  value?: number;
  /** The thin place that gives way. */
  thin?: Pick<Weakest, 'at' | 'thick' | 'above'>;
}

export interface Step {
  /** Seconds into the job when it ends. */
  time: number;
  kind: 'start' | 'pause' | 'change' | 'turn' | 'rapid' | 'feed' | 'around';
  line: number;
  /** Tip of the tool in machine axes, measured from the centre of rotation. */
  tip: Point;
  /** One per turning axis of the mill. */
  angles: number[];
  /** Which of the job's tools is in the spindle. */
  tool: number;
  /** Which of `views` this step cuts in. One of kind `around` turns the table as it cuts, and is in none. */
  view: number;
}

/** One way the table stands during the job. */
export interface View {
  pose: Matrix;
  heights: HeightMap;
}

/** Everything taken from the blank: from views that stand still, and while the table turned. */
export interface Cuts {
  views: View[];
  barrels: Barrel[];
}

/** The blank as the program leaves it, held against the design. */
export interface Comparison {
  mesh: StockMesh;
  /** For every point of the mesh, how far it stands outside the design. Below zero inside it, and NaN below the part, where the blank is held. */
  off: Float32Array;
  /** The most that is left on the part, in mm. */
  most: number;
  /** Share of the finished surface that is closer to the design than `close`. */
  share: number;
  close: number;
  /** Share that is left more than `tooThick` too thick. */
  thick: number;
  tooThick: number;
}

/** The moment at which the tool pushes something furthest aside, going by what was still uncut then. */
export interface Weakest {
  /** How far it moves under the tool, in mm. */
  bend: number;
  time: number;
  line: number;
  /** Where it gives most: the middle of the thinnest place, from the centre of rotation, and how thick it is there. */
  at: Point;
  thick: number;
  /** How far that is above the bottom of the part. */
  above: number;
}

export interface Simulation {
  steps: Step[];
  views: { pose: Matrix; box: Box }[];
  cell: number;
  seconds: number;
  issues: Issue[];
  /** The hardest any tool works, as a share of cutting its full width at the advised depth and feed. */
  load: { share: number; time: number };
  /** The widest cut of any tool in mm, where the material sets a limit to it. Null where it doesn't. */
  widest: { width: number; share: number; time: number } | null;
  comparison: Comparison;
  /** How far the top of the part can move at the end of the job, in mm, by the bending of what is left between it and the vise. Infinity when nothing is. */
  bend: number;
  /** The most that the part bends in a thin place of its own, with whatever holds it. Null when no tool pushed on it, or when the person doesn't want that checked. */
  weakest: Weakest | null;
  left: Left;
}
