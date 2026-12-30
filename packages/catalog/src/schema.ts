import { z } from 'zod';

/** Where a value comes from. A guess must never be shown as a fact. */
export const basis = z.enum(['published', 'measured', 'guess']);
export type Basis = z.infer<typeof basis>;

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'use lower-case letters, numbers and dashes');
const text = z.string().min(1);
const from = text.describe('key of an entry in this file’s "sources"');

const units = {
  length: 'mm',
  angle: 'deg',
  feed: 'mm/min',
  turnRate: 'deg/s',
  spindle: 'rpm',
  mass: 'g',
  density: 'g/cm3',
  stiffness: 'MPa',
  cuttingForce: 'N/mm2',
  chip: 'mm/tooth',
  share: 'ratio',
  size: 'byte',
  count: 'count',
} as const;
type UnitOf = typeof units;
export type Unit = UnitOf[keyof UnitOf];

const amount = <K extends keyof UnitOf>(kind: K, number = z.number()) =>
  z.strictObject({ value: number, unit: z.literal(units[kind]), from });
const positive = <K extends keyof UnitOf>(kind: K) => amount(kind, z.number().positive());
const range = <K extends keyof UnitOf>(kind: K) =>
  z
    .strictObject({ min: z.number(), max: z.number(), unit: z.literal(units[kind]), from })
    .refine((r) => r.min < r.max, 'min must be below max');

const page = z.url({ protocol: /^https$/ });
const sources = z.record(id, z.strictObject({ basis, title: text, url: page.optional() }));
/** Pages to read more about an entry. Nothing is planned from them, unlike from its sources. */
const references = z.array(z.strictObject({ about: z.enum(['properties', 'cutting', 'safety', 'maker']), title: text, url: page })).min(1).optional();
export type Reference = NonNullable<z.infer<typeof references>>[number];
const entry = { id, name: text, sources };

const point = z.tuple([z.number(), z.number(), z.number()]);
const solid = z.discriminatedUnion('shape', [
  z.strictObject({ shape: z.literal('box'), min: point, max: point }).refine((b) => b.min.every((v, i) => v < b.max[i]!), 'min must be below max'),
  z
    .strictObject({ shape: z.literal('cylinder'), axis: z.enum(['x', 'y', 'z']), radius: z.number().positive(), from: z.number(), to: z.number() })
    .refine((c) => c.from < c.to, 'from must be below to'),
]);
export type Solid = z.infer<typeof solid>;
const carrier = z.enum(['spindle', 'table']);
const straight = z.enum(['x', 'y', 'z']);
/** A direction in machine axes. Its length doesn't matter. */
const direction = point.refine((p) => p.some((v) => v !== 0), 'must point somewhere');
const angles = z.array(z.number());

/** An axis that turns the part. Its letter is the one the gcode uses. */
const turningAxis = z
  .strictObject({
    letter: z.string().regex(/^[A-CU-W]$/, 'must be the letter the gcode uses, such as A'),
    /** What it carries, as a person would call it. */
    name: text,
    /** The line it turns about, through the centre of rotation. A positive angle turns counterclockwise when this points at you. */
    about: direction,
    min: z.number(),
    max: z.number(),
    unit: z.literal(units.angle),
    from,
    maxRate: positive('turnRate'),
    /** What turns with it but not with the next one, drawn with every angle at 0. */
    shapes: z.array(solid),
  })
  .refine((r) => r.min < r.max, 'min must be below max');
export type TurningAxis = z.infer<typeof turningAxis>;

/** Lines of gcode with places to fill in, such as {tool}. The angles and positions come from the job. */
const lines = (...places: string[]) =>
  z.array(text).refine((all) => all.every((l) => [...l.matchAll(/\{(\w*)\}/g)].every((m) => places.includes(m[1]!))), `only these places can be filled in: ${places.join(', ') || 'none'}`);
