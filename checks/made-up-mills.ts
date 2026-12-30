import { millSchema, type Mill } from '@metal-made/catalog';

/** Mills that nobody makes, to keep the app from assuming how a mill is built. */
const from = 'made-up';
const mm = (value: number) => ({ value, unit: 'mm', from });
const span = (min: number, max: number) => ({ min, max, unit: 'mm', from });
const rate = { value: 20, unit: 'deg/s', from };

const shared = {
  kind: 'mill',
  maker: 'Nobody',
  sources: { [from]: { basis: 'guess', title: 'Made up for a test' } },
  maxFeed: { value: 2000, unit: 'mm/min', from },
  spindle: { min: 3000, max: 24000, unit: 'rpm', from },
  maxTableLoad: { value: 5000, unit: 'g', from },
  spindleFace: mm(200),
  probe: null,
  vise: null,
  holders: ['v2-extended'],
  simulator: null,
};
const say = { steps: ['Do it.'], from };
const guide = { facing: say, ready: say, fitTool: say, mountVise: say, clamp: null, probe: null, touchBlock: say, touchReady: say, touch: say, run: say, tableOffset: null, shows: 'mm' };
const controller = {
  fileExtension: '.tap',
  maxFileSize: { value: 1e7, unit: 'byte', from },
  maxLineLength: { value: 200, unit: 'count', from },
  codes: ['G0', 'G1', 'G4', 'G17', 'G21', 'G43', 'G49', 'G53', 'G55', 'G90', 'G93', 'G94', 'M1', 'M3', 'M5', 'M6', 'M30'],
  waitsIn: 'milliseconds',
  firstPosition: 5420,
  pages: [{ system: 'Any', url: 'http://mill.test', from }],
  toolChange: { stopCode: 'M1', tested: true },
};
const program = {
  decimals: 2,
  start: [],
  modes: ['G21 G90 G17', 'G55'],
  retract: ['G53 G0 Z{safeZ}', 'G53 G0 X{safeX} Y{safeY}'],
  loadTool: ['M6 T{tool}'],
  turnWhileCutting: { start: ['G93'], end: ['G94'] },
  message: '; {message}',
  comment: '; {comment}',
  stop: ['M1'],
  spindleOn: ['M3 S{spindle}', 'G4 P2000'],
  spindleOff: ['M5'],
  useOffsets: ['G43 H{tool}'],
  checkPosition: [],
};

/** An upright mill. The table lies flat, tips about Y and spins about Z, and its middle is far from the machine's zero. */
const tippingTable = {
  ...shared,
  id: 'made-up-tipping-table',
  name: 'Tipping table',
  travel: { x: span(0, 300), y: span(-200, 0), z: span(-160, 0) },
  turning: [
    { letter: 'B', name: 'cradle', about: [0, 1, 0], min: -110, max: 110, unit: 'deg', from, maxRate: rate, shapes: [{ shape: 'box', min: [-50, -50, -90], max: [50, 50, -45] }] },
    { letter: 'C', name: 'plate', about: [0, 0, 1], min: -360, max: 360, unit: 'deg', from, maxRate: rate, shapes: [] },
  ],
  lies: { x: [1, 0, 0], z: [0, 0, 1], from },
  centre: { x: mm(150), y: mm(-100) },
  sides: [
    { id: 'top', name: 'Top', angles: [0, 0], unit: 'deg', from },
    { id: 'front', name: 'Front', angles: [-90, 90], unit: 'deg', from },
    { id: 'back', name: 'Back', angles: [90, 90], unit: 'deg', from },
    { id: 'left', name: 'Left', angles: [90, 0], unit: 'deg', from },
  ],
  carriedBy: { x: 'table', y: 'table', z: 'spindle', from },
  shapes: {
    unit: 'mm',
    from,
    table: { shape: 'cylinder', axis: 'z', radius: 45, from: -20, to: 0 },
    spindle: [{ shape: 'box', min: [-30, -30, 0], max: [30, 60, 120] }],
    tableSide: { name: 'cradle housing', solids: [{ shape: 'box', min: [-60, 95, -100], max: [60, 130, 40] }] },
    drawn: [{ moves: [], solids: [{ shape: 'box', min: [-150, 150, -150], max: [150, 200, 300] }] }],
  },
  view: { up: [0, 0, 1], from: [-1, -1, 0.8] },
  cameraAngles: { blank: [[0, 0], [0, 30], [0, 60], [25, 30], [45, 20]], part: [[45, 0]] },
  tableOffset: mm(25),
  guide: { ...guide, tableOffset: { ...say, unit: 'mm', printed: { heading: 'Values', name: 'Table offset', looks: '25' } } },
  safePosition: { x: mm(150), y: mm(-100), z: mm(0) },
  controller: { ...controller, program: { ...program, turnTable: ['G0 B{B} C{C}'], end: ['G49', 'G0 B0. C0.', 'M30'] } },
};

/** The simplest mill: nothing turns, and the blank lies on a square table. */
const flatTable = {
  ...shared,
  id: 'made-up-flat-table',
  name: 'Flat table',
  travel: { x: span(-120, 120), y: span(-90, 90), z: span(-150, 0) },
  turning: [],
  lies: { x: [1, 0, 0], z: [0, 0, 1], from },
  centre: { x: mm(0), y: mm(0) },
  sides: [{ id: 'top', name: 'Top', angles: [], unit: 'deg', from }],
  carriedBy: { x: 'spindle', y: 'table', z: 'spindle', from },
  shapes: {
    unit: 'mm',
    from,
    table: { shape: 'box', min: [-100, -70, -15], max: [100, 70, 0] },
    spindle: [{ shape: 'cylinder', axis: 'z', radius: 32, from: 0, to: 100 }],
    tableSide: null,
    drawn: [{ moves: ['x'], solids: [{ shape: 'box', min: [-40, 32, 180], max: [40, 60, 330] }] }],
  },
  view: { up: [0, 0, 1], from: [-1, -1.3, 0.8] },
  cameraAngles: null,
  tableOffset: mm(0),
  guide,
  safePosition: { x: mm(0), y: mm(80), z: mm(0) },
  controller: { ...controller, program: { ...program, turnTable: [], end: ['G49', 'M30'] } },
};

export const madeUpMills: Mill[] = [tippingTable, flatTable].map((mill) => millSchema.parse(mill));
