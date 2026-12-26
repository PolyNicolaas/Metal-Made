import type { Part } from '@metal-made/import';
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Sphere,
  Vector3,
  WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import settings from '../config/import.json';

const VIEW_ANGLE = 35;
const MARGIN = 1.15;
/** From the front, right and above. Z points up, as in the design. */
const VIEW_FROM = new Vector3(0.9, -1.4, 1).normalize();

export interface PartScene {
  show(part: Part | null): void;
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
    color: 0xd9dce3,
    metalness: 0.1,
    roughness: 0.65,
    polygonOffset: true, // keeps the edge lines in front of the faces
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  const line = new LineBasicMaterial({ color: 0x1b1d2b });
  const controls = new OrbitControls(camera, renderer.domElement);
  const around = new Sphere(new Vector3(), 1);
  let model = new Group();

  let waiting = 0;
  const redraw = () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0;
      renderer.render(scene, camera);
    });
  };
  controls.addEventListener('change', redraw);

  const frame = () => {
    const vertical = (camera.fov * Math.PI) / 360;
    const angle = Math.min(vertical, Math.atan(Math.tan(vertical) * camera.aspect));
    const distance = (around.radius / Math.sin(angle)) * MARGIN;
    camera.near = distance / 100;
    camera.far = distance * 20;
    camera.position.copy(around.center).addScaledVector(VIEW_FROM, distance);
    camera.updateProjectionMatrix();
    controls.target.copy(around.center);
    controls.update();
    redraw();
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
    for (const child of model.children) if (child instanceof Mesh || child instanceof LineSegments) child.geometry.dispose();
    model = new Group();
  };

  return {
    show(part) {
      clear();
      for (const { triangles } of part?.bodies ?? []) {
        const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(triangles, 3));
        geometry.computeVertexNormals();
        model.add(new Mesh(geometry, surface), new LineSegments(new EdgesGeometry(geometry, settings.edgeAngle), line));
      }
      scene.add(model);
      if (!part) return redraw();
      new Box3().setFromObject(model).getBoundingSphere(around);
      frame();
    },
    close() {
      cancelAnimationFrame(waiting);
      resize.disconnect();
      controls.dispose();
      clear();
      surface.dispose();
      line.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
