import type { Box, Matrix, Triangles } from './geometry';
import type { HeightMap } from './height-map';

type Span = { min: number; max: number };
type Axis = 'x' | 'y' | 'z';

/** A way to hold the part up to the tool. The angles come from the mill. */
export interface Side {
  id: string;
  tilt: number;
  turn: number;
}

/** Everything the planner needs. Millimetres, degrees and millimetres per minute. */
export interface PlanInput {
  /** The part, already turned the way it lies in the stock. Z is up. */
  triangles: Triangles;
  /** How the stock is held. Heights are above the table, and the centre is measured from the turn axis. */
  stock: { size: [number, number, number]; centre: [number, number]; top: number; jawTop: number };
  /** The part's place in the stock: sideways from its middle, and how far below its top. */
  part: { shift: [number, number]; below: number };
  mill: { travel: Record<Axis, Span>; tableOffset: number; maxFeed: number; spindle: Span };
  /** `offset` is the tool length offset the mill uses. */
  tool: { diameter: number; cuttingLength: number; stickOut: number; offset: number; holderRadius: number };
  cutting: {
    spindle: number;
    feed: number;
    plunge: number;
    depthPerPass: number;
    /** Share of the tool's diameter. */
    sidewaysStep: number;
    rampAngle: number;
    /** Null leaves the part as the rough passes made it. */
    finish: { leave: number; depth: number } | null;
  };
  /** In the order they are cut. */
  sides: Side[];
}

export type Stage = 'rough' | 'flats' | 'walls';
export type Move = { kind: 'rapid' | 'plunge' | 'feed'; x: number; y: number; z: number };
export type PathItem = Move | { kind: 'stage'; stage: Stage };

export type Problem =
  | 'part-outside-stock'
  | 'part-too-tall'
  | 'stock-below-table'
  | 'stock-not-held'
  | 'spindle-speed'
  | 'feed-too-fast'
  | 'cuts-into-part'
  | 'past-travel'
  | 'nothing-to-cut';
export type Warning = 'deeper-than-tool' | 'shank-may-rub' | 'material-left';
export type Note = 'bottom-gripped' | 'out-of-reach' | 'nothing-left' | 'limited-by-travel' | 'limited-by-stick-out';

/** Something to tell the person. The app that shows it chooses the words. */
export interface Finding {
  level: 'problem' | 'warning' | 'note';
  code: Problem | Warning | Note;
  side?: string;
  axis?: Axis;
  values?: Record<string, number>;
}

export interface SidePlan {
  side: Side;
  /** Turns table positions into the machine's own X, Y and Z for this side. */
  pose: Matrix;
  /** Machine positions, measured from the centre of rotation. */
  path: PathItem[];
  /** What this side leaves standing. */
  heights: HeightMap;
}

export interface Plan {
  sides: SidePlan[];
  findings: Finding[];
  /** Any problem means the path must not be used. */
  usable: boolean;
  seconds: number;
  /** Stock and part on the table, measured from the centre of rotation. */
  stock: Box;
  part: Box;
  placed: Triangles;
}
