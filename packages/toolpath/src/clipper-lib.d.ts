declare module 'clipper-lib' {
  export interface IntPoint {
    X: number;
    Y: number;
  }
  export type Path = IntPoint[];
  export class Clipper {
    AddPaths(paths: Path[], type: number, closed: boolean): boolean;
    Execute(operation: number, solution: Path[] | PolyTree, subjectFill: number, clipFill: number): boolean;
    static OpenPathsFromPolyTree(tree: PolyTree): Path[];
    static Area(path: Path): number;
    static PointInPolygon(point: IntPoint, path: Path): -1 | 0 | 1;
    static CleanPolygons(paths: Path[], distance: number): Path[];
  }
  export class PolyNode {
    Contour(): Path;
    Childs(): PolyNode[];
    IsHole(): boolean;
  }
  export class PolyTree extends PolyNode {}
  export class ClipperOffset {
    constructor(miterLimit: number, arcTolerance: number);
    AddPaths(paths: Path[], join: number, end: number): void;
    Execute(solution: Path[], distance: number): void;
  }
  export const ClipType: { ctUnion: number; ctDifference: number; ctIntersection: number };
  export const PolyType: { ptSubject: number; ptClip: number };
  export const PolyFillType: { pftNonZero: number };
  export const JoinType: { jtRound: number };
  export const EndType: { etClosedPolygon: number };
}
