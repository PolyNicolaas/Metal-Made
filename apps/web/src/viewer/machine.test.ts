import type { Mill } from '@metal-made/catalog';
import { poseOf } from '@metal-made/simulator';
import { apply, inverse, type Point } from '@metal-made/toolpath';
import { Matrix4, Vector3, type Object3D } from 'three';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type { SimulatedProgram } from '../job/plan-worker';
import { readCatalog } from '../catalog';
import { madeUpMills } from '../../../../checks/made-up-mills';
import { axisArrows } from './axis-arrows';
import { buildMachine, type Look } from './machine';
import { positionAt } from './replay';

const catalog = readCatalog();
const mills = [...catalog.mills, ...madeUpMills];
const TOOL = { number: 1, diameter: 6, cuttingLength: 12, shankDiameter: 6, stickOut: 25, offset: -80, holder: { radius: 14, length: 50 } };
const pen = { arc() {}, fill() {}, fillText() {} };

beforeAll(() => void vi.stubGlobal('document', { createElement: () => ({ getContext: () => pen }) }));
afterAll(() => void vi.unstubAllGlobals());

const comparison = { mesh: { positions: new Float32Array(), indices: new Uint32Array() }, off: new Float32Array() };
const jobOn = (mill: Mill, steps: object[] = []) =>
  ({ input: { mill, tools: [TOOL], table: -21, vise: { box: [-20, -20, -21, 20, 20, 0], guessed: false }, clamps: [] }, result: { steps, comparison, issues: [] } }) as unknown as SimulatedProgram;
const at = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld);

for (const mill of mills)
  for (const x of ['spindle', 'table'] as const)
    test(`${mill.id}, X carried by the ${x}: the tool stands where the simulator put it, on the whole mill and close up`, () => {
      const machine = buildMachine(jobOn({ ...mill, carriedBy: { ...mill.carriedBy, x } }));
      const tip: Point = [12, -7, 31];
      const angles = mill.turning.map((_, i) => 35 + 75 * i);
      machine.moveTo({ tip, angles, tool: 0 });
      const onTable = apply(inverse(poseOf(mill, angles)), ...tip);
      for (const look of ['mill', 'part'] satisfies Look[]) {
        machine.lookAt(look);
        machine.group.updateMatrixWorld(true);
        const table = machine.group.getObjectByName('on-the-table')!;
        const tool = at(machine.group.getObjectByName('tool-side')!);
        const seen = tool.clone().applyMatrix4(new Matrix4().copy(table.matrixWorld).invert());
        seen.toArray().forEach((v, i) => expect(v).toBeCloseTo(onTable[i]!, 6));
        // close up, the part stays still and the tool moves around it
        if (look === 'part') tool.toArray().forEach((v, i) => expect(v).toBeCloseTo(onTable[i]!, 6));
      }
      machine.close();
    });

test('the whole mill is framed where the part is cut, wherever the job starts', () => {
  for (const mill of mills) {
    const machine = buildMachine(jobOn(mill));
    const angles = mill.turning.map(() => 0);
    machine.lookAt('mill');
    machine.moveTo({ tip: [0, 0, 0], angles, tool: 0 });
    const framed = machine.middle();
    machine.moveTo({ tip: [-150, 100, 0], angles, tool: 0 });
    expect(machine.middle().equals(framed), mill.id).toBe(true);
    machine.close();
  }
});

test('every straight arrow points the way its piece moves', () => {
  for (const mill of mills) {
    const arrows = axisArrows(mill, -21);
    for (const [i, axis] of (['x', 'y', 'z'] as const).entries()) {
      const way = new Vector3(0, 1, 0).applyQuaternion(arrows.straight[i]!.quaternion);
      expect(way[axis]).toBeCloseTo(mill.carriedBy[axis] === 'spindle' ? 1 : -1, 9);
    }
  }
});

test('positions are machine positions, and one past the travel is marked', () => {
  const mill = catalog.mills[0]!;
  const step = (time: number, tip: Point) => ({ time, tip, angles: [0, 0], tool: 0 });
  const job = jobOn(mill, [step(0, [0, 0, 80]), step(2, [2 * (mill.travel.x.max + 1), 0, 60])]);
  expect(positionAt(job, 0).every((p) => p.inside)).toBe(true);
  const [x, , z] = positionAt(job, 1);
  expect(x).toMatchObject({ value: mill.travel.x.max + 1, inside: false });
  expect(z).toMatchObject({ value: -10, inside: true });
});
