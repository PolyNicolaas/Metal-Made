import { apply, inverse, multiply, SAME, type Matrix, type Point, type Triangles } from '@metal-made/toolpath';
import { blockByHand, type HandMeasured } from './block';
import { isInk } from './codes';
import { add, cross, scale, subtract, turn, unit } from './linear';
import settings from './practice.json';
import { renderer, type Colour, type Face, type Look } from './render';
import { board, boardLine, cards, still, type Grid } from './sheets';
import type { Block, Lens, Picture, Pose } from './types';

const colours = settings.colours as Record<keyof typeof settings.colours, Colour>;

/** Sides of a box whose edges are broken a little, as on real stock. */
function box(size: Point, centre: Point, twist: number, broken: number, colour: Colour): Face[] {
  const half = scale(size, 0.5);
  const place = turn([0, 0, (twist * Math.PI) / 180]);
  /** The corner towards `s`, on the face that points along `axis`. */
  const at = (s: Point, axis: number): Point => add(centre, apply(place, ...(s.map((v, i) => v * (half[i]! - (i === axis ? 0 : broken))) as Point)));
  const face = (a: Point, b: Point, c: Point, triangle?: true): Face => ({ corner: a, across: subtract(b, a), down: subtract(c, a), colour, ...(triangle && { triangle }) });
  const out: Face[] = [];
  const signs = [-1, 1];
  for (let i = 0; i < 3; i++) {
    const [j, k] = [(i + 1) % 3, (i + 2) % 3];
    const point = (a: number, b: number, c: number) => {
      const s: Point = [0, 0, 0];
      s[i] = a;
      s[j] = b;
      s[k] = c;
      return s;
    };
    for (const a of signs) {
      out.push(face(at(point(a, -1, -1), i), at(point(a, 1, -1), i), at(point(a, -1, 1), i)));
      if (broken) for (const b of signs) out.push(face(at(point(a, b, -1), i), at(point(a, b, 1), i), at(point(a, b, -1), j)));
    }
  }
  if (broken) for (const x of signs) for (const y of signs) for (const z of signs) out.push(face(at([x, y, z], 0), at([x, y, z], 1), at([x, y, z], 2), true));
  return out;
}

/** The round table, seen from above and the side. */
function disc(top: number): Face[] {
  const { radius, thickness, sides } = settings.table;
  const rim = (i: number): Point => [radius * Math.cos((2 * Math.PI * i) / sides), radius * Math.sin((2 * Math.PI * i) / sides), top];
  return Array.from({ length: sides }, (_, i) => i).flatMap((i): Face[] => {
    const a = rim(i);
    const along = subtract(rim(i + 1), a);
    const middle: Point = [0, 0, top];
    return [
      { corner: middle, across: subtract(a, middle), down: subtract(rim(i + 1), middle), triangle: true, colour: colours.table },
      { corner: a, across: along, down: [0, 0, -thickness], colour: colours.table },
    ];
  });
}

/** Pushes the far right end of a part back. */
function shortened(triangles: Triangles, by: number): Triangles {
  const { within, over } = settings.shortEnd;
  const out = triangles.slice();
  let right = -Infinity;
  for (let i = 0; i < out.length; i += 3) right = Math.max(right, out[i]!);
  for (let i = 0; i < out.length; i += 3) out[i]! -= by * Math.max(0, Math.min(1, (out[i]! - right + within) / over));
  return out;
}
function solid(triangles: Triangles): Face[] {
  const point = (i: number): Point => [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!];
  return Array.from({ length: triangles.length / 9 }, (_, i): Face => {
    const corner = point(i * 9);
    return { corner, across: subtract(point(i * 9 + 3), corner), down: subtract(point(i * 9 + 6), corner), triangle: true, colour: colours.blank };
  });
}

/** A printed sheet, given where its first marker corner is and which way its paper runs. */
function paper(grid: Grid, width: number, height: number, edgeX: number, edgeY: number, pose: Pose): Face {
  const [x, y] = [apply(pose.turn, 1, 0, 0), apply(pose.turn, 0, 1, 0)];
  return {
    corner: add(pose.shift, add(scale(x, -edgeX), scale(y, -edgeY))),
    across: scale(x, width),
    down: scale(y, height),
    colour: colours.paper,
    ink: { colour: colours.ink, covers: (a, b) => isInk(grid, a * width - edgeX, b * height - edgeY) },
  };
}

const moved = (faces: Face[], by: Matrix): Face[] =>
  faces.map((f) => ({ ...f, corner: apply(by, ...f.corner), across: apply(by, ...f.across), down: apply(by, ...f.down) }));

/** A camera at a place, looking towards another. */
function lookAt(eye: Point, towards: Point, roll: number): Pose {
  const z = unit(subtract(towards, eye));
  const x = unit([-z[2], 0, z[0]]);
  const y = cross(z, x);
  const m = multiply(turn([0, 0, -roll]), [...x, ...y, ...z] as unknown as Matrix);
  return { turn: m, shift: scale(apply(m, ...eye), -1) };
}

