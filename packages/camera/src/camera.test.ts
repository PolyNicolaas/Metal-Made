import { apply, multiply, poseAt, type Matrix } from '@metal-made/toolpath';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  boardMarkers, calibrate, cardIn, CameraProblem, compareWithHand, findMarkers, isBumped, judgeSheet, measureBlank, movedBetween, readCalibration, sheetsPdf, toGray,
  type BlankPicture, type Calibration, type HandMeasured, type Markers,
} from './index';
import { axisOf, turn } from './linear';
import { practiceCamera, type PracticeOptions } from './practice';

const HAND = { stockX: 45, stockY: 32, stockZ: 25, stockTop: 41, jawTop: 26, centreX: 0, centreY: 0, tableOffset: 21.3, viseX: 60, viseY: 40, viseCentreX: 0, viseCentreY: 0 };
const ANGLES = [[0, 0], [0, 30], [0, 60], [25, 30], [45, 20], [45, 50]] as const;
const tableAt = (tilt: number, turned: number) => poseAt({ lies: { x: [1, 0, 0], z: [0, 1, 0] }, turning: [{ about: [1, 0, 0] }, { about: [0, 1, 0] }] }, [tilt, turned]);
const problemOf = (work: () => unknown) => {
  try {
    work();
  } catch (e) {
    if (e instanceof CameraProblem) return [e.code, e.value];
    throw e;
  }
  return null;
};

let sheet: Markers[];
let known: Calibration;
const shoot = (options: PracticeOptions = {}, angles: readonly (readonly [number, number])[] = ANGLES): BlankPicture[] => {
  const camera = practiceCamera(HAND, options);
  return angles.map(([tilt, turned]) => {
    const table = tableAt(tilt, turned);
    const picture = camera.blank(table);
    const gray = toGray(picture);
    return { angles: [tilt, turned], table, gray, card: cardIn(findMarkers(picture, gray), known.print) };
  });
};
beforeAll(() => {
  const camera = practiceCamera(HAND);
  sheet = Array.from({ length: camera.sheetPictures }, (_, i) => findMarkers(camera.sheet(i)));
  known = calibrate(sheet, [camera.line, camera.line], camera.width, camera.height);
}, 60_000);

it('turns an axis into a matrix and back, also near half a turn', () => {
  for (const axis of [[0.3, -0.2, 0.9], [0, 0, 1e-9], [Math.PI - 1e-6, 0, 0], [0, -2.2, 2.2]] as const) {
    const back = multiply(turn([...axis]), turn(axisOf(turn([...axis])).map((v) => -v) as [number, number, number]));
    back.forEach((v, i) => expect(v).toBeCloseTo(([1, 0, 0, 0, 1, 0, 0, 0, 1] as Matrix)[i]!, 5));
  }
  expect(apply(turn([0, 0, Math.PI / 2]), 1, 0, 0)[1]).toBeCloseTo(1);
});

describe('the lens', () => {
  it('is found from pictures of the sheet', () => {
    const { lens } = practiceCamera(HAND);
    expect(Math.abs(known.lens.focusX / lens.focusX - 1)).toBeLessThan(0.002);
    expect(Math.abs(known.lens.centreX - lens.centreX)).toBeLessThan(3);
    expect(known.miss).toBeLessThan(0.3);
  });

  it('can be kept as text', () => {
    expect(readCalibration(JSON.stringify(known))).toEqual(known);
    for (const bad of [null, '', '{}', JSON.stringify({ ...known, lens: { ...known.lens, bend: null } })]) expect(readCalibration(bad)).toBeNull();
  });

  it('needs enough pictures and believable lines', () => {
    expect(problemOf(() => calibrate(sheet.slice(0, 4), [138, 138], 1280, 720))?.[0]).toBe('too-few-sheet-pictures');
    expect(problemOf(() => calibrate(sheet, [138, 13.8], 1280, 720))?.[0]).toBe('lines-wrong');
  });

  it('asks for another place or tilt until a picture adds something', () => {
    const [a, b] = sheet as [Markers, Markers];
    expect(judgeSheet({}, null, [], 1280)).toBe('not-seen');
    expect(judgeSheet(a, b, [], 1280)).toBe('moving');
    expect(judgeSheet(a, a, [], 1280)).toBe('good');
    expect(judgeSheet(a, a, [a], 1280)).toBe('same');
    expect(judgeSheet(b, b, [a], 1280)).toBe('good');
    expect(boardMarkers(a).length).toBeGreaterThan(20);
  });
});

