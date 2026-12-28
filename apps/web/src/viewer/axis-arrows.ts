import type { Mill, Solid } from '@metal-made/catalog';
import { CanvasTexture, ConeGeometry, CylinderGeometry, Group, MathUtils, Mesh, MeshBasicMaterial, Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry, Vector3 } from 'three';
import text from '../config/text.json';
import settings from '../config/viewer.json';
import type { Axis } from './replay';

// millimetres on the mill
const LENGTH = 62;
const THICK = 2;
const HEAD = { radius: 6, length: 15 };
const LABEL = 26;
const GAP = 12;
const LABEL_PIXELS = 128;
const SWEEP = MathUtils.degToRad(100);
const BELOW = MathUtils.degToRad(25); // keeps the arrow of A clear of the one of B
const IN_FRONT = 10; // drawn after the mill, so a piece of it never hides an arrow

const UP = new Vector3(0, 1, 0);

function label(axis: Axis): Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LABEL_PIXELS;
  const pen = canvas.getContext('2d')!;
  const middle = LABEL_PIXELS / 2;
  pen.fillStyle = settings.axes[axis];
  pen.arc(middle, middle, middle - 2, 0, 2 * Math.PI);
  pen.fill();
  pen.fillStyle = '#fff';
  pen.font = `600 ${LABEL_PIXELS * 0.68}px Barlow, sans-serif`;
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text.viewer.axes[axis], middle, middle * 1.06);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false }));
  sprite.scale.setScalar(LABEL);
  sprite.renderOrder = IN_FRONT + 1;
  return sprite;
}

const paint = (axis: Axis) => new MeshBasicMaterial({ color: settings.axes[axis], depthTest: false, transparent: true });

function add(to: Group, mesh: Mesh): void {
  mesh.renderOrder = IN_FRONT;
  to.add(mesh);
}

/** An arrow from a point, along one of the axes. */
function straight(axis: Axis, from: Vector3, direction: Vector3): Group {
  const g = new Group();
  const m = paint(axis);
  add(g, new Mesh(new CylinderGeometry(THICK, THICK, LENGTH).translate(0, LENGTH / 2, 0), m));
  add(g, new Mesh(new ConeGeometry(HEAD.radius, HEAD.length).translate(0, LENGTH + HEAD.length / 2, 0), m));
  const name = label(axis);
  name.position.y = -LABEL / 2;
  g.add(name);
  g.quaternion.setFromUnitVectors(UP, direction);
  g.position.copy(from);
  return g;
}

/** A bent arrow around Z, that starts at an angle and goes the way a positive turn goes. */
function bent(axis: Axis, radius: number, start: number): Group {
  const g = new Group();
  const m = paint(axis);
  add(g, new Mesh(new TorusGeometry(radius, THICK, 8, 48, SWEEP), m));
  add(g, new Mesh(new ConeGeometry(HEAD.radius, HEAD.length).translate(0, HEAD.length / 2, 0).rotateZ(SWEEP).translate(Math.cos(SWEEP) * radius, Math.sin(SWEEP) * radius, 0), m));
  const name = label(axis);
  name.position.set(radius, -LABEL / 2, 0);
  g.add(name);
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

/**
 * One arrow per axis, to hang on the piece that the axis moves. B hangs on what carries the turning table,
 * so it stays in sight. Each points the way that piece goes when the number goes up.
 */
export function axisArrows(mill: Mill, table: number): Record<Axis, Group> {
  const { shapes, carriedBy } = mill;
  const spindle = bounds(shapes.spindle);
  const drive = bounds(shapes.drive);
  const carriage = bounds(shapes.carriage.length ? shapes.carriage : shapes.spindle);
  const platform = bounds(shapes.platform);
  const along = (axis: 'x' | 'y' | 'z') => {
    const v = new Vector3();
    v[axis] = carriedBy[axis] === 'spindle' ? 1 : -1;
    return v;
  };

  const a = new Group();
  a.position.x = platform.min.x - GAP;
  a.rotation.y = Math.PI / 2; // around X instead of Z
  a.add(bent('a', shapes.table.radius + 2 * GAP, Math.PI + BELOW));

  const b = new Group();
  b.position.y = table;
  b.rotation.x = -Math.PI / 2; // around Y instead of Z
  b.add(bent('b', shapes.table.radius + GAP, Math.PI));

  return {
    x: straight('x', new Vector3(carriage.min.x, carriage.min.y - GAP, carriage.min.z), along('x')),
    y: straight('y', new Vector3(drive.min.x - GAP, drive.max.y, drive.max.z + GAP), along('y')),
    z: straight('z', new Vector3(0, spindle.max.y + GAP, spindle.min.z), along('z')),
    a,
    b,
  };
}
