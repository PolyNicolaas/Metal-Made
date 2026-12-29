import { strFromU8 } from 'fflate';
import { gapIn } from './gaps';
import { ImportError, type Part } from './part';
import { readStep, type StepReader } from './step';
import { readStl } from './stl';
import { read3mf } from './threemf';

export * from './part';
export type { StepMesh, StepReader } from './step';

export interface ImportOptions {
  stepReader: StepReader;
  /** More than this would make every later step slow. */
  maxTriangles: number;
}

/** Goes by what is in the file, and uses the name only to turn away formats it knows it cannot read. */
export async function importPart(fileName: string, bytes: Uint8Array, options: ImportOptions): Promise<Part> {
  const start = strFromU8(bytes.subarray(0, 256));
  let part: Part;
  if (start.startsWith('PK')) part = read3mf(bytes);
  else if (/^\s*ISO-10303-21\b/.test(start)) part = await readStep(bytes, options.stepReader);
  else if (/\.stl$/i.test(fileName)) part = readStl(bytes);
  else throw new ImportError(/\.(3mf|step|stp)$/i.test(fileName) ? 'damaged' : 'unsupported');

  const triangles = part.bodies.reduce((n, b) => n + b.triangles.length / 9, 0);
  if (triangles > options.maxTriangles) throw new ImportError('too-detailed');
  // some STEP readers leave out a face they can't handle, and the app would then cut another shape than the design
  const gap = gapIn(part);
  if (gap) throw new ImportError('open', gap.height);
  return part;
}
