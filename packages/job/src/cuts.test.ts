import { expect, it } from 'vitest';
import { emptyJob, emptyTool, inMaterial, likeCut, readCuts, recordCut, type SettledJob } from './index';

const cutting = { spindle: 8000, feed: 200, plunge: 60, depthPerPass: 0.5, sidewaysStep: 0.4, rampAngle: 3, leaveWalls: 0.2, leaveFlats: 0.1, finishDepth: 0.3, finishStep: 0.4 };
const settled = { mill: { id: 'mill' }, material: { id: 'cheese' }, finish: false, tools: [{ tool: { id: 't', name: 'T' }, cutting }] } as unknown as SettledJob;
const cut = recordCut(settled, { at: 1, part: 'box', went: 'well', note: 'smooth' });

it('reads back the cuts it can, and leaves out the ones it can’t', () => {
  expect(readCuts(JSON.stringify([cut, { ...cut, went: 'odd' }, 3]))).toEqual([cut]);
  for (const text of [null, '', '{', '{}']) expect(readCuts(text)).toEqual([]);
});

it('uses the settings of an earlier cut again, and keeps what was measured of the same tool', () => {
  const measured = { stickOut: 20, offset: -70 };
  const same = likeCut({ ...emptyJob, tools: [{ ...emptyTool, toolId: 't', measured }, emptyTool] }, cut);
  expect(same).toMatchObject({ materialId: 'cheese', finish: false, tools: [{ toolId: 't', measured, cutting }] });
  expect(likeCut({ ...emptyJob, tools: [{ ...emptyTool, toolId: 'other', measured }] }, cut).tools).toEqual([{ ...emptyTool, toolId: 't', cutting }]);
});

it('drops changed values with the material they were for', () => {
  const job = { ...emptyJob, materialId: 'wax', tools: [{ ...emptyTool, cutting }] };
  expect(inMaterial(job, 'wood').tools[0]!.cutting).toEqual(emptyTool.cutting);
  expect(inMaterial(job, 'wax')).toBe(job);
});
