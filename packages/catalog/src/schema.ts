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

const sources = z.record(id, z.strictObject({ basis, title: text, url: z.url({ protocol: /^https$/ }).optional() }));
const entry = { id, name: text, sources };

const point = z.tuple([z.number(), z.number(), z.number()]);
const solid = z.discriminatedUnion('shape', [
  z.strictObject({ shape: z.literal('box'), min: point, max: point }).refine((b) => b.min.every((v, i) => v < b.max[i]!), 'min must be below max'),
  z
    .strictObject({ shape: z.literal('cylinder'), axis: z.enum(['x', 'y', 'z']), radius: z.number().positive(), from: z.number(), to: z.number() })
    .refine((c) => c.from < c.to, 'from must be below to'),
]);
export type Solid = z.infer<typeof solid>;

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
  turnTable: lines('tilt', 'turn').min(1),
  message: line('message'),
  comment: line('comment'),
  stop: lines().min(1),
  spindleOn: lines('spindle').min(1),
  spindleOff: lines().min(1),
  useOffsets: lines('tool'),
  end: lines(),
});
export type Program = z.infer<typeof program>;

export const millSchema = z.strictObject({
  kind: z.literal('mill'),
  ...entry,
  maker: text,
  travel: z.strictObject({ x: range('length'), y: range('length'), z: range('length') }),
  /** A tilts the table about X, B turns it. */
  tilt: range('angle'),
  turn: range('angle'),
  maxFeed: positive('feed'),
  maxTurnRate: positive('turnRate'),
  spindle: range('spindle'),
  maxTableLoad: positive('mass'),
  /** The ways the table can hold a part up to the tool. One side is cut at a time. */
  sides: z.array(z.strictObject({ id, name: text, tilt: z.number(), turn: z.number(), unit: z.literal(units.angle), from })).min(1),
  /** From the spindle's face to the centre of rotation, with Z at 0. Gives the expected tool length offset. */
  spindleFace: positive('length'),
  /** Rough shapes for finding collisions, in machine axes measured from the centre of rotation. */
  shapes: z.strictObject({
    unit: z.literal(units.length),
    from,
    table: z.strictObject({ radius: z.number().positive(), thickness: z.number().positive() }),
    /** Measured from the middle of the spindle's face, upwards along Z. */
    spindle: z.array(solid).min(1),
    /** What tilts with the table but does not turn with it, drawn at no tilt. */
    platform: z.array(solid),
    /** What neither tilts nor turns, on the table's side. */
    drive: z.array(solid),
  }),
  /** Height of the centre of rotation above the table. Differs per machine, so the owner must confirm it. */
  tableOffset: positive('length'),
  /** Machine position where the table can turn without touching anything. */
  safePosition: z.strictObject({ x: amount('length'), y: amount('length'), z: amount('length') }),
  probe: z.strictObject({ maxDiameter: positive('length'), maxStickOut: positive('length') }),
  holders: z.array(id).min(1),
  controller: z.strictObject({
    fileExtension: z.string().regex(/^\.[a-z0-9]+$/),
    maxFileSize: positive('size'),
    /** The mill's own page, as seen from the computer it is plugged into. */
    pages: z.array(z.strictObject({ system: text, url: z.url(), from })).min(1),
    /** The mill may not wait at a tool change by itself, so the gcode carries its own stop. */
    toolChange: z.strictObject({
      stopCode: z.string().regex(/^M\d+$/),
      /** True once a program with a tool change has worked on a real mill. Until then a job gets one tool. */
      tested: z.boolean(),
    }),
    program,
    /** The mill's own server, for apps that can reach it. It is at the host of `pages`. Null when it has none. */
    link: z
      .strictObject({
        port: z.number().int().positive(),
        path: z.string().startsWith('/'),
        /** The standard login that the maker's own page uses. */
        login: z.strictObject({ user: text, password: text }),
        /** Largest piece of a file to send at once. */
        chunk: positive('size'),
        /** Characters in the longest line the controller reads. */
        longestLine: z.number().int().positive(),
        /** How to send a file, by software version. A version that is not listed is only read. */
        sending: z.array(
          z.strictObject({
            /** What the version starts with. */
            version: text,
            upload: text,
            mode: text,
            open: text,
            size: text,
            readBack: text,
            from,
          }),
        ),
        from,
      })
      .nullable(),
  }),
});
export type LinkSettings = NonNullable<z.infer<typeof millSchema>['controller']['link']>;

export const holderSchema = z.strictObject({
  kind: z.literal('holder'),
  ...entry,
  /** From the spindle face to the end of the collet nut. */
  length: positive('length'),
  nutRadius: positive('length'),
});

export const toolSchema = z.strictObject({
  kind: z.literal('tool'),
  ...entry,
  shape: z.enum(['flat-end-mill']),
  diameter: positive('length'),
  flutes: amount('count', z.number().int().positive()),
  cuttingLength: positive('length'),
  /** Of the smooth part above the cutting edges. */
  shankDiameter: positive('length'),
});

export const materialSchema = z.strictObject({
  kind: z.literal('material'),
  ...entry,
  density: positive('density'),
  /** Starting values. Chip and depth are for a tool of the reference diameter and scale with it. */
  cutting: z.strictObject({
    referenceDiameter: positive('length'),
    spindle: positive('spindle'),
    chipPerTooth: positive('chip'),
    depthPerPass: positive('length'),
    sidewaysStep: amount('share', z.number().positive().max(1)),
    rampAngle: amount('angle', z.number().positive().max(45)),
  }),
});

export const entrySchema = z.discriminatedUnion('kind', [millSchema, holderSchema, toolSchema, materialSchema]);

export type Mill = z.infer<typeof millSchema>;
export type Holder = z.infer<typeof holderSchema>;
export type Tool = z.infer<typeof toolSchema>;
export type Material = z.infer<typeof materialSchema>;
export type CatalogEntry = z.infer<typeof entrySchema>;
export type Source = z.infer<typeof sources>[string];
export type Amount = { value: number; unit: Unit; from: string };
export type Range = { min: number; max: number; unit: Unit; from: string };
