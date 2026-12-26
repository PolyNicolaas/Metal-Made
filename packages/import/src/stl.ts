import { strFromU8 } from 'fflate';
import { ImportError, type Part } from './part';

const HEADER = 84;
const RECORD = 50;
const NORMAL = 12;
/** Some programs add a little data after the last triangle. */
const SPARE = 512;

export function readStl(bytes: Uint8Array): Part {
  const triangles = readBinary(bytes) ?? readText(bytes);
  if (!triangles.every(Number.isFinite)) throw new ImportError('damaged');
  if (!triangles.length) throw new ImportError('empty');
  return { bodies: [{ name: '', triangles }], unitsKnown: false };
}

/** Null when the length does not match a binary file. A text file can start with the same bytes. */
function readBinary(bytes: Uint8Array): Float32Array | null {
  if (bytes.byteLength < HEADER) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = view.getUint32(HEADER - 4, true);
  const end = HEADER + count * RECORD;
  if (end > bytes.byteLength || end < bytes.byteLength - SPARE) return null;
  const out = new Float32Array(count * 9);
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 9; k++) out[t * 9 + k] = view.getFloat32(HEADER + t * RECORD + NORMAL + k * 4, true);
  return out;
}

function readText(bytes: Uint8Array): Float32Array {
  const text = strFromU8(bytes);
  if (!/^\s*solid\b/.test(text)) throw new ImportError('damaged');
  const out: number[] = [];
  for (const m of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) out.push(Number(m[1]), Number(m[2]), Number(m[3]));
  if (out.length % 9) throw new ImportError('damaged');
  return Float32Array.from(out);
}
