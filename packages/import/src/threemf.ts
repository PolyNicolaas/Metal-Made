import { strFromU8, unzipSync } from 'fflate';
import { ImportError, MM_PER_UNIT, type Body, type LengthUnit, type Part } from './part';
import rules from './rules.json';

/** 3 x 3 turn and scale, then a shift. 3MF multiplies from the left: p' = p * M. */
type Transform = readonly number[];
const SAME: Transform = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const MAX_DEPTH = rules.threemf.maxDepth;

interface Placed {
  key: string;
  transform: Transform;
}
interface Shape {
  name: string;
  vertices: number[];
  corners: number[];
  parts: Placed[];
}

const tag = (name: string) => `(?:\\w+:)?${name}\\b`;
const opening = (name: string) => new RegExp(`<${tag(name)}([^>]*)>`, 'g');
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function attribute(attributes: string, name: string): string | null {
  const found = new RegExp(`(?:^|[\\s:])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  if (!found) return null;
  return (found[1] ?? found[2] ?? '').replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]!);
}
const numberOf = (attributes: string, name: string) => Number(attribute(attributes, name) ?? NaN);

function transformOf(attributes: string, unit: number): Transform {
  const text = attribute(attributes, 'transform');
  if (text === null) return SAME;
  const m = text.trim().split(/\s+/).map(Number);
  if (m.length !== 12 || !m.every(Number.isFinite)) throw new ImportError('damaged');
  return m.map((v, i) => (i < 9 ? v : v * unit));
}

/** First a, then b. */
function chain(a: Transform, b: Transform): Transform {
  const out: number[] = [];
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 3; col++) {
      let sum = row === 3 ? b[9 + col]! : 0;
      for (let k = 0; k < 3; k++) sum += a[row * 3 + k]! * b[k * 3 + col]!;
      out.push(sum);
    }
  return out;
}
const mirrors = (m: Transform) =>
  m[0]! * (m[4]! * m[8]! - m[5]! * m[7]!) - m[1]! * (m[3]! * m[8]! - m[5]! * m[6]!) + m[2]! * (m[3]! * m[7]! - m[4]! * m[6]!) < 0;

export function read3mf(bytes: Uint8Array): Part {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /\.model$/i.test(f.name) });
  } catch {
    throw new ImportError('damaged');
  }
  const names = Object.keys(files);
  const main = names.find((n) => /3dmodel\.model$/i.test(n)) ?? names[0];
  if (!main) throw new ImportError('damaged');

  const shapes = new Map<string, Shape>();
  const items: Placed[] = [];
  for (const [file, data] of Object.entries(files)) {
    const xml = strFromU8(data);
    const model = opening('model').exec(xml)?.[1] ?? '';
    const unit = MM_PER_UNIT[(attribute(model, 'unit') ?? 'millimeter') as LengthUnit];
    if (!unit) throw new ImportError('damaged');
    const placed = (attributes: string): Placed => ({
      key: `${attribute(attributes, 'path') ?? `/${file}`}#${attribute(attributes, 'objectid')}`,
      transform: transformOf(attributes, unit),
    });

    for (const [, attributes = '', content = ''] of xml.matchAll(new RegExp(`<${tag('object')}([^>]*)>([\\s\\S]*?)</${tag('object')}>`, 'g')))
      shapes.set(`/${file}#${attribute(attributes, 'id')}`, {
        name: attribute(attributes, 'name') ?? '',
        vertices: [...content.matchAll(opening('vertex'))].flatMap(([, a = '']) => ['x', 'y', 'z'].map((k) => numberOf(a, k) * unit)),
        corners: [...content.matchAll(opening('triangle'))].flatMap(([, a = '']) => ['v1', 'v2', 'v3'].map((k) => numberOf(a, k))),
        parts: [...content.matchAll(opening('component'))].map(([, a = '']) => placed(a)),
      });
    if (file === main) items.push(...[...xml.matchAll(opening('item'))].map(([, a = '']) => placed(a)));
  }

  const bodies: Body[] = [];
  const add = ({ key, transform }: Placed, outer: Transform, depth: number, outerName: string) => {
    const shape = shapes.get(key);
    if (!shape || depth > MAX_DEPTH) throw new ImportError('damaged');
    const m = chain(transform, outer);
    const name = shape.name || outerName;
    if (shape.corners.length) {
      const triangles = new Float32Array(shape.corners.length * 3);
      // a mirrored body would come out inside out, so its corners are taken in the other order
      const order = mirrors(m) ? [0, 2, 1] : [0, 1, 2];
      for (let i = 0; i < shape.corners.length; i++) {
        const v = shape.corners[i - (i % 3) + order[i % 3]!]! * 3;
        const [x = NaN, y = NaN, z = NaN] = [shape.vertices[v], shape.vertices[v + 1], shape.vertices[v + 2]];
        for (let k = 0; k < 3; k++) triangles[i * 3 + k] = x * m[k]! + y * m[3 + k]! + z * m[6 + k]! + m[9 + k]!;
      }
      if (!triangles.every(Number.isFinite)) throw new ImportError('damaged');
      bodies.push({ name, triangles });
    }
    for (const part of shape.parts) add(part, m, depth + 1, name);
  };
  for (const item of items) add(item, SAME, 0, '');
  if (!bodies.length) throw new ImportError('empty');
  return { bodies, unitsKnown: true };
}
