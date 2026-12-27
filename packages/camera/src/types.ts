import type { Matrix, Point } from '@metal-made/toolpath';

/** One picture: red, green, blue and alpha bytes, row by row. */
export interface Picture {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}
/** The same picture as brightness only. */
export interface Gray {
  width: number;
  height: number;
  data: Uint8Array;
}
/** Across and down in a picture, in pixels. */
export type Pixel = [number, number];
/** The four corners of every marker found, by the marker's number. */
export type Markers = Record<number, Pixel[]>;

/** How a camera bends the world into a picture. */
export interface Lens {
  width: number;
  height: number;
  focusX: number;
  focusY: number;
  centreX: number;
  centreY: number;
  bend: number;
  bendMore: number;
}
/** Takes points of one thing to where another thing sees them. */
export interface Pose {
  turn: Matrix;
  shift: Point;
}
/** Points of a printed sheet, and where they are in a picture. */
export interface Matches {
  points: Point[];
  pixels: Pixel[];
}

/** A block standing on the table. Heights count from the centre of rotation, lengths are in mm, the twist in degrees. */
export interface Block {
  centreX: number;
  centreY: number;
  sizeX: number;
  sizeY: number;
  top: number;
  twist: number;
}
export const blockValues = ['centreX', 'centreY', 'sizeX', 'sizeY', 'top', 'twist'] as const satisfies (keyof Block)[];
export type BlockValue = (typeof blockValues)[number];

export type ProblemCode =
  | 'lines-wrong'
  | 'too-few-sheet-pictures'
  | 'sheet-unclear'
  | 'too-few-angles'
  | 'card-unclear'
  | 'angles-disagree'
  | 'turns-other-way';

/** Something the person can put right. The words for each code belong to the app. */
export class CameraProblem extends Error {
  constructor(
    readonly code: ProblemCode,
    readonly value = 0,
  ) {
    super(code);
  }
}