const line = (place: string) => text.refine((l) => l.includes(`{${place}}`), `needs {${place}}`);

/** How this mill's controller wants each step of a program written. */
const program = z.strictObject({
  decimals: z.number().int().min(0).max(6),
  start: lines(),
  modes: lines(),
  /** Moves to the safe position, where the table can turn. */
  retract: lines('safeX', 'safeY', 'safeZ').min(1),
  loadTool: lines('tool').min(1),
  /** Turns the table. Each turning axis is filled in by its letter, such as {A}. Empty for a mill that turns nothing. */
  turnTable: z.array(text),
  /**
   * Lets a cut turn the table along the way. After `start`, F says how many of the move fit in a minute, so that turning and straight axes finish together.
   * `end` makes F a speed again. Left out for a controller that can't.
   */
  turnWhileCutting: z.strictObject({ start: lines().min(1), end: lines().min(1) }).nullable().default(null),
  message: line('message'),
  comment: line('comment'),
  stop: lines().min(1),
  spindleOn: lines('spindle').min(1),
  spindleOff: lines().min(1),
  useOffsets: lines('tool'),
  /**
   * Makes the controller stop by itself unless it stands where the program thinks, at the safe position with the tool's length applied.
   * {X}, {Y}, {Z} and the letter of each turning axis are filled in with what its position must read, and {slack} with what it may be off.
   * Empty for a controller that can't work out such a sum.
   */
  checkPosition: z.array(text),
  end: lines(),
});
export type Program = z.infer<typeof program>;

/** Things for the person to do, in order. */
const steps = z.strictObject({ steps: z.array(text).min(1), from });
const shownIn = z.enum(['mm', 'in']);

/** How a person sets this mill up, in words. */
const guide = z.strictObject({
  /** How to turn the table for measuring on it, and which way is front and right. */
  facing: steps,
  ready: steps,
  fitTool: steps,
  mountVise: steps,
  /** How far to tighten the vise that comes with the mill. Null if the maker doesn't say. */
  clamp: steps.nullable(),
  /** How the mill measures a tool by itself. Null without a probe. */
  probe: steps.nullable(),
  /** How to touch a block of a known height on the table with the tool. */
  touchBlock: steps,
  /** What to set on the mill before its tool touches the blank. `{number}` stands for the tool. */
  touchReady: steps,
  /** How to come close to a face and stop when the tool touches it. */
  touch: steps,
  /** How to load a program, start it and stop it. */
  run: steps,
  /** Where the owner finds the height of the centre of rotation, and its unit there. Null if nothing turns. */
  tableOffset: z.strictObject({ steps: z.array(text).min(1), /** How it stands on the maker's paper, to draw that. */ printed: z.strictObject({ heading: text, name: text, looks: text }), unit: shownIn, from }).nullable(),
  /** The unit in which the mill shows positions and tool lengths. */
  shows: shownIn,
});

