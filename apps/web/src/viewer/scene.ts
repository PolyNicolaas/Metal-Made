import { apply, inverse, type Plan } from '@metal-made/toolpath';
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Points,
  PointsMaterial,
  Raycaster,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import timing from '../config/simulate.json';
import settings from '../config/viewer.json';
import type { SimulatedProgram } from '../job/plan-worker';
import { buildMachine, type Look } from './machine';
import { momentAt, Replay } from './replay';

const VIEW_ANGLE = settings.camera.angle;
const MARGIN = settings.camera.margin;
/** From the front, right and above. Z points up, as in the design. */
const VIEW_FROM = new Vector3(...(settings.camera.from as [number, number, number])).normalize();

/** What to draw. With a plan, the part stands in its blank with the toolpath around it. */
export interface Shown {
  bodies: Float32Array[];
  /** Which part this is. The person's view stays when the same one is only turned. */
  of?: object;
  /** Draws a floor under the part, so that it shows which way is down. */
  floor?: boolean;
  /** Places that the cut will miss, and how far to move them to where the part stands. */
  marks?: { spots: Record<'tight' | 'hidden', { points: Float32Array }>; shift: number[] };
  plan?: Pick<Plan, 'stock' | 'bar' | 'post'> & { sides: Pick<Plan['sides'][number], 'side' | 'path'>[] };
}

/** The toolpath as pairs of points, seen from the table instead of the machine. */
function pathLines(sides: NonNullable<Shown['plan']>['sides']) {
  const lines: Record<'cut' | 'rapid', number[]> = { cut: [], rapid: [] };
  for (const { side, path } of sides) {
    const back = inverse(side.pose);
    let last: readonly number[] | null = null;
    for (const m of path) {
      if (m.kind === 'stage') continue;
      const at = apply(back, m.x, m.y, m.z);
      if (last) lines[m.kind === 'rapid' ? 'rapid' : 'cut'].push(...last, ...at);
      last = at;
    }
  }
  return lines;
}

/** Lines every so many millimetres, that reach past a part on all sides. */
function floorUnder({ min, max }: Box3, every: number): number[] {
  const [x0, y0] = [min.x, min.y].map((v) => (Math.floor(v / every) - 1) * every) as [number, number];
  const [x1, y1] = [max.x, max.y].map((v) => (Math.ceil(v / every) + 1) * every) as [number, number];
  const out: number[] = [];
  for (let x = x0; x <= x1; x += every) out.push(x, y0, min.z, x, y1, min.z);
  for (let y = y0; y <= y1; y += every) out.push(x0, y, min.z, x1, y, min.z);
  return out;
}

export interface PartScene {
  show(shown: Shown | null): void;
  /** Puts a simulated job on the screen in place of the part. Null brings the part back. */
  setJob(job: SimulatedProgram | null): void;
  /** Whether the toolpath shows around the part. */
  showPath(on: boolean): void;
  /** Whether a job shows on the whole mill, close up or finished. */
  lookAt(look: Look): void;
  /** Moves that job to a moment, in seconds. */
  playTo(time: number): void;
  /** The face of the part at a place on the screen, if there is one. */
  faceAt(x: number, y: number): { body: Float32Array; triangle: number } | null;
  close(): void;
}

