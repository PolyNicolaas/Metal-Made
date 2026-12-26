import { ImportError, type Part } from './part';

/** One body from a STEP reader: corner positions in millimetres, and which corners make each triangle. */
export interface StepMesh {
  name: string;
  positions: ArrayLike<number>;
  indices: ArrayLike<number>;
}

/** Reading STEP takes a large library, so each app brings its own. Null means the file could not be read. */
export type StepReader = (bytes: Uint8Array) => Promise<StepMesh[] | null>;

export async function readStep(bytes: Uint8Array, reader: StepReader): Promise<Part> {
  const meshes = await reader(bytes);
  if (!meshes) throw new ImportError('damaged');
  const bodies = meshes
    .filter((m) => m.indices.length > 0)
    .map(({ name, positions, indices }) => {
      const triangles = new Float32Array(indices.length * 3);
      for (let i = 0; i < indices.length; i++) for (let k = 0; k < 3; k++) triangles[i * 3 + k] = positions[indices[i]! * 3 + k] ?? NaN;
      if (!triangles.every(Number.isFinite)) throw new ImportError('damaged');
      return { name, triangles };
    });
  if (!bodies.length) throw new ImportError('empty');
  return { bodies, unitsKnown: true };
}