const millShape = z.strictObject({
  kind: z.literal('mill'),
  ...entry,
  maker: text,
  travel: z.strictObject({ x: range('length'), y: range('length'), z: range('length') }),
  /**
   * The axes that turn the part, from the frame of the mill to the part, so each one carries the next.
   * They must cross at one point, the centre of rotation. Empty for a mill that turns nothing.
   */
  turning: z.array(turningAxis),
  /** Where the part's own X and Z point in machine axes, with every angle at 0. The tool always comes along machine Z. */
  lies: z.strictObject({ x: direction, z: direction, from }),
  /** Where X and Y stand when the tool is over the centre of rotation, or over the middle of a table that doesn't turn. The mill's work offset must hold this. */
  centre: z.strictObject({ x: amount('length'), y: amount('length') }),
  maxFeed: positive('feed'),
  spindle: range('spindle'),
  maxTableLoad: positive('mass'),
  /** The ways the table can hold a part up to the tool. One side is cut at a time. */
  sides: z.array(z.strictObject({ id, name: text, angles, unit: z.literal(units.angle), from })).min(1),
  /** From the spindle's face to the centre of rotation, with Z at 0. Gives the expected tool length offset. */
  spindleFace: positive('length'),
  /** What moves along each straight axis. The spindle moves the way the number says, the table the other way. */
  carriedBy: z.strictObject({ x: carrier, y: carrier, z: carrier, from }),
  /** Rough shapes of the mill, in machine axes measured from the centre of rotation. */
  shapes: z.strictObject({
    unit: z.literal(units.length),
    from,
    /** The table itself, in the part's axes, measured from the middle of its top. */
    table: solid,
    /** Measured from the middle of the spindle's face, upwards along Z. */
    spindle: z.array(solid).min(1),
    /** What moves with the table but never turns, such as the housing of its drive. */
    tableSide: z.strictObject({ name: text, solids: z.array(solid) }).nullable(),
    /** The rest of the mill, by the straight axes it moves with. Only drawn, not checked for collisions. */
    drawn: z.array(z.strictObject({ moves: z.array(straight), solids: z.array(solid).min(1) })),
  }),
  /** How to look at the whole mill: which way is up in the shop, and from where the part is easy to see. In machine axes. */
  view: z.strictObject({ up: direction, from: direction }),
  /** Angles that show a camera enough of the blank and of the finished part. Null when the mill can't turn the part two ways. */
  cameraAngles: z.strictObject({ blank: z.array(angles).min(4), part: z.array(angles).min(1) }).nullable(),
  /** Height of the centre of rotation above the table, or 0 if nothing turns. Differs per machine, so the owner must confirm it. */
  tableOffset: amount('length', z.number().min(0)),
  /** The vise that comes with the mill, as the maker drew it. Only shown, to compare the person's own numbers with. Null if it isn't known. */
  vise: z.strictObject({ size: z.tuple([z.number().positive(), z.number().positive()]), /** From the table up to where the blank rests. */ rest: z.number().min(0), /** From there up to the top of the jaws. */ holds: z.number().positive(), unit: z.literal(units.length), from }).nullable(),
  /** Machine position where the table can turn without touching anything. */
  safePosition: z.strictObject({ x: amount('length'), y: amount('length'), z: amount('length') }),
  /** The mill's own tool probe, and what fits in it. */
  probe: z.strictObject({ maxDiameter: positive('length'), maxStickOut: positive('length') }).nullable(),
  holders: z.array(id).min(1),
  /** What can hold a blank on its table, besides the vise. */
  fixtures: z.array(id).default([]),
  guide,
  /** Another simulator for this mill, for a second opinion. */
  simulator: z.strictObject({ name: text, url: z.url({ protocol: /^https$/ }), from }).nullable(),
  controller: z.strictObject({
    fileExtension: z.string().regex(/^\.[a-z0-9]+$/),
    maxFileSize: positive('size'),
    /** Characters it can read in one line, comments included. */
    maxLineLength: amount('count', z.number().int().positive()),
    /** Every G and M code it understands. The simulator stops at any other. */
    codes: z.array(z.string().regex(/^[GM]\d+$/)).min(1),
    /** What the P of a wait counts in. */
    waitsIn: z.enum(['seconds', 'milliseconds']),
    /** Number of the parameter that holds the position of X. Those of Y, Z and the turning axes A, B, C, U, V and W follow it. */
    firstPosition: z.number().int().positive(),
    /** The mill's own page, as seen from the computer it is plugged into. */
    pages: z.array(z.strictObject({ system: text, url: z.url(), from })).min(1),
    /** The mill may not wait at a tool change by itself, so the gcode carries its own stop. */
    toolChange: z.strictObject({
      stopCode: z.string().regex(/^M\d+$/),
      /** True once a program with a tool change has worked on a real mill. Until then a job gets one tool. */
      tested: z.boolean(),
    }),
    program,
  }),
});