/** Draws a part and lets the person turn it. It redraws only when something changed. */
export function createScene(host: HTMLElement): PartScene {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  host.append(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(VIEW_ANGLE);
  camera.up.set(0, 0, 1);
  const light = new DirectionalLight(0xffffff, 2.2);
  light.position.set(1, 2, 3);
  camera.add(light); // the light comes from behind the viewer
  scene.add(camera, new HemisphereLight(0xffffff, 0x8088c0, 1.4));

  const surface = new MeshStandardMaterial({
    color: settings.colours.part,
    metalness: 0.1,
    roughness: 0.65,
    polygonOffset: true, // keeps the edge lines in front of the faces
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const line = new LineBasicMaterial({ color: settings.colours.edge });
  const floorLine = new LineBasicMaterial({ color: settings.colours.stock, transparent: true, opacity: settings.floorOpacity });
  const stockLine = new LineBasicMaterial({ color: settings.colours.stock });
  // see-through, so that the part shows where the lines are not many
  const faint = (kind: 'cut' | 'rapid') => new LineBasicMaterial({ color: settings.colours[kind], transparent: true, opacity: settings.pathOpacity[kind], depthWrite: false });
  const pathLine = { cut: faint('cut'), rapid: faint('rapid') };
  const spot = (color: string) => new PointsMaterial({ color, size: settings.markSize, sizeAttenuation: false, depthTest: false });
  const mark = { tight: spot(settings.colours.tight), hidden: spot(settings.colours.hidden) };
  const controls = new OrbitControls(camera, renderer.domElement);
  const around = new Sphere(new Vector3(), 1);
  let model = new Group();
  let bodies: { mesh: Mesh; triangles: Float32Array }[] = [];
  let shownPart: object | undefined;

  let playing: { job: SimulatedProgram; machine: ReturnType<typeof buildMachine>; replay: Replay } | null = null;
  let blankTimer: ReturnType<typeof setTimeout> | undefined;
  let now = 0;
  let look: Look = 'part';
  let framed: Look = 'part';
  const views = new Map<Look, { from: Vector3; to: Vector3 }>(); // how the person left each view

  let waiting = 0;
  const redraw = () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0;
      renderer.render(scene, camera);
    });
  };
  controls.addEventListener('change', redraw);

  const frame = (sphere = around, from = VIEW_FROM) => {
    const vertical = (camera.fov * Math.PI) / 360;
    const angle = Math.min(vertical, Math.atan(Math.tan(vertical) * camera.aspect));
    const distance = (sphere.radius / Math.sin(angle)) * MARGIN;
    camera.near = distance / 100;
    camera.far = distance * 20;
    camera.position.copy(sphere.center).addScaledVector(from, distance);
    camera.updateProjectionMatrix();
    controls.target.copy(sphere.center);
    controls.update();
    redraw();
  };

  /** Turns the camera to the mill or to the part, and back to how the person left it. */
  const aim = () => {
    const next = playing ? look : 'part';
    if (next === framed) return;
    views.set(framed, { from: camera.position.clone(), to: controls.target.clone() });
    framed = next;
    if (playing && next === 'mill') frame(playing.machine.middle().getBoundingSphere(new Sphere()), playing.machine.from);
    else frame();
    const left = views.get(next);
    if (!left) return;
    camera.position.copy(left.from);
    controls.target.copy(left.to);
    controls.update();
  };

  const fitToHost = () => {
    const { clientWidth: width, clientHeight: height } = host;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    redraw();
  };
  fitToHost();
  const resize = new ResizeObserver(fitToHost);
  resize.observe(host);

  const clear = () => {
    scene.remove(model);
    for (const child of model.children) if (child instanceof Mesh || child instanceof LineSegments || child instanceof Points) child.geometry.dispose();
    model = new Group();
    bodies = [];
  };

  const stopJob = () => {
    clearTimeout(blankTimer);
    blankTimer = undefined;
    if (!playing) return;
    scene.remove(playing.machine.group);
    playing.machine.close();
    playing = null;
  };

  return {
    setJob(job) {
      stopJob();
      model.visible = !job;
      if (job) {
        playing = { job, machine: buildMachine(job), replay: new Replay(job) };
        scene.add(playing.machine.group);
        playing.machine.moveTo(momentAt(job.result, 0));
        playing.machine.lookAt(look);
      }
      aim();
      redraw();
    },
    showPath(on) {
      for (const m of Object.values(pathLine)) m.visible = on;
      redraw();
    },
    lookAt(next) {
      look = next;
      playing?.machine.lookAt(look);
      aim();
      redraw();
    },
    playTo(time) {
      if (!playing) return;
      now = time;
      playing.machine.moveTo(momentAt(playing.job.result, time));
      // the blank takes longer to work out than the tool, so it follows a few times a second
      blankTimer ??= setTimeout(() => {
        blankTimer = undefined;
        playing?.machine.setBlank(playing.replay.stock(now));
        redraw();
      }, timing.redrawStockEvery);
      redraw();
    },
    show(shown) {
      clear();
      for (const triangles of shown?.bodies ?? []) {
        const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(triangles, 3));
        geometry.computeVertexNormals();
        const mesh = new Mesh(geometry, surface);
        bodies.push({ mesh, triangles });
        model.add(mesh, new LineSegments(new EdgesGeometry(geometry, settings.edgeAngle), line));
      }
      const before = around.clone();
      if (shown?.plan) {
        const { stock, bar, post } = shown.plan;
        for (const { box, round } of [{ box: stock, round: bar }, ...(post ? [post] : [])]) {
          const [x0, y0, z0, x1, y1, z1] = box;
          const [w, d, h] = [x1 - x0, y1 - y0, z1 - z0];
          const block = (round ? new CylinderGeometry(w / 2, w / 2, h, 48).rotateX(Math.PI / 2) : new BoxGeometry(w, d, h)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
          model.add(new LineSegments(new EdgesGeometry(block, settings.edgeAngle), stockLine));
          block.dispose();
        }
      }
      model.visible = !playing;
      scene.add(model);
      const bounds = new Box3().setFromObject(model);
      if (shown) bounds.getBoundingSphere(around);
      if (shown?.floor) model.add(new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(floorUnder(bounds, settings.floorEvery), 3)), floorLine));
      if (shown?.plan)
        for (const [kind, points] of Object.entries(pathLines(shown.plan.sides)))
          model.add(new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3)), pathLine[kind as 'cut' | 'rapid']));
      for (const [kind, { points }] of Object.entries(shown?.marks ? { tight: shown.marks.spots.tight, hidden: shown.marks.spots.hidden } : {})) {
        const [x, y, z] = shown!.marks!.shift as [number, number, number];
        model.add(new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(points.slice(), 3)).translate(x, y, z), mark[kind as 'tight' | 'hidden']));
      }
      // a small change to the job must not turn the view back
      if (shown && !before.equals(around)) {
        views.delete('part');
        views.delete('finished');
        const from = shown.of && shown.of === shownPart ? camera.position.clone().sub(controls.target).normalize() : VIEW_FROM;
        if (framed !== 'mill') frame(around, from);
      }
      shownPart = shown?.of;
      redraw();
    },
    faceAt(x, y) {
      const { left, top, width, height } = renderer.domElement.getBoundingClientRect();
      const ray = new Raycaster();
      ray.setFromCamera(new Vector2(((x - left) / width) * 2 - 1, 1 - ((y - top) / height) * 2), camera);
      const [hit] = ray.intersectObjects(bodies.map((b) => b.mesh), false);
      const body = bodies.find((b) => b.mesh === hit?.object);
      return body && hit?.faceIndex != null ? { body: body.triangles, triangle: hit.faceIndex } : null;
    },
    close() {
      cancelAnimationFrame(waiting);
      resize.disconnect();
      controls.dispose();
      stopJob();
      clear();
      surface.dispose();
      for (const m of [line, stockLine, floorLine, ...Object.values(pathLine), ...Object.values(mark)]) m.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
