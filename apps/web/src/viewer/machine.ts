import type { Solid } from '@metal-made/catalog';
import type { StockMesh } from '@metal-made/simulator';
import type { Matrix, Point } from '@metal-made/toolpath';
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial } from 'three';
import settings from '../config/viewer.json';
import type { SimulatedJob } from '../job/plan-worker';

const SIDES = 40;
const SEE_THROUGH = 0.45;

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

/** The blank, vise and table, and the tool that moves over them. */
export function buildMachine({ input }: SimulatedJob) {
  const { tools, mill, vise, table } = input;
  const { colours } = settings;
  const group = new Group();
  const moving = new Group();
  moving.matrixAutoUpdate = false;
  const material = (color: string, clear = false) =>
    new MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, ...(clear && { transparent: true, opacity: SEE_THROUGH, depthWrite: false }) });
  const add = (to: Group, solid: Solid, m: MeshStandardMaterial) => to.add(new Mesh(geometryOf(solid), m));
  const upright = (radius: number, from: number, to: number): Solid => ({ shape: 'cylinder', axis: 'z', radius, from, to });

  const body = material(colours.holder, true);
  const steel = material(colours.tool);
  const spindle = new Group();
  for (const s of mill.shapes.spindle) add(spindle, s, body);
  moving.add(spindle);
  // every tool is there, but only the one in the spindle shows
  const held = tools.map((tool) => {
    const face = tool.stickOut + tool.holder.length;
    const cutter = Math.min(tool.cuttingLength, tool.stickOut);
    const each = new Group();
    add(each, upright(tool.diameter / 2, 0, cutter), steel);
    if (cutter < tool.stickOut) add(each, upright(tool.shankDiameter / 2, cutter, tool.stickOut), steel);
    add(each, upright(tool.holder.radius, tool.stickOut, face), body);
    moving.add(each);
    return { each, face };
  });

  const [x0, y0, z0, x1, y1, z1] = vise.box;
  add(group, { shape: 'box', min: [x0, y0, z0], max: [x1, y1, z1] }, material(colours.vise, true));
  add(group, upright(mill.shapes.table.radius, table - mill.shapes.table.thickness, table), material(colours.table));
  const blank = new Mesh(new BufferGeometry(), new MeshStandardMaterial({ color: colours.blank, roughness: 0.8, flatShading: true }));
  group.add(blank, moving);

  return {
    group,
    moveTool(tip: Point, m: Matrix, tool: number) {
      held.forEach(({ each }, i) => (each.visible = i === tool));
      spindle.position.z = held[tool]!.face;
      moving.matrix.copy(new Matrix4().set(m[0], m[1], m[2], tip[0], m[3], m[4], m[5], tip[1], m[6], m[7], m[8], tip[2], 0, 0, 0, 1));
      moving.matrixWorldNeedsUpdate = true;
    },
    setBlank({ positions, indices }: StockMesh) {
      blank.geometry.dispose();
      blank.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(positions, 3)).setIndex(new BufferAttribute(indices, 1));
      blank.geometry.computeVertexNormals();
    },
    close() {
      group.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        (o.geometry as BufferGeometry).dispose();
        (o.material as MeshStandardMaterial).dispose();
      });
    },
  };
}
