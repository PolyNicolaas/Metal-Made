import type { Box, Matrix, Triangles } from './geometry';
import type { HeightMap } from './height-map';
import type { Post } from './post';

type Span = { min: number; max: number };
type Axis = 'x' | 'y' | 'z';

/** A way to hold the part up to the tool: from above, or level. The angles come from the mill, one per turning axis. */
export interface Side {
  id: string;
  /** What the person knows it by. */
  name: string;
  /** One of the small turns between the sides the person chose. */
  between?: boolean;
  /** Neither from above nor level with the table, or level at an angle that the mill's own sides don't have. */
  angled?: boolean;
  angles: number[];
  /** Turns table positions into machine positions at those angles. */
  pose: Matrix;
}

/** A tool and how it cuts. */
export interface ToolUse {
  /** `number` is its place in the mill's tool list, and `offset` the length offset the mill uses. */
  tool: { number: number; diameter: number; /** Whether its end is half a ball, rather than flat. */ round?: boolean; cuttingLength: number; shankDiameter: number; stickOut: number; offset: number; holderRadius: number; /** False when it isn't made for this material, and the material asks for that. */ suits?: boolean };
  cutting: {
    spindle: number;
    feed: number;
    plunge: number;
    depthPerPass: number;
    /** Share of the tool's diameter. */
    sidewaysStep: number;
    rampAngle: number;
    /** For material that a tool may never cut at its full width. Null when it may. */
    narrow?: {
      /** The deepest cut that may be wider than `sidewaysStep`, in mm. */
      shallow: number;
      /** How fast the tool goes back over cleared ground. */
      link: number;
    } | null;
    /** Null leaves the part as the rough passes made it. */
    finish: {
      /** What the rough passes leave for it, on walls and on flat faces. */
      leaveWalls: number;
      leaveFlats: number;
      depth: number;
      /** Share of the tool's diameter, on flat faces. */
      sidewaysStep: number;
    } | null;
  };
}

/** Everything the planner needs. Millimetres, degrees and millimetres per minute. */
export interface PlanInput {
  /** The part, already turned the way it lies in the stock. Z is up. */
  triangles: Triangles;
  /** How the stock is held. Heights are above the table, and the centre is measured from the turn axis. */
  stock: {
    size: [number, number, number];
    centre: [number, number];
    top: number;
    jawTop: number;
    /** For a round bar in a collet: how thick it may be, how much of it the collet must hold and how far it may come out below the table. Its size is the same both ways. */
    bar?: { min: number; max: number; grip: number; below: number } | null;
  };
  /** The part's place in the stock: sideways from its middle, and how far below its top. */
  part: { shift: [number, number]; below: number };
  /** Leaves a post of this width between the part and the vise. A round one is always as wide as fits. */
  post?: { width: number } | null;
  /** Another program goes on with this blank, so what is left standing says nothing yet. */
  goesOn?: boolean;
  /** Travel is measured from the centre of rotation. */
  mill: { travel: Record<Axis, Span>; tableOffset: number; maxFeed: number; spindle: Span };
  /** False for a material that needs another way of cutting than this planner knows. */
  canCutMaterial: boolean;
  /** In the order they are used. Each one cuts what the tools before it left. */
  tools: ToolUse[];
  /** In the order they are cut. */
  sides: Side[];
  /** Ends with a light pass while the table turns. The part goes around by one turning axis, from `start`, which is a level side. */
  around?: {
    start: Side;
    /** Number of the turning axis. */
    axis: number;
    /** 1 when a growing angle takes the tool around the part from the table's X to its Y, and -1 when it goes the other way. */
    direction: 1 | -1;
    /** The angle where it begins. It ends a full turn further. */
    from: number;
    /** Degrees per second. */
    maxRate: number;
  } | null;
}

/** The job as one of its tools sees it. */
export type SideInput = PlanInput & ToolUse;

export type Stage = 'rough' | 'flats' | 'walls';
export type Move = { kind: 'rapid' | 'plunge' | 'feed' | 'link'; x: number; y: number; z: number };
/** A move that can turn the table along the way. `turn` is where the turning axis ends, and `seconds` how long it all takes. */
export type TurnMove = Move & { turn: number; seconds: number };
export type PathItem = Move | { kind: 'stage'; stage: Stage };

export type Problem =
  | 'part-outside-stock'
  | 'part-too-tall'
  | 'stock-below-table'
  | 'stock-not-held'
  | 'part-outside-bar'
  | 'bar-not-for-collet'
  | 'bar-too-low'
  | 'bar-too-short'
  | 'spindle-speed'
  | 'feed-too-fast'
  | 'plunge-too-fast'
  | 'cuts-into-part'
  | 'past-travel'
  | 'nothing-to-cut'
  | 'material-not-ready'
  | 'tool-not-for-material'
  | 'same-tool-number';
export type Warning = 'round-foot' | 'post-too-short' | 'post-no-room' | 'post-not-shaped' | 'deeper-than-tool' | 'material-left' | 'tool-not-needed';
export type Note = 'bottom-gripped' | 'out-of-reach' | 'nothing-left' | 'limited-by-travel' | 'limited-by-stick-out' | 'kept-off-walls' | 'around-not-possible';

/** Something to tell the person. The app that shows it chooses the words. */
export interface Finding {
  level: 'problem' | 'warning' | 'note';
  code: Problem | Warning | Note;
  side?: string;
  /** Number of the tool it is about. */
  tool?: number;
  axis?: Axis;
  /** Which of the ways to get this finding it was, where each needs another fix. */
  cause?: Cause;
  /** Where the blank has to go on the table. */
  toward?: Toward;
  values?: Record<string, number>;
}
export type Cause =
  /** Past the travel: the tool can't lift clear of the blank, the blank is off to one side, or it is too large. */
  | 'lift' | 'place' | 'size'
  /** Out of reach: the travel ends too soon, the tool sticks out too little, or the vise is in the way. */
  | 'travel' | 'stick-out' | 'vise'
  /** Nothing to cut, although every side can be reached. */
  | 'empty';
export type Toward = 'left' | 'right' | 'front' | 'back' | 'down' | 'up';

/** What the planner is busy with. */
export type PlanStep = { doing: 'side'; tool: number; side: string } | { doing: 'around'; tool: number };

export interface SidePlan {
  /** Number of the tool that cuts it. */
  tool: number;
  side: Side;
  /** Turns table positions into the view this side was planned in: along the tool, with the table below. */
  view: Matrix;
  /** Machine positions, measured from the centre of rotation. */
  path: PathItem[];
  /** What this side leaves standing, in that view. */
  heights: HeightMap;
}

/** The pass that cuts while the table turns. */
export interface AroundPlan {
  tool: number;
  /** How the table stands where it begins. */
  side: Side;
  axis: number;
  /** The angle furthest from where it begins. */
  to: number;
  /** Slower than for the sides when the table can't turn fast enough for the feed. */
  spindle: number;
  path: TurnMove[];
  seconds: number;
}

export interface Plan {
  /** In the order they are cut. A side comes back for every tool that has something to cut there. */
  sides: SidePlan[];
  /** Cut after all the sides. */
  around: AroundPlan | null;
  findings: Finding[];
  /** Any problem means the path must not be used. */
  usable: boolean;
  seconds: number;
  /** Stock and part on the table, measured from the centre of rotation. */
  stock: Box;
  /** Whether the stock is a round bar, as wide as that box. */
  bar: boolean;
  part: Box;
  placed: Triangles;
  /** What stays under the part to hold it. */
  post: Post | null;
}