export interface PracticeOptions {
  size?: [number, number];
  /** How the pretend block differs from the hand measurements. */
  wrong?: Partial<Block>;
  eye?: Point;
  seed?: number;
  /** How the table stands in the first picture. */
  first?: Matrix;
}
export interface PracticeCamera {
  width: number;
  height: number;
  lens: Lens;
  /** Length of both lines on the pretend sheet. */
  line: number;
  sheetPictures: number;
  sheet(i: number): Picture;
  blank(table: Matrix): Picture;
  /**
   * The finished part, still joined to the rest of the blank. In practice its right end is too short,
   * to show what a mistake looks like.
   */
  part(triangles: Triangles, table: Matrix, short?: number): Picture;
  /** What the block really measures. */
  truth: Block;
  camera: Pose;
}

/** A table that stands upright, with the front of the part towards the tool. */
const STANDING: Matrix = [1, 0, 0, 0, 0, 1, 0, -1, 0];

/** A pretend camera, mill and blank, for trying the steps without hardware and for measuring how exact they are. */
export function practiceCamera(hand: HandMeasured & { viseX: number; viseY: number; viseCentreX: number; viseCentreY: number; stockZ: number }, options: PracticeOptions = {}): PracticeCamera {
  const [width, height] = options.size ?? (settings.size as [number, number]);
  const { focus, focusRatio, centre, bend, bendMore } = settings.lens;
  const lens: Lens = { width, height, focusX: focus * width, focusY: focus * focusRatio * width, centreX: centre[0]! * width, centreY: centre[1]! * height, bend, bendMore };
  const draw = renderer(lens, settings.noise, options.seed ?? settings.seed);
  const look = (background: Colour): Look => ({ background, ambient: settings.ambient, lights: settings.lights as Look['lights'] });

  const wrong = { ...settings.wrong, ...options.wrong };
  const byHand = blockByHand(hand);
  const truth = Object.fromEntries(Object.entries(byHand).map(([k, v]) => [k, v + wrong[k as keyof Block]])) as unknown as Block;
  // the settings are for a table that starts upright, so a mill that holds it another way gets the same view
  const stands = multiply(options.first ?? STANDING, inverse(STANDING));
  const seen = lookAt(options.eye ?? (settings.camera.eye as Point), settings.camera.towards as Point, settings.camera.roll);
  const camera: Pose = { turn: multiply(seen.turn, inverse(stands)), shift: seen.shift };

  const table = -hand.tableOffset;
  const card = cards.small!;
  const edge = (card.size - (card.columns - 1) * card.pitch - card.marker) / 2;
  // the card stands on the front of the vise, or on the table where the vise is low
  const cardTop = Math.max(hand.jawTop, card.size + 1) + table;
  const mounted: Face[] = [
    ...disc(table),
    ...box([hand.viseX, hand.viseY, hand.jawTop], [hand.viseCentreX, hand.viseCentreY, table + hand.jawTop / 2], 0, 0, colours.vise),
    paper(card, card.size, card.size, edge, edge, { turn: multiply(STANDING, turn([0, 0, 0.03])), shift: [hand.viseCentreX - 11, hand.viseCentreY - hand.viseY / 2 - 1, cardTop - edge] }),
  ];
  const underside = truth.top - hand.stockZ;
  /** What stands of the blank, up to a height. */
  const blankUpTo = (top: number) => box([truth.sizeX, truth.sizeY, top - underside], [truth.centreX, truth.centreY, (top + underside) / 2], truth.twist, settings.roundedEdge, colours.blank);
  const stillEdge = (still.size - still.marker) / 2;
  const fixed = moved([
    ...box([260, 40, 12], [0, -78, -70], 0, 0, colours.wall),
    paper(still, still.size, still.size, stillEdge, stillEdge, { turn: [1, 0, 0, 0, -1, 0, 0, 0, -1], shift: [60, -62, -63.8] }),
  ], stands);

  const { distance, nearer, places } = settings.sheet;
  const tilts = settings.sheet.tilts as [number, number][];
  const boardSize: [number, number] = [boardLine, (board.rows - 1) * board.pitch + board.marker];
  const margin = settings.paperEdge;
  const flat = paper(board, boardSize[0] + 2 * margin, boardSize[1] + 2 * margin, margin, margin, { turn: SAME, shift: [0, 0, 0] });
  return {
    width,
    height,
    lens,
    line: boardLine,
    sheetPictures: tilts.length,
    truth,
    camera,
    sheet(i) {
      const [a, b] = tilts[i % tilts.length]!;
      const m = multiply(turn([a, b, 0]), turn([0, 0, i % 2 ? Math.PI / 2 : 0]));
      const [x, y] = places[i % places.length]!;
      return draw([flat], { turn: m, shift: subtract([x!, y!, distance + (i % 3) * nearer], apply(m, boardSize[0] / 2, boardSize[1] / 2, 0)) }, look(colours.desk));
    },
    blank(pose) {
      return draw([...moved([...mounted, ...blankUpTo(truth.top)], pose), ...fixed], camera, look(colours.bench));
    },
    part(triangles, pose, short = settings.shortEnd.by) {
      const made = shortened(triangles, short);
      let bottom = Infinity;
      for (let i = 2; i < made.length; i += 3) bottom = Math.min(bottom, made[i]!);
      return draw([...moved([...mounted, ...(bottom > underside ? blankUpTo(bottom) : []), ...solid(made)], pose), ...fixed], camera, look(colours.bench));
    },
  };
}
