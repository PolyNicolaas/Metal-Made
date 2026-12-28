import type { Comparison } from '@metal-made/simulator';
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshStandardMaterial } from 'three';
import settings from '../config/viewer.json';

const scale = settings.difference.map(({ at, colour }) => ({ at, colour: new Color(colour) }));
const held = new Color(settings.colours.blank);

/** The colour for how far a spot stands outside the design. What is still in the vise keeps the blank's colour. */
export function colourOf(off: number): Color {
  if (Number.isNaN(off)) return held;
  const next = scale.findIndex(({ at }) => at > off);
  if (next === 0) return scale[0]!.colour;
  if (next < 0) return scale.at(-1)!.colour;
  const [from, to] = [scale[next - 1]!, scale[next]!];
  return from.colour.clone().lerp(to.colour, (off - from.at) / (to.at - from.at));
}

/** The blank as the program leaves it, coloured by its difference from the design. */
export function finishedPart({ mesh, off }: Comparison): Mesh {
  const colours = new Float32Array(off.length * 3);
  off.forEach((v, i) => colourOf(v).toArray(colours, i * 3));
  const geometry = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(mesh.positions, 3))
    .setAttribute('color', new BufferAttribute(colours, 3))
    .setIndex(new BufferAttribute(mesh.indices, 1));
  geometry.computeVertexNormals();
  return new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }));
}
