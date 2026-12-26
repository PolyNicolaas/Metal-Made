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
    toolChange: z
      .strictObject({
        /** How gcode may be split. "tested" means it has worked on a real mill of this type. */
        modes: z.array(z.strictObject({ mode: z.enum(['file-per-tool', 'single-file']), tested: z.boolean() })).min(1),
        default: z.enum(['file-per-tool', 'single-file']),
      })
      .refine((t) => t.modes.some((m) => m.mode === t.default), 'default must be one of the modes'),
  }),
});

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