/** What can only be checked by comparing one part of the file with another. */
export const millSchema = millShape.superRefine((mill, context) => {
  const wrong = (path: (string | number)[], message: string) => context.addIssue({ code: 'custom', path, message });
  const letters = mill.turning.map((t) => t.letter);
  if (new Set(letters).size < letters.length) wrong(['turning'], 'two axes have the same letter');
  const count = `needs one angle for each turning axis (${letters.join(', ') || 'none'})`;
  mill.sides.forEach((s, i) => s.angles.length === letters.length || wrong(['sides', i, 'angles'], count));
  for (const kind of ['blank', 'part'] as const) mill.cameraAngles?.[kind].forEach((a, i) => a.length === letters.length || wrong(['cameraAngles', kind, i], count));
  if (mill.cameraAngles && letters.length < 2) wrong(['cameraAngles'], 'must be null, because finding the camera takes two turning axes');
  if (mill.lies.x.reduce((sum, v, i) => sum + v * mill.lies.z[i]!, 0) !== 0) wrong(['lies'], 'x and z must be square to each other');
  if (!mill.probe !== !mill.guide.probe) wrong(['guide', 'probe'], 'must be null when the mill has no probe, and only then');
  if (!mill.turning.length !== !mill.guide.tableOffset) wrong(['guide', 'tableOffset'], 'must be null when nothing turns, and only then');
  const { turnTable, checkPosition } = mill.controller.program;
  const placesIn = (all: string[]) => all.flatMap((l) => [...l.matchAll(/\{(\w*)\}/g)].map((m) => m[1]!));
  const asked = placesIn(turnTable);
  if (letters.some((l) => !asked.includes(l)) || asked.some((a) => !letters.includes(a))) wrong(['controller', 'program', 'turnTable'], `must fill in each turning axis by its letter (${letters.map((l) => `{${l}}`).join(' ') || 'none'})`);
  const readings = ['X', 'Y', 'Z', ...letters];
  const checked = placesIn(checkPosition).filter((p) => p !== 'slack');
  if (checkPosition.length && (readings.some((l) => !checked.includes(l)) || checked.some((p) => !readings.includes(p))))
    wrong(['controller', 'program', 'checkPosition'], `must check every axis (${readings.map((l) => `{${l}}`).join(' ')}), or be empty`);
});

export const holderSchema = z.strictObject({
  kind: z.literal('holder'),
  ...entry,
  /** From the spindle face to the end of the collet nut. */
  length: positive('length'),
  nutRadius: positive('length'),
  /** The collets it takes. Each holds a shank of its size, or thinner by at most what it closes. */
  collets: z.strictObject({ sizes: z.array(z.number().positive()).min(1), closes: z.number().nonnegative(), unit: z.literal('mm'), from }).optional(),
  /** How much of a tool the collet must hold at least. */
  grip: positive('length'),
});

/** Holds a round bar upright in the middle of the table, in a collet that the bar can stick through. */
export const fixtureSchema = z.strictObject({
  kind: z.literal('fixture'),
  ...entry,
  /** The nut that closes the collet: how wide it is, and how far its top, with the collet in it, stands above the table. */
  nut: z.strictObject({ radius: positive('length'), top: positive('length') }),
  /** The collets that are sold for it. Each holds a bar of its size, or thinner by at most what it closes. */
  collets: z.strictObject({ sizes: z.array(z.number().positive()).min(1), closes: positive('length'), unit: z.literal('mm'), from }),
  /** The bars that any collet of this kind can hold. */
  bar: range('length'),
  /** How much of the bar must be below the top of the nut at least. */
  grip: positive('length'),
  /** How far the bar may reach below the table. */
  below: positive('length'),
  guide: z.strictObject({ mount: steps, hold: steps }),
});

