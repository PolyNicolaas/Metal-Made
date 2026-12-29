import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { boxOf, ImportError, importPart, inUnit, sizeOf, volumeOf, type StepReader, type Triangles } from './index';

// a 10 x 20 x 30 block
const corners = [0, 1].flatMap((z) => [0, 1].flatMap((y) => [0, 1].map((x) => [x * 10, y * 20, z * 30])));
const faces = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
const noStep: StepReader = async () => null;
const open = (name: string, bytes: Uint8Array, stepReader = noStep, maxTriangles = 1000) => importPart(name, bytes, { stepReader, maxTriangles });
const sizes = async (part: ReturnType<typeof open>) => sizeOf(boxOf(await part)).map((v) => +v.toFixed(3));
const problem = (part: Promise<unknown>) =>
  part.then(
    () => 'none',
    (e) => (e instanceof ImportError ? e.problem : `other: ${e}`),
  );
it('works out the volume, also of a part far from the middle or in another unit', async () => {
  const part = await open('a.stl', strToU8(textStl));
  expect(volumeOf(part)).toBeCloseTo(6000);
  expect(volumeOf(inUnit(part, 'centimeter'))).toBeCloseTo(6e6);
  const away = { ...part, bodies: part.bodies.map((b) => ({ ...b, triangles: b.triangles.map((v) => v + 500) })) };
  expect(volumeOf({ ...part, bodies: [...part.bodies, ...away.bodies] })).toBeCloseTo(12000);
});

/** Positive when the faces point outwards. */
const volume = (t: Triangles) => {
  let sum = 0;
  for (let i = 0; i < t.length; i += 9) {
    const [a, b, c, d, e, f, g, h, k] = t.subarray(i, i + 9) as unknown as [number, number, number, number, number, number, number, number, number];
    sum += a * (e * k - f * h) - b * (d * k - f * g) + c * (d * h - e * g);
  }
  return sum / 6;
};

const textStl = `solid block\n${faces.map((f) => `facet normal 0 0 0\nouter loop\n${f.map((c) => `vertex ${corners[c]!.join(' ')}`).join('\n')}\nendloop\nendfacet`).join('\n')}\nendsolid`;
function binaryStl(header = '') {
  const bytes = new Uint8Array(84 + faces.length * 50);
  bytes.set(strToU8(header));
  const view = new DataView(bytes.buffer);
  view.setUint32(80, faces.length, true);
  faces.forEach((f, i) => f.forEach((c, j) => corners[c]!.forEach((v, k) => view.setFloat32(84 + i * 50 + 12 + (j * 3 + k) * 4, v, true))));
  return bytes;
}
const mesh = `<mesh><vertices>${corners.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices><triangles>${faces.map((f) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join('')}</triangles></mesh>`;
const model = (unit: string, objects: string, items: string) => `<?xml version="1.0"?><model unit="${unit}" xmlns="x"><resources>${objects}</resources><build>${items}</build></model>`;
const threeMf = (files: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(files).map(([n, s]) => [n, strToU8(s)])));
const simple3mf = (unit: string, item = '<item objectid="1"/>') => threeMf({ '3D/3dmodel.model': model(unit, `<object id="1" name="A &amp; B">${mesh}</object>`, item) });

describe('STL', () => {
  it.each([
    ['text', strToU8(textStl)],
    ['binary', binaryStl()],
    ['binary that starts like text', binaryStl('solid block')],
  ])('reads %s', async (_, bytes) => {
    const part = await open('block.STL', bytes);
    expect(part.unitsKnown).toBe(false);
    expect(volume(part.bodies[0]!.triangles)).toBeCloseTo(6000);
    expect(await sizes(open('block.stl', bytes))).toEqual([10, 20, 30]);
  });
  it('can be read in another unit', async () => {
    expect(sizeOf(boxOf(inUnit(await open('b.stl', binaryStl()), 'inch')))[0]).toBeCloseTo(254, 3);
  });
  it('reads a file that starts partway into its memory', async () => {
    const whole = new Uint8Array(binaryStl().length + 3);
    whole.set(binaryStl(), 3);
    expect(await sizes(open('b.stl', whole.subarray(3)))).toEqual([10, 20, 30]);
  });
});

