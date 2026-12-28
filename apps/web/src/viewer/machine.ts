import type { Solid } from '@metal-made/catalog';
import { poseOf, type Step, type StockMesh } from '@metal-made/simulator';
import type { Point } from '@metal-made/toolpath';
import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, MathUtils, Matrix4, Mesh, MeshStandardMaterial, Sprite, type Material } from 'three';
import settings from '../config/viewer.json';
import type { SimulatedJob } from '../job/plan-worker';
import { axisArrows } from './axis-arrows';
import { finishedPart } from './difference';

const SIDES = 40;
const SEE_THROUGH = 0.45;
const AXES = ['x', 'y', 'z'] as const;

function geometryOf(s: Solid): BufferGeometry {
  if (s.shape === 'box') {
    const [w, d, h] = [0, 1, 2].map((i) => s.max[i]! - s.min[i]!) as Point;
    return new BoxGeometry(w, d, h).translate((s.min[0] + s.max[0]) / 2, (s.min[1] + s.max[1]) / 2, (s.min[2] + s.max[2]) / 2);
  }
  const length = s.to - s.from;
  const middle = (s.from + s.to) / 2;
  const g = new CylinderGeometry(s.radius, s.radius, length, SIDES); // stands along Y
  if (s.axis === 'x') return g.rotateZ(Math.PI / 2).translate(middle, 0, 0);
  if (s.axis === 'z') return g.rotateX(Math.PI / 2).translate(0, 0, middle);
  return g.translate(0, middle, 0);
}

/** What to look at: the mill as it stands in the shop, the part with the tool moving around it, or how the part comes out. */
export type Look = 'mill' | 'part' | 'finished';

/** Machine Y is up in the shop, and Z is up in the scene. */
const UPRIGHT = new Matrix4().makeRotationX(Math.PI / 2);

/** The simulated job on its mill. Each piece hangs from the piece that carries it, as on the real machine. */
export function buildMachine({ input, result }: SimulatedJob) {
  const { tools, mill, vise, table } = input;
  const { shapes, carriedBy } = mill;
  const { colours } = settings;

  const material = (color: string, clear = false) =>
    new MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, ...(clear && { transparent: true, opacity: SEE_THROUGH, depthWrite: false }) });
  const add = (to: Group, solid: Solid, m: MeshStandardMaterial) => to.add(new Mesh(geometryOf(solid), m));
  const upright = (radius: number, from: number, to: number): Solid => ({ shape: 'cylinder', axis: 'z', radius, from, to });
  const piece = (solids: Solid[], color: string) => {
    const g = new Group();
    const m = material(color);
    for (const s of solids) add(g, s, m);
    return g;
  };

  const group = new Group();
  group.matrixAutoUpdate = false;

  // the spindle's side, measured from the tip of the tool
  const toolSide = new Group();
  const body = material(colours.spindle, true);
  const nut = material(colours.holder, true);
  const steel = material(colours.tool);
  const spindle = new Group();
  for (const s of shapes.spindle) add(spindle, s, body);
  toolSide.name = 'tool-side';
  toolSide.add(spindle);
  // every tool is there, but only the one in the spindle shows
  const held = tools.map((tool) => {
    const face = tool.stickOut + tool.holder.length;
    const cutter = Math.min(tool.cuttingLength, tool.stickOut);
    const each = new Group();
    add(each, upright(tool.diameter / 2, 0, cutter), steel);
    if (cutter < tool.stickOut) add(each, upright(tool.shankDiameter / 2, cutter, tool.stickOut), steel);
    add(each, upright(tool.holder.radius, tool.stickOut, face), nut);
    toolSide.add(each);
    return { each, face };
  });

  // the table's side, measured from the centre of rotation
  const tableSide = new Group();
  const tilting = new Group();
  const turning = new Group();
  turning.matrixAutoUpdate = false;
  const [x0, y0, z0, x1, y1, z1] = vise.box;
  add(turning, { shape: 'box', min: [x0, y0, z0], max: [x1, y1, z1] }, material(colours.vise, true));
  add(turning, upright(shapes.table.radius, table - shapes.table.thickness, table), material(colours.table));
  const blank = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ color: colours.blank, roughness: 0.8, flatShading: true }));
  turning.name = 'on-the-table';
  const holding = [...turning.children];
  const finished = finishedPart(result.comparison);
  turning.add(blank, finished);
  tilting.add(turning);
  tableSide.add(tilting);

  // the rest of the mill, which would only be in the way close up
  const frame = piece(shapes.frame, colours.frame);
  const carriage = piece(shapes.carriage, colours.carriage);
  const drive = piece(shapes.drive, colours.drive);
  const platform = piece(shapes.platform, colours.platform);
  tableSide.add(drive);
  tilting.add(platform);
  const arrows = axisArrows(mill, table);
  carriage.add(arrows.x);
  spindle.add(arrows.z);
  tableSide.add(arrows.y);
  tilting.add(arrows.a);
  tilting.add(arrows.b);
  const wholeMillOnly = [frame, carriage, drive, platform, ...Object.values(arrows)];
  group.add(frame, carriage, toolSide, tableSide);

  let look: Look = 'part';
  const stand = () => {
    for (const each of wholeMillOnly) each.visible = look === 'mill';
    for (const each of [toolSide, blank, ...holding]) each.visible = look !== 'finished';
    finished.visible = look === 'finished';
    // close up, the part must stay visible behind the spindle
    for (const m of [body, nut]) {
      m.opacity = look === 'mill' ? 1 : SEE_THROUGH;
      m.depthWrite = look === 'mill';
    }
    if (look === 'mill') group.matrix.copy(UPRIGHT);
    else {
      tableSide.updateMatrix();
      tilting.updateMatrix();
      group.matrix.copy(tableSide.matrix).multiply(tilting.matrix).multiply(turning.matrix).invert();
    }
    group.matrixWorldNeedsUpdate = true;
  };

  return {
    group,
    lookAt(next: Look) {
      look = next;
      stand();
    },
    /** What should fit on the screen when the whole mill shows: the pieces around the part. */
    middle(): Box3 {
      group.updateMatrixWorld(true);
      const box = new Box3();
      for (const each of [drive, platform]) box.expandByObject(each);
      return box;
    },
    moveTo({ tip, tilt, turn, tool }: Pick<Step, 'tip' | 'tilt' | 'turn' | 'tool'>) {
      held.forEach(({ each }, i) => (each.visible = i === tool));
      spindle.position.z = held[tool]!.face;
      AXES.forEach((axis, i) => {
        const bySpindle = carriedBy[axis] === 'spindle';
        toolSide.position[axis] = bySpindle ? tip[i]! : 0;
        tableSide.position[axis] = bySpindle ? 0 : -tip[i]!;
      });
      carriage.position.x = toolSide.position.x;
      tilting.rotation.x = MathUtils.degToRad(tilt);
      const m = poseOf(0, turn);
      turning.matrix.set(m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, 0, 0, 0, 1);
      turning.matrixWorldNeedsUpdate = true;
      stand();
    },
    setBlank({ positions, indices }: StockMesh) {
      blank.geometry.dispose();
      blank.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)).setIndex(new BufferAttribute(indices, 1));
      blank.geometry.computeVertexNormals();
    },
    close() {
      group.traverse((o) => {
        if (o instanceof Sprite) {
          o.material.map?.dispose();
          o.material.dispose();
        }
        if (!(o instanceof Mesh)) return;
        (o.geometry as BufferGeometry).dispose();
        (o.material as Material).dispose();
      });
    },
  };
}