export const toolSchema = z.strictObject({
  kind: z.literal('tool'),
  ...entry,
  references,
  shape: z.enum(['flat-end-mill', 'ball-end-mill']),
  /** What to order, for a tool of one maker. */
  product: z.strictObject({ maker: text, number: text, from }).optional(),
  diameter: positive('length'),
  flutes: amount('count', z.number().int().positive()),
  cuttingLength: positive('length'),
  /** Of the smooth part above the cutting edges. */
  shankDiameter: positive('length'),
  /** How deep it gets along a wall, for a tool with a thinner neck above its cutting edges. */
  reach: positive('length').optional(),
  overallLength: positive('length').optional(),
  /** Families of materials it is made for, when that is known. */
  cuts: z.strictObject({ families: z.array(id).min(1), from }).optional(),
});

/** What someone else cut a material with. What they didn't say is null. */
const report = z.strictObject({
  by: text,
  mill: text,
  diameter: z.number().positive().nullable(),
  flutes: z.number().int().positive().nullable(),
  spindle: z.number().positive().nullable(),
  feed: z.number().positive().nullable(),
  depth: z.number().positive().nullable(),
  width: z.number().positive().nullable(),
  units: z.literal('mm, rpm, mm/min'),
  /** How it went. Null for advice that isn't about one cut. */
  went: z.enum(['well', 'mixed', 'badly']).nullable(),
  note: z.string(),
  from,
});
export type Report = z.infer<typeof report>;

export const materialSchema = z.strictObject({
  kind: z.literal('material'),
  ...entry,
  references,
  /** What kind of material it is, such as wood. Tools name the families they are made for. */
  family: id,
  /** What to look out for, for the person's health and the mill. */
  care: z.strictObject({ text, from }).optional(),
  /** Shown to compare with. Nothing is planned from them. */
  reports: z.array(report).optional(),
  /** Why the app can't plan a safe cut in it yet. Left out when it can. */
  notReady: z.strictObject({ why: text, from }).optional(),
  /** The app can plan it, but nobody has cut it that way yet. */
  beta: z.strictObject({ why: text, from }).optional(),
  /** For a material that a tool may never cut at its full width. The width is a share of the diameter. Only tools made for its family are used. */
  narrow: z
    .strictObject({
      width: amount('share', z.number().positive().max(0.5)),
      /** The deepest cut that may be wider, for a tool of the reference diameter. */
      shallow: positive('length'),
    })
    .optional(),
  density: positive('density'),
  /** How hard it is to bend (its elastic modulus). */
  stiffness: positive('stiffness'),
  /** Force on a tooth for each square millimetre of chip it cuts. */
  cuttingForce: positive('cuttingForce'),
  /** Starting values. Chip, depth and careful depth are for a tool of the reference diameter and scale with it. */
  cutting: z.strictObject({
    referenceDiameter: positive('length'),
    spindle: positive('spindle'),
    chipPerTooth: positive('chip'),
    /** The deepest that is advised. */
    depthPerPass: positive('length'),
    /** What the app suggests instead, when less is better for the tool. */
    carefulDepth: positive('length').optional(),
    /** Depth of a finishing pass, for every tool. */
    finishDepth: positive('length').optional(),
    sidewaysStep: amount('share', z.number().positive().max(1)),
    rampAngle: amount('angle', z.number().positive().max(45)),
  }),
});

export const entrySchema = z.discriminatedUnion('kind', [millSchema, holderSchema, fixtureSchema, toolSchema, materialSchema]);

export type Mill = z.infer<typeof millSchema>;
export type Holder = z.infer<typeof holderSchema>;
export type Fixture = z.infer<typeof fixtureSchema>;
export type Tool = z.infer<typeof toolSchema>;
export type Material = z.infer<typeof materialSchema>;
export type CatalogEntry = z.infer<typeof entrySchema>;
export type Source = z.infer<typeof sources>[string];
export type Amount = { value: number; unit: Unit; from: string };
export type Range = { min: number; max: number; unit: Unit; from: string };
