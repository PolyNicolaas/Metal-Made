import { describe, expect, it } from 'vitest';
import { CatalogError, loadCatalog, sourceOf } from './index';

const mm = (value: number) => ({ value, unit: 'mm', from: 'made-up' });
const sources = { 'made-up': { basis: 'guess', title: 'Made up for this test' } };
const holder = { kind: 'holder', id: 'test-holder', name: 'Test holder', sources, length: mm(20), nutRadius: mm(8), grip: mm(12) };
const range = (min: number, max: number, unit: string) => ({ min, max, unit, from: 'made-up' });
const say = { steps: ['Do it.'], from: 'made-up' };
const mill = {
  kind: 'mill',
  id: 'test-mill',
  name: 'Test mill',
  maker: 'Nobody',
  sources,
  travel: { x: range(-10, 10, 'mm'), y: range(-10, 10, 'mm'), z: range(-10, 0, 'mm') },
  turning: [{ letter: 'C', name: 'rotary table', about: [0, 0, 1], ...range(0, 360, 'deg'), maxRate: { value: 10, unit: 'deg/s', from: 'made-up' }, shapes: [] }],
  lies: { x: [1, 0, 0], z: [0, 0, 1], from: 'made-up' },
  centre: { x: mm(0), y: mm(0) },
  maxFeed: { value: 500, unit: 'mm/min', from: 'made-up' },
  spindle: range(100, 200, 'rpm'),
  maxTableLoad: { value: 100, unit: 'g', from: 'made-up' },
  sides: [{ id: 'over', name: 'Over', angles: [0], unit: 'deg', from: 'made-up' }],
  spindleFace: mm(100),
  carriedBy: { x: 'table', y: 'table', z: 'spindle', from: 'made-up' },
  shapes: { unit: 'mm', from: 'made-up', table: { shape: 'box', min: [-10, -10, -2], max: [10, 10, 0] }, spindle: [{ shape: 'cylinder', axis: 'z', radius: 5, from: 0, to: 9 }], tableSide: null, drawn: [] },
  view: { up: [0, 0, 1], from: [1, -1, 1] },
  cameraAngles: null,
  tableOffset: mm(5),
  vise: null,
  safePosition: { x: mm(0), y: mm(0), z: mm(0) },
  probe: { maxDiameter: mm(6), maxStickOut: mm(30) },
  holders: ['test-holder'],
  guide: { facing: say, ready: say, fitTool: say, mountVise: say, clamp: null, probe: say, touchBlock: say, touchReady: say, touch: say, run: say, tableOffset: { ...say, unit: 'mm', printed: { heading: 'Values', name: 'Offset', looks: '25' } }, shows: 'mm' },
  simulator: null,
  controller: {
    fileExtension: '.nc',
    maxFileSize: { value: 1000, unit: 'byte', from: 'made-up' },
    maxLineLength: { value: 100, unit: 'count', from: 'made-up' },
    codes: ['G0', 'G1'],
    waitsIn: 'seconds',
    firstPosition: 5420,
    pages: [{ system: 'Any', url: 'http://mill.test', from: 'made-up' }],
    toolChange: { stopCode: 'M0', tested: true },
    program: {
      decimals: 3,
      start: [],
      modes: ['G21'],
      retract: ['G53 G0 Z{safeZ}'],
      loadTool: ['T{tool} M6'],
      turnTable: ['G0 C{C}'],
      message: '(MSG,{message})',
      comment: '({comment})',
      stop: ['M0'],
      spindleOn: ['S{spindle} M3'],
      spindleOff: ['M5'],
      useOffsets: ['G43 H{tool}'],
      checkPosition: [],
      end: ['M30'],
    },
  },
};

function problems(files: Record<string, unknown>): string {
  try {
    loadCatalog(files);
  } catch (e) {
    if (e instanceof CatalogError) return e.problems.join('\n');
    throw e;
  }
  return '';
}

