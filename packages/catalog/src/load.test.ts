import { describe, expect, it } from 'vitest';
import { CatalogError, loadCatalog, sourceOf } from './index';

const mm = (value: number) => ({ value, unit: 'mm', from: 'made-up' });
const sources = { 'made-up': { basis: 'guess', title: 'Made up for this test' } };
const holder = { kind: 'holder', id: 'test-holder', name: 'Test holder', sources, length: mm(20), nutRadius: mm(8) };
const range = (min: number, max: number, unit: string) => ({ min, max, unit, from: 'made-up' });
const mill = {
  kind: 'mill',
  id: 'test-mill',
  name: 'Test mill',
  maker: 'Nobody',
  sources,
  travel: { x: range(-10, 10, 'mm'), y: range(-10, 10, 'mm'), z: range(-10, 0, 'mm') },
  tilt: range(0, 90, 'deg'),
  turn: range(0, 360, 'deg'),
  maxFeed: { value: 500, unit: 'mm/min', from: 'made-up' },
  maxTurnRate: { value: 10, unit: 'deg/s', from: 'made-up' },
  spindle: range(100, 200, 'rpm'),
  maxTableLoad: { value: 100, unit: 'g', from: 'made-up' },
  sides: [{ id: 'over', name: 'Over', tilt: 90, turn: 0, unit: 'deg', from: 'made-up' }],
  spindleFace: mm(100),
  carriedBy: { x: 'table', y: 'table', z: 'spindle', from: 'made-up' },
  shapes: { unit: 'mm', from: 'made-up', table: { radius: 10, thickness: 2 }, spindle: [{ shape: 'cylinder', axis: 'z', radius: 5, from: 0, to: 9 }], platform: [], drive: [], carriage: [], frame: [] },
  tableOffset: mm(5),
  safePosition: { x: mm(0), y: mm(0), z: mm(0) },
  probe: { maxDiameter: mm(6), maxStickOut: mm(30) },
  holders: ['test-holder'],
  simulator: null,
  controller: {
    fileExtension: '.nc',
    maxFileSize: { value: 1000, unit: 'byte', from: 'made-up' },
    pages: [{ system: 'Any', url: 'http://mill.test', from: 'made-up' }],
    toolChange: { stopCode: 'M0', tested: true },
    program: {
      decimals: 3,
      start: [],
      modes: ['G21'],
      retract: ['G53 G0 Z{safeZ}'],
      loadTool: ['T{tool} M6'],
      turnTable: ['G0 A{tilt} B{turn}'],
      message: '(MSG,{message})',
      comment: '({comment})',
      stop: ['M0'],
      spindleOn: ['S{spindle} M3'],
      spindleOff: ['M5'],
      useOffsets: ['G43 H{tool}'],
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

  it('reports every problem at once', () => {
    expect(problems({ 'a.json': {}, 'b.json': mill }).split('\n').length).toBeGreaterThan(1);
  });
});
