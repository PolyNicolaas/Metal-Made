import type { Mill, Solid } from '@metal-made/catalog';
import { CanvasTexture, ConeGeometry, CylinderGeometry, Group, MathUtils, Matrix4, Mesh, MeshBasicMaterial, Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry, Vector3 } from 'three';
import settings from '../config/viewer.json';

const AXES = ['x', 'y', 'z'] as const;
// millimetres on the mill
const LENGTH = 62;
const THICK = 2;
const HEAD = { radius: 6, length: 15 };
const LABEL = 26;
const GAP = 12;
const LABEL_PIXELS = 128;
const SWEEP = MathUtils.degToRad(100);
const BESIDE_NORMAL = 0.7; // how closely an axis must follow the table's own up to count as spinning the table
const IN_FRONT = 10; // drawn after the mill, so a piece of it never hides an arrow

interface Name {
  letter: string;
  colour: string;
}

const UP = new Vector3(0, 1, 0);

function label({ letter, colour }: Name): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LABEL_PIXELS;
  const pen = canvas.getContext('2d')!;
  const middle = LABEL_PIXELS / 2;
  pen.fillStyle = colour;
  pen.arc(middle, middle, middle - 2, 0, 2 * Math.PI);
  pen.fill();
  pen.fillStyle = '#fff';
  pen.font = `600 ${LABEL_PIXELS * 0.68}px Barlow, sans-serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(letter, middle, middle * 1.06);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false }));
  sprite.scale.setScalar(LABEL);
  sprite.renderOrder = IN_FRONT + 1;
  return sprite;
}

const paint = ({ colour }: Name) => new MeshBasicMaterial({ color: colour, depthTest: false, transparent: true });

function add(to: Group, mesh: Mesh): void {
  mesh.renderOrder = IN_FRONT;
  to.add(mesh);
}

/** An arrow from a point, along one of the axes. */
function straight(name: Name, from: Vector3, direction: Vector3): Group {
  const g = new Group();
  const m = paint(name);
  add(g, new Mesh(new CylinderGeometry(THICK, THICK, LENGTH).translate(0, LENGTH / 2, 0), m));
  add(g, new Mesh(new ConeGeometry(HEAD.radius, HEAD.length).translate(0, LENGTH + HEAD.length / 2, 0), m));
  const sign = label(name);
  sign.position.y = -LABEL / 2;
  g.add(sign);
  g.quaternion.setFromUnitVectors(UP, direction);
  g.position.copy(from);
  return g;
}

/** A bent arrow around Z, that starts at an angle and goes the way a positive turn goes. */
function bent(name: Name, radius: number, start: number): Group {
  const g = new Group();
  const m = paint(name);
  add(g, new Mesh(new TorusGeometry(radius, THICK, 8, 48, SWEEP), m));
  add(g, new Mesh(new ConeGeometry(HEAD.radius, HEAD.length).translate(0, HEAD.length / 2, 0).rotateZ(SWEEP).translate(Math.cos(SWEEP) * radius, Math.sin(SWEEP) * radius, 0), m));
  const sign = label(name);
  sign.position.set(radius, -LABEL / 2, 0);
  g.add(sign);
  g.rotation.z = start;
  return g;
}

function bounds(solids: Solid[]): { min: Vector3; max: Vector3 } {
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = min.clone().negate();
  for (const s of solids) {
    if (s.shape === 'box') {
      min.min(new Vector3(...s.min));
      max.max(new Vector3(...s.max));
      continue;
    }
    const low = new Vector3(-s.radius, -s.radius, -s.radius);
    const high = low.clone().negate();
    low[s.axis] = s.from;
    high[s.axis] = s.to;
    min.min(low);
    max.max(high);
  }
  return { min, max };
}

/** The side of a box that a direction leads to, a little outside it. */
const beside = ({ min, max }: { min: number; max: number }, way: number) => (way < 0 ? min - GAP : max + GAP);

/**
 * One arrow per axis. The straight ones hang on the spindle (measured from its face) or on the table's side,
 * the others on what carries their axis, so they stay in sight. Each points the way its piece goes when the number goes up.
 */
export function axisArrows(mill: Mill, table: number): { straight: Group[]; turning: Group[] } {
  const { shapes, carriedBy, turning, lies, view } = mill;
  const from = new Vector3(...view.from);
  const up = new Vector3(...view.up);
  const spindle = bounds(shapes.spindle);
  const tableUp = new Vector3(...lies.z).normalize();
  const ownTable = bounds([shapes.table]);
  const radius = Math.max(ownTable.max.x, ownTable.max.y);
  const still = shapes.tableSide?.solids.length ? shapes.tableSide.solids : (turning.find((t) => t.shapes.length)?.shapes ?? []);
  const tableSide = still.length ? bounds(still) : { min: new Vector3(-radius, -radius, table), max: new Vector3(radius, radius, table) };

  const straightArrows = AXES.map((axis, i) => {
    const bySpindle = carriedBy[axis] === 'spindle';
    const box = bySpindle ? spindle : tableSide;
    const way = new Vector3();
    way[axis] = bySpindle ? 1 : -1;
    const start = new Vector3();
    for (const other of AXES) {
      const [min, max] = [box.min[other], box.max[other]];
      if (other === axis) start[other] = (min + max) / 2 - (way[axis] * LENGTH) / 2;
      // near the part, and below the arrow along the spindle
      else if (bySpindle && other === 'z') start.z = min;
      else start[other] = beside({ min, max }, bySpindle && axis !== 'z' && up[other] !== 0 ? -up[other] : from[other]);
    }
    if (bySpindle && axis === 'z') start.z = spindle.min.z;
    return straight({ letter: axis.toUpperCase(), colour: settings.axes.straight[i]! }, start, way);
  });

  const turningArrows = turning.map(({ letter, about, shapes: own }, i) => {
    const line = new Vector3(...about).normalize();
    const spins = Math.abs(line.dot(tableUp)) > BESIDE_NORMAL;
    // one that spins the table lies around it, open to the viewer. One that tips it stands beside it, under the part
    const middle = (spins ? from.clone() : tableUp.clone().negate()).projectOnPlane(line).normalize();
    const g = new Group();
    g.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(middle, line.clone().cross(middle), line));
    if (spins) g.position.copy(tableUp).multiplyScalar(table);
    else {
      const box = own.length ? bounds(own) : { min: new Vector3(-radius, -radius, -radius), max: new Vector3(radius, radius, radius) };
      const side = new Vector3();
      for (const axis of AXES) side[axis] = beside({ min: box.min[axis], max: box.max[axis] }, from[axis]);
      g.position.copy(line).multiplyScalar(side.dot(line));
    }
    g.add(bent({ letter, colour: settings.axes.turning[i % settings.axes.turning.length]! }, radius + (spins ? 1 : 2) * GAP, -SWEEP / 2));
    return g;
  });
  return { straight: straightArrows, turning: turningArrows };
}
