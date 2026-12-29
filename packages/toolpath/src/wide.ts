import { climbLoops, covers, grow, union } from './flat';
import { clearArea, rings } from './clear';
import { closeEnough, type Levels } from './levels';
import { nearest, trim, type PathWriter, type Probe } from './path';
import rules from './rules.json';
import type { FlatFace } from './slices';
import { feel, type Feeler } from './standing';
import type { PathItem, ToolUse } from './types';
import type { Walls } from './walls';

const WALL_SLACK = rules.wide.wallSlack; // so a track that touches the wall is not counted as inside it
const LEAST_FEEL = rules.wide.leastFeel; // mm to look up, however thin the layer
const FINE_FEEL = rules.wide.fineFeel;

export interface WideInput {
  writer: PathWriter;
  tool: ToolUse['tool'];
  cutting: ToolUse['cutting'];
  /** How far apart two passes lie, for a share of the tool's diameter. */
  stepOf: (share: number) => number;
  levels: Levels;
  /** The fine heights that get a pass along the wall. */
  wanted: Set<number>;
  flats: FlatFace[];
  walls: Walls;
  feeler: Feeler;
  /** A side at an angle to the table. */
  angled: boolean;
}

/** Cuts a side in material that takes the tool at its full width: layer by layer, then the flat faces and the walls to size. */
export function widePath({ writer, tool, cutting, stepOf, levels: { rough, fine, allowance }, wanted, flats, walls, feeler, angled }: WideInput): PathItem[] {
  const { finish, depthPerPass } = cutting;
  const radius = tool.diameter / 2;
  const { stock } = feeler;
  const top = stock[5];
  const leave = finish?.leaveWalls ?? 0;
  const area = (z: number, from: number, probe: Probe, across: number, wall = walls.at(z)) =>
    clearArea(writer, rings(wall, stock, radius, across, leave, probe, tool.round), across, { z, from, probe, wall: grow(wall.shape, wall.by + leave - WALL_SLACK) });

  writer.stage('rough');
  let from = top;
  for (const { z, cut } of rough) {
    // a round end also has to stay above slopes, by as much as above flat faces
    const wall = walls.at(walls.round ? Math.min(z, cut - allowance) : cut);
    area(cut, from, feel(feeler, cut, Math.max(LEAST_FEEL, from - cut)), stepOf(cutting.sidewaysStep), wall);
    from = cut;
  }
  writer.lift();
  if (!finish) return writer.path;

  writer.stage('flats');
  const across = stepOf(finish.sidewaysStep);
  for (const face of flats) {
    const region = grow(union(face.shape), walls.round ? across : radius * 0.9);
    const probe = feel(feeler, face.z, depthPerPass);
    const onFace: Probe = (x, y) => {
      const meets = probe(x, y);
      if (meets === 'blocked') return meets;
      // the sides before left stairs on a slanted face that are too fine to feel, so all of it gets a pass
      return covers(region, x, y) && (angled || meets === 'stock') ? 'stock' : 'air';
    };
    area(face.z, face.z + allowance, onFace, across);
  }
  writer.lift();

  writer.stage('walls');
  let last = top;
  for (const z of walls.round ? closeEnough(fine, top, walls.round, flats, across) : fine.filter((z) => wanted.has(z))) {
    const { shape, by } = walls.at(z);
    const wall = grow(shape, by - WALL_SLACK);
    const probe = feel(feeler, z, Math.max(LEAST_FEEL, last - z));
    const tracks = climbLoops(walls.round ? shape : grow(shape, by)).flatMap((loop) => trim(loop, probe, radius));
    while (tracks.length) {
      const [track] = tracks.splice(nearest(tracks, writer.spot, (t) => t.points), 1);
      writer.cut(track!, { z, from: last, wall, probe: feel(feeler, z, FINE_FEEL), leadIn: leave + rules.leadInExtra });
    }
    last = z;
  }
  writer.lift();
  return writer.path;
}