describe('3MF', () => {
  it('keeps the units and name in the file', async () => {
    const part = await open('b.3mf', simple3mf('inch'));
    expect(part.unitsKnown).toBe(true);
    expect(part.bodies[0]!.name).toBe('A & B');
    expect(await sizes(open('b.3mf', simple3mf('centimeter')))).toEqual([100, 200, 300]);
  });
  it('turns and moves a body as the file says', async () => {
    const turned = simple3mf('millimeter', '<item objectid="1" transform="0 1 0 -1 0 0 0 0 1 100 0 0"/>');
    expect(await sizes(open('b.3mf', turned))).toEqual([20, 10, 30]);
    expect(boxOf(await open('b.3mf', turned)).max[0]).toBe(100);
  });
  it('keeps a mirrored body the right way out', async () => {
    const part = await open('b.3mf', simple3mf('millimeter', '<item objectid="1" transform="-1 0 0 0 1 0 0 0 1 0 0 0"/>'));
    expect(volume(part.bodies[0]!.triangles)).toBeCloseTo(6000);
  });
  it('follows components into another file', async () => {
    const file = threeMf({
      '3D/3dmodel.model': model('millimeter', '<object id="9"><components><component p:path="/3D/b.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 5 0 0"/><component p:path="/3D/b.model" objectid="1"/></components></object>', '<item objectid="9"/>'),
      '3D/b.model': model('millimeter', `<object id="1">${mesh}</object>`, ''),
    });
    expect((await open('b.3mf', file)).bodies).toHaveLength(2);
    expect(await sizes(open('b.3mf', file))).toEqual([15, 20, 30]);
  });
  it('turns away a body that contains itself', async () => {
    const loop = threeMf({ '3D/3dmodel.model': model('millimeter', '<object id="1"><components><component objectid="1"/></components></object>', '<item objectid="1"/>') });
    expect(await problem(open('b.3mf', loop))).toBe('damaged');
  });
});

describe('STEP', () => {
  const step = strToU8('ISO-10303-21;\nHEADER;');
  it('takes its shape from the reader it is given', async () => {
    const reader: StepReader = async () => [{ name: 'Block', positions: corners.flat(), indices: faces.flat() }];
    expect(await sizes(open('b.stp', step, reader))).toEqual([10, 20, 30]);
  });
  it('says when the reader cannot read it', async () => {
    expect(await problem(open('b.step', step))).toBe('damaged');
    expect(await problem(open('b.step', step, async () => []))).toBe('empty');
  });
});

it.each([
  ['a kind it does not know', 'part.obj', strToU8('v 0 0 0'), 'unsupported'],
  ['an empty file', 'part.stl', new Uint8Array(), 'damaged'],
  ['a cut-off STL', 'part.stl', binaryStl().subarray(0, 300), 'damaged'],
  ['a cut-off 3MF', 'part.3mf', simple3mf('inch').subarray(0, 200), 'damaged'],
  ['a STEP name on something else', 'part.step', strToU8('hello'), 'damaged'],
  ['a 3MF with nothing in it', 'part.3mf', threeMf({ '3D/3dmodel.model': model('millimeter', '', '') }), 'empty'],
])('turns away %s', async (_, name, bytes, expected) => {
  expect(await problem(open(name, bytes))).toBe(expected);
});

describe('a part with a hole in its surface', () => {
  const block = (own: number[][]) => new Float32Array(own.flatMap((f) => f.flatMap((c) => corners[c]!)));
  const read = (triangles: Float32Array) => open('a.step', strToU8('ISO-10303-21;'), async () => [{ name: '', positions: triangles, indices: [...Array(triangles.length / 3).keys()] }]);
  it('is turned away, and it says how high the hole is', async () => {
    const error = await read(block(faces.filter((_, i) => i !== 2 && i !== 3))).catch((e) => e);
    expect(error).toBeInstanceOf(ImportError);
    expect([error.problem, error.height]).toEqual(['open', 1]);
  });
  it('is not mistaken for triangles that meet halfway along an edge', async () => {
    // the front in three triangles that share a spot in the middle of the lowest edge, which the bottom doesn't have
    const front = [[0, 0, 0], [5, 0, 0], [0, 0, 30], [5, 0, 0], [10, 0, 30], [0, 0, 30], [5, 0, 0], [10, 0, 0], [10, 0, 30]].flat();
    const triangles = new Float32Array([...block(faces.filter((_, i) => i !== 4 && i !== 5)), ...front]);
    await expect(read(triangles)).resolves.toBeDefined();
  });
});

it('turns away a part with too much detail', async () => {
  expect(await problem(open('b.stl', binaryStl(), noStep, 5))).toBe('too-detailed');
});