describe('the blank', () => {
  const cases: [string, PracticeOptions][] = [
    ['as in practice', {}],
    ['exactly as measured', { wrong: { centreX: 0, centreY: 0, sizeX: 0, sizeY: 0, top: 0, twist: 0 } }],
    ['too low and out of place', { wrong: { centreX: 1.5, centreY: -2, sizeX: 0, sizeY: 2, top: -2, twist: 2 } }],
    ['from another place', { eye: [90, 90, 220], seed: 99 }],
    ['at full size', { size: [1920, 1080] }],
  ];
  it.each(cases)('is measured %s', (_, options) => {
    const { truth, line } = practiceCamera(HAND, options);
    const setup = options.size ? { ...known, lens: practiceCamera(HAND, options).lens } : known;
    const m = measureBlank(setup.lens, shoot(options), HAND).measured!;
    expect(line).toBe(138);
    for (const k of ['centreX', 'centreY', 'sizeX', 'sizeY'] as const) expect(Math.abs(m.block[k] - truth[k]), k).toBeLessThan(0.25);
    expect(Math.abs(m.block.top - truth.top)).toBeLessThan(0.45);
    expect(Math.abs(m.block.twist - truth.twist)).toBeLessThan(0.5);
    const wrong = compareWithHand(m, HAND).filter((c) => c.verdict !== 'agrees').map((c) => c.value);
    const real = compareWithHand({ block: truth, error: m.error }, HAND).filter((c) => c.verdict !== 'agrees').map((c) => c.value);
    expect(wrong).toEqual(real);
  }, 60_000);

  it('points at the picture whose angle was mistyped', () => {
    const pictures = shoot();
    pictures[2] = { ...pictures[2]!, angles: [0, 50], table: tableAt(0, 50) };
    expect(problemOf(() => measureBlank(known.lens, pictures, HAND))).toEqual(['angles-disagree', 2]);
  }, 60_000);

  it('needs pictures at different angles', () => {
    const pictures = shoot({}, [[0, 0], [0, 10], [0, 30], [0, 50]]);
    expect(problemOf(() => measureBlank(known.lens, pictures, HAND))?.[0]).toBe('too-few-angles');
  }, 60_000);

  it('says which picture shows too little of the card', () => {
    const pictures = shoot({ eye: [40, 130, 230] }); // too steep for the tipped pictures
    expect(problemOf(() => measureBlank(known.lens, pictures, HAND))).toEqual(['card-unclear', 4]);
    expect(problemOf(() => measureBlank(known.lens, pictures.slice(0, 4), HAND))).toBeNull();
    // too dark to see any edge: the camera is found, the blank is not
    const dark = pictures.slice(0, 4).map((p) => ({ ...p, gray: { ...p.gray, data: new Uint8Array(p.gray.data.length) } }));
    expect(measureBlank(known.lens, dark, HAND).measured).toBeNull();
  }, 60_000);

  it('says so when the camera sees too vaguely to agree', () => {
    const block = { centreX: 0, centreY: 0, sizeX: 45, sizeY: 32, top: 19.7, twist: 0 };
    const error = { centreX: 0.3, centreY: 0.3, sizeX: 3, sizeY: 0.3, top: 0.3, twist: 0.3 };
    const hand: HandMeasured = HAND;
    expect(compareWithHand({ block, error }, hand).filter((c) => c.verdict !== 'agrees')).toMatchObject([{ value: 'sizeX', verdict: 'unsure' }]);
  });

  it('notices a bumped camera by the marker that never moves', () => {
    const camera = practiceCamera(HAND);
    const [a, b] = [findMarkers(camera.blank(tableAt(0, 0))), findMarkers(camera.blank(tableAt(45, 20)))];
    const bumped = findMarkers(practiceCamera(HAND, { eye: [76, 105, 215] }).blank(tableAt(0, 0)));
    expect(isBumped(movedBetween(a, b)!, camera.width)).toBe(false);
    expect(isBumped(movedBetween(a, bumped)!, camera.width)).toBe(true);
    expect(movedBetween(a, {})).toBeNull();
  }, 60_000);
});

it('makes sheets to print', () => {
  const pdf = sheetsPdf();
  expect(pdf).toMatch(/^%PDF-1\.4\n/);
  expect(pdf).toMatch(/^[\x20-\x7e\n]+$/);
  expect(pdf).not.toMatch(/undefined|NaN/);
  // every object starts where the table at the end says
  const starts = [...pdf.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
  starts.forEach((at, i) => expect(pdf.slice(at).startsWith(`${i + 1} 0 obj`)).toBe(true));
  expect(pdf.slice(Number(pdf.match(/startxref\n(\d+)/)![1])).startsWith('xref')).toBe(true);
});
