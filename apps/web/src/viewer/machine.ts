import type { Solid } from '@metal-made/catalog';
import { poseOf, type StockMesh } from '@metal-made/simulator';
import type { Point } from '@metal-made/toolpath';
import { Box3, BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, SphereGeometry, MathUtils, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Sprite, TorusGeometry, Vector3, type Material } from 'three';
import settings from '../config/viewer.json';
import type { SimulatedProgram } from '../job/plan-worker';
import { axisArrows } from './axis-arrows';
import { finishedPart } from './difference';
import type { Moment } from './replay';

const SIDES = 40;
const { seeThrough: SEE_THROUGH, glow: GLOW } = settings;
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

const UP = new Vector3(0, 0, 1); // in the scene

/** The simulated job on its mill. Each piece hangs from the piece that carries it, as on the real machine. */
export function buildMachine({ input, result }: SimulatedProgram) {
  const { tools, mill, vise, clamps, table } = input;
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

  // how the mill stands in the shop
  const standing = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(...mill.view.up).normalize(), UP));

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
    const radius = tool.diameter / 2;
    add(each, upright(radius, tool.round ? radius : 0, cutter), steel);
    if (tool.round) each.add(new Mesh(new SphereGeometry(radius, SIDES, SIDES / 2).translate(0, 0, radius), steel));
    if (cutter < tool.stickOut) add(each, upright(tool.shankDiameter / 2, cutter, tool.stickOut), steel);
    add(each, upright(tool.holder.radius, tool.stickOut, face), nut);
    toolSide.add(each);
    return { each, face };
  });

  // the table's side, measured from the centre of rotation
  const tableSide = new Group();
  // one inside the other, as each turning axis carries the next
  const stages = mill.turning.map(({ about, shapes }) => ({ about: new Vector3(...about).normalize(), group: piece(shapes, colours.platform)}));
  const onTable = new Group();
  onTable.matrixAutoUpdate = false;
  const lying = poseOf({ lies: mill.lies, turning: [] }, []);
  onTable.matrix.set(lying[0], lying[1], lying[2], 0, lying[3], lying[4], lying[5], 0, lying[6], lying[7], lying[8], 0, 0, 0, 0, 1);
  [...stages.map((s) => s.group), onTable].reduce((carrier, next) => (carrier.add(next), next), tableSide);
  if (vise.round) add(onTable, upright((vise.box[3] - vise.box[0]) / 2, vise.box[2], vise.box[5]), material(colours.vise, true));
  for (const [x0, y0, z0, x1, y1, z1] of [...(vise.round ? [] : [vise.box]), ...clamps.map((c) => c.box)]) add(onTable, { shape: 'box', min: [x0, y0, z0], max: [x1, y1, z1] }, material(colours.vise, true));
  const board = new Mesh(geometryOf(shapes.table), material(colours.table));
  board.position.z = table;
  onTable.add(board);
  const blank = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ color: colours.blank, roughness: 0.8, flatShading: true }));
  const holding = [...onTable.children];
  const finished = finishedPart(result.comparison);
  onTable.name = 'on-the-table';
  onTable.add(blank, finished);
  // a ring around each place that is too thin
  const rings = result.issues.flatMap(({ thin }) => {
    if (!thin) return [];
    const { around, wire } = settings.thinRing;
    const ring = new Mesh(new TorusGeometry(thin.thick / 2 + around, wire, SIDES / 4, SIDES), new MeshStandardMaterial({ color: colours.thin, emissive: colours.thin, emissiveIntensity: GLOW }));
    ring.position.set(...thin.at);
    return [ring];
  });
  if (rings.length) onTable.add(...rings);

  // the rest of the mill, which would only be in the way close up
  const drawn = shapes.drawn.map(({ moves, solids }) => ({ moves, group: piece(solids, moves.length ? colours.carriage : colours.frame) }));
  const housing = piece(shapes.tableSide?.solids ?? [], colours.drive);
  tableSide.add(housing);
  const arrows = axisArrows(mill, table);
  const face = new Group(); // moves with the spindle, measured from its face
  toolSide.add(face);
  AXES.forEach((axis, i) => (carriedBy[axis] === 'spindle' ? face : tableSide).add(arrows.straight[i]!));
  arrows.turning.forEach((arrow, i) => (stages[i - 1]?.group ?? tableSide).add(arrow));
  group.add(...drawn.map((d) => d.group), toolSide, tableSide);
  const turningPieces = stages.flatMap((s) => s.group.children.filter((o) => o instanceof Mesh));
  const wholeMillOnly = [...drawn.map((d) => d.group), housing, ...turningPieces, ...arrows.straight, ...arrows.turning];

  let look: Look = 'part';
  const stand = () => {
    for (const each of wholeMillOnly) each.visible = look === 'mill';
    for (const each of [toolSide, blank, ...holding]) each.visible = look !== 'finished';
    finished.visible = look === 'finished';
    for (const ring of rings) ring.visible = look !== 'mill';
    // close up, the part must stay visible behind the spindle
    for (const m of [body, nut]) {
      m.opacity = look === 'mill' ? 1 : SEE_THROUGH;
      m.depthWrite = look === 'mill';
    }
    if (look === 'mill') group.matrix.copy(standing);
    else {
      group.matrix.identity();
      for (const each of [tableSide, ...stages.map((s) => s.group)]) {
        each.updateMatrix();
        group.matrix.multiply(each.matrix);
      }
      group.matrix.multiply(onTable.matrix).invert();
    }
    group.matrixWorldNeedsUpdate = true;
  };

  return {
    group,
    /** The side from which the part is easy to see. */
    from: new Vector3(...mill.view.from).applyMatrix4(standing).normalize(),
    lookAt(next: Look) {
      look = next;
      stand();
    },
    /** What should fit on the screen when the whole mill shows: the pieces around the part, where they stand under the tool. */
    middle(): Box3 {
      const now = tableSide.position.clone();
      tableSide.position.set(0, 0, 0);
      group.updateMatrixWorld(true);
      const box = new Box3();
      for (const each of [housing, board, ...turningPieces]) box.expandByObject(each);
      tableSide.position.copy(now);
      group.updateMatrixWorld(true);
      return box;
    },
    moveTo({ tip, angles, tool }: Moment) {
      held.forEach(({ each }, i) => (each.visible = i === tool));
      spindle.position.z = face.position.z = held[tool]!.face;
      const pushed = new Vector3(tip[0], tip[1], tip[2] + held[tool]!.face - mill.spindleFace.value); // of each axis from its 0
      for (const d of drawn) for (const axis of d.moves) d.group.position[axis] = carriedBy[axis] === 'spindle' ? pushed[axis] : -pushed[axis];
      AXES.forEach((axis, i) => {
        const bySpindle = carriedBy[axis] === 'spindle';
        toolSide.position[axis] = bySpindle ? tip[i]! : 0;
        tableSide.position[axis] = bySpindle ? 0 : -tip[i]!;
      });
      stages.forEach(({ about, group: g }, i) => g.quaternion.setFromAxisAngle(about, MathUtils.degToRad(angles[i]!)));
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