describe('loadCatalog', () => {
  it('accepts a mill it has never seen, from data alone', () => {
    const catalog = loadCatalog({ 'a.json': mill, 'b.json': holder });
    expect(catalog.mills.map((m) => m.name)).toEqual(['Test mill']);
    expect(sourceOf(catalog.mills[0]!, catalog.mills[0]!.tableOffset).basis).toBe('guess');
  });

  it('rejects gcode with a place nobody fills in', () => {
    const program = { ...mill.controller.program, loadTool: ['T{number} M6'] };
    expect(problems({ 'a.json': { ...mill, controller: { ...mill.controller, program } }, 'b.json': holder })).toContain('loadTool');
  });

  it.each([
    ['a side without an angle for every turning axis', { sides: [{ ...mill.sides[0]!, angles: [0, 0] }] }, 'one angle for each turning axis (C)'],
    ['gcode that turns an axis it doesn’t have', { controller: { ...mill.controller, program: { ...mill.controller.program, turnTable: ['G0 B{B}'] } } }, 'turnTable'],
    ['a position check that forgets an axis', { controller: { ...mill.controller, program: { ...mill.controller.program, checkPosition: ['G4 P[{slack} - ABS[#5420 - [{X}]]]'] } } }, 'checkPosition'],
    ['camera angles on a table that turns one way', { cameraAngles: { blank: [[0], [1], [2], [3]], part: [[0]] } }, 'cameraAngles'],
    ['a probe without words for it', { probe: null }, 'guide.probe'],
    ['words for a centre of rotation it doesn’t have', { turning: [] }, 'guide.tableOffset'],
    ['a part that lies askew', { lies: { ...mill.lies, x: [1, 0, 1] } }, 'square to each other'],
  ])('rejects %s', (_, change, message) => {
    expect(problems({ 'a.json': { ...mill, ...change }, 'b.json': holder })).toContain(message);
  });

  it.each([
    ['a missing value', { ...holder, length: undefined }, 'length'],
    ['a wrong unit', { ...holder, length: { ...mm(20), unit: 'inch' } }, 'length.unit'],
    ['a length below zero', { ...holder, length: mm(-1) }, 'length.value'],
    ['a value without a listed source', { ...holder, length: { ...mm(20), from: 'nowhere' } }, '"nowhere" is not listed'],
    ['a source nobody uses', { ...holder, sources: { ...sources, spare: { basis: 'guess', title: 'Spare' } } }, '"spare" is never used'],
    ['a misspelled field', { ...holder, lenght: mm(20) }, 'lenght'],
    ['an unknown kind', { ...holder, kind: 'spaceship' }, 'kind'],
  ])('rejects %s', (_, entry, message) => {
    expect(problems({ 'x.json': entry })).toContain(message);
  });

  it('rejects limits that are the wrong way round', () => {
    expect(problems({ 'a.json': { ...mill, spindle: range(200, 100, 'rpm') }, 'b.json': holder })).toContain('min must be below max');
  });

  it('rejects two entries with the same id', () => {
    expect(problems({ 'a.json': holder, 'b.json': holder })).toContain('already in a.json');
  });

  it('rejects a mill whose holder is missing', () => {
    expect(problems({ 'a.json': mill })).toContain('holder "test-holder" does not exist');
  });

  it('rejects a tool made for a material that is not there', () => {
    const count = { value: 1, unit: 'count', from: 'made-up' };
    const tool = { kind: 'tool', id: 'test-tool', name: 'Test tool', sources, shape: 'flat-end-mill', diameter: mm(3), flutes: count, cuttingLength: mm(9), shankDiameter: mm(3) };
    expect(problems({ 'a.json': tool })).toBe('');
    expect(problems({ 'a.json': { ...tool, cuts: { families: ['cheese'], from: 'made-up' } } })).toContain('no material belongs to family "cheese"');
  });

  it('reports every problem at once', () => {
    expect(problems({ 'a.json': {}, 'b.json': mill }).split('\n').length).toBeGreaterThan(1);
  });
});
