import type { Matrix } from '@metal-made/toolpath';
import { z } from 'zod';

const above = z.number().positive().finite();
const spot = z.number().finite();
const id = z.string().min(1).nullable();
const nothing = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, null])) as Record<K, null>;
const matrix = z
  .array(z.number().finite())
  .length(9)
  .transform((m) => m as unknown as Matrix);

/** What the person measures on their own mill and blank. Null until they have. */
const measured = z.strictObject({
  tableOffset: above.nullable(),
  stockX: above.nullable(),
  stockY: above.nullable(),
  stockZ: above.nullable(),
  stockTop: above.nullable(),
  jawTop: above.nullable(),
  centreX: spot.nullable(),
  centreY: spot.nullable(),
  // added later, so jobs kept before then still open
  viseX: above.nullable().default(null),
  viseY: above.nullable().default(null),
  viseCentreX: spot.nullable().default(null),
  viseCentreY: spot.nullable().default(null),
});
/** What the person reads off to work out a number that can't be measured in one go. Null when they entered that number itself. */
const readings = z.strictObject({
  /** Gaps from the edges of the table to the vise. */
  tableLeft: spot.nullable(),
  tableRight: spot.nullable(),
  tableFront: spot.nullable(),
  tableBack: spot.nullable(),
  /** Gaps from the vise's sides to the blank. */
  blankLeft: spot.nullable(),
  blankFront: spot.nullable(),
});
/** The same for the length of a tool: a block of a known height, and the Z the mill shows when the tip touches it. */
const toolReadings = z.strictObject({ block: above.nullable(), touch: spot.nullable() });
/** Something else that is fixed to the table, as a box that stands on it. */
const clamp = z.strictObject({
  id: z.string().min(1),
  /** Null until the person measured it. There is no guess for these. */
  x: above.nullable(),
  y: above.nullable(),
  top: above.nullable(),
  centreX: spot.nullable(),
  centreY: spot.nullable(),
  /** From the left and the front edge of the table to its nearest side. The middle is worked out from these. Added later, so older jobs only have the middle. */
  left: spot.nullable().default(null),
  front: spot.nullable().default(null),
});
/** Tasks of the setup that the person says are done. */
const done = z.strictObject({ ready: z.boolean(), mount: z.boolean(), level: z.boolean(), clamp: z.boolean(), extras: z.boolean().default(false), touch: z.boolean().default(false) });
/** What the mill showed when the tool touched each face of the clamped blank. `level` is the top again, with the table on edge. */
const touch = z.strictObject({
  /** The place in the job of the tool that touches. */
  tool: z.number().int().nonnegative(),
  /** Thickness of the paper between the tool and the blank. */
  paper: above.nullable(),
  top: spot.nullable(),
  left: spot.nullable(),
  right: spot.nullable(),
  front: spot.nullable(),
  back: spot.nullable(),
  level: spot.nullable(),
});

/** Cutting values the person changed. Null follows the material and tool. */
export const cutting = z.strictObject({
  spindle: above.nullable(),
  feed: above.nullable(),
  plunge: above.nullable(),
  depthPerPass: above.nullable(),
  sidewaysStep: above.max(1).nullable(),
  rampAngle: above.max(45).nullable(),
  // added later, so jobs kept before then still open
  /** What the rough passes leave for the finishing pass. */
  leaveWalls: above.nullable().default(null),
  leaveFlats: above.nullable().default(null),
  finishDepth: above.nullable().default(null),
  finishStep: above.max(1).nullable().default(null),
});

const noReadings = nothing(Object.keys(readings.shape) as Reading[]);
const noToolReadings = nothing(Object.keys(toolReadings.shape) as ToolReading[]);
const nothingDone: z.infer<typeof done> = { ready: false, mount: false, level: false, clamp: false, extras: false, touch: false };

export type Touches = z.infer<typeof touch>;
export type TouchKey = Exclude<keyof Touches, 'tool' | 'paper'>;
/** In the order they are touched, so that the table turns only once. */
export const touchKeys: readonly TouchKey[] = ['top', 'left', 'right', 'front', 'back', 'level'];
export const untouched: Touches = { tool: 0, paper: null, ...nothing(touchKeys) };

/** One tool of the job. Null follows the app's suggestion. */
const jobTool = z.strictObject({
  toolId: id,
  holderId: id,
  /** Its place in the mill's tool list. */
  number: z.number().int().positive().nullable(),
  measured: z.strictObject({ stickOut: above.nullable(), offset: spot.nullable() }),
  cutting,
  // added later, so jobs kept before then still open
  readings: toolReadings.default(noToolReadings),
  /** Whether the person says it is in its holder, and the holder in the mill. */
  fitted: z.boolean().default(false),
});
export type Clamp = z.infer<typeof clamp>;
export type ClampMeasurement = Exclude<keyof Clamp, 'id'>;
export type Reading = keyof z.infer<typeof readings>;
export type ToolReading = keyof z.infer<typeof toolReadings>;
export type SetupTask = keyof z.infer<typeof done>;
export type JobTool = z.infer<typeof jobTool>;
export type ToolMeasurement = keyof JobTool['measured'];

/** Ways to a better cut, each of which the person can turn on or off. */
const improve = z.strictObject({
  /** Leave a post of extra material between the part and the vise. */
  post: z.boolean(),
  /** Turn the part in small steps between the sides. */
  steps: z.boolean(),
  /** Say how to lay the part, and which sides and tool suit it. */
  advice: z.boolean(),
  /** Warn about details that the tools can't make. */
  details: z.boolean(),
  postWidth: above.nullable(),
  postHeight: above.nullable().default(null),
  stepAngle: above.max(90).nullable(),
  // added later, so jobs kept before then still open
  /** Tilt the part for slanted faces and holes. Off until the person asks for it, for each part again. */
  angled: z.boolean().default(false),
  /** Angled sides the person doesn't want. */
  skipAngles: z.array(z.string()).default([]),
  /** End with a light pass while the table turns. Off until the person asks for it, for each part again. */
  around: z.boolean().default(false),
  /** Cut the underside first, and then turn the blank over. Off until the person asks for it, for each part again. */
  under: z.boolean().default(false),
  /** Stop a job when a thin place in the part itself gives way. On again for each new part, because it is there for safety. */
  thin: z.boolean().default(true),
});
export type Improvement = 'post' | 'steps' | 'advice' | 'details' | 'angled' | 'around' | 'under' | 'thin';
const noImprovement: z.infer<typeof improve> = { post: false, steps: false, advice: true, details: true, postWidth: null, postHeight: null, stepAngle: null, angled: false, skipAngles: [], around: false, under: false, thin: true };

/** The person's choices for one job. It holds only what they chose, never what the app worked out. */
export const jobSchema = z.strictObject({
  materialId: id,
  /** In the order they are used. */
  tools: z.array(jobTool).min(1),
  /** How the part was turned from the way it was drawn. */
  turned: matrix,
  /** Sides cut after the one from above. */
  sideIds: z.array(z.string()),
  finish: z.boolean(),
  measured,
  // added later, so jobs kept before then still open
  improve: improve.default(noImprovement),
  /** Whether the app still has to look at the part, and turn on what gives it a safer and cleaner cut. */
  asAdvised: z.boolean().default(true),
  readings: readings.default(noReadings),
  done: done.default(nothingDone),
  /** Whether the person says that the opened part looks right and has the right size. */
  confirmed: z.boolean().default(false),
  /** What holds a round bar. Null for a block in the vise. */
  fixtureId: id.default(null),
  /** What the vise's own box leaves out, such as clamps, screws and handles. */
  clamps: z.array(clamp).default([]),
  touch: touch.default(untouched),
});
export type Job = z.infer<typeof jobSchema>;
export type Measurement = keyof Job['measured'];
export type CuttingValue = keyof JobTool['cutting'];

export const measurements = Object.keys(measured.shape) as Measurement[];
export const clampMeasurements = ['x', 'y', 'top', 'left', 'front'] as const satisfies (keyof Clamp)[];
export const toolMeasurements = Object.keys(jobTool.shape.measured.shape) as ToolMeasurement[];
export const cuttingValues = Object.keys(cutting.shape) as CuttingValue[];
/** Those that only matter with a finishing pass. */
export const finishingValues: CuttingValue[] = ['leaveWalls', 'leaveFlats', 'finishDepth', 'finishStep'];

export const emptyTool: JobTool = { toolId: null, holderId: null, number: null, measured: nothing(toolMeasurements), cutting: nothing(cuttingValues), readings: noToolReadings, fitted: false };

export const emptyJob: Job = {
  materialId: null,
  tools: [emptyTool],
  turned: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  sideIds: [],
  finish: true,
  measured: nothing(measurements),
  improve: noImprovement,
  asAdvised: true,
  readings: noReadings,
  done: nothingDone,
  confirmed: false,
  fixtureId: null,
  clamps: [],
  touch: untouched,
};

/** The same job without what the improvements change about the cut. */
export const plainCut = (job: Job): Job => ({ ...job, improve: { ...noImprovement, advice: job.improve.advice, details: job.improve.details, thin: job.improve.thin } });

/** The same job with the part turned. The blank's sizes and place were for the way it lay before, but a bar is still the same bar. */
export const laid = (job: Job, turned: Matrix): Job => ({
  ...job,
  turned,
  improve: { ...job.improve, skipAngles: [] },
  measured: {
    ...job.measured,
    ...(job.fixtureId === null && { stockX: null, stockY: null, stockZ: null }),
    stockTop: null,
    centreX: null,
    centreY: null,
  },
  readings: { ...job.readings, blankLeft: null, blankFront: null },
  done: { ...job.done, clamp: false, extras: false, touch: false },
  touch: untouched,
});

/** The same place in the job for another tool. The old one's length and speeds would be wrong for it. */
export const otherTool = (own: JobTool, toolId: string): JobTool => (toolId === own.toolId ? own : { ...emptyTool, toolId, holderId: own.holderId, number: own.number });
/** The same tool in another holder, which gives it another length. */
export const otherHolder = (own: JobTool, holderId: string): JobTool => (holderId === own.holderId ? own : { ...emptyTool, toolId: own.toolId, holderId, number: own.number, cutting: own.cutting });

/** Another part needs another blank. What belongs to the mill and tools stays. */
export const forNewPart = (job: Job): Job => ({
  ...job,
  confirmed: false,
  turned: emptyJob.turned,
  sideIds: [],
  improve: { ...plainCut(job).improve, thin: true },
  asAdvised: true,
  measured: { ...job.measured, stockX: null, stockY: null, stockZ: null, stockTop: null, jawTop: null, centreX: null, centreY: null },
  readings: { ...job.readings, blankLeft: null, blankFront: null },
  done: { ...job.done, ready: false, level: false, clamp: false, extras: false, touch: false },
  touch: untouched,
});

/** The same job with a round bar in this fixture, or with a block in the vise. Whatever holds the blank has to be mounted and measured again. */
export const heldIn = (job: Job, fixtureId: string | null): Job =>
  fixtureId === job.fixtureId
    ? job
    : {
        ...job,
        fixtureId,
        improve: { ...job.improve, ...(fixtureId !== null && { under: false }) },
        measured: { ...nothing(measurements), tableOffset: job.measured.tableOffset },
        readings: noReadings,
        done: { ...job.done, mount: false, level: false, clamp: false, extras: false, touch: false },
        clamps: [],
        touch: untouched,
      };

/** Another mill has its own sides, table and tool lengths. What belongs to the part and the cut stays. */
export const forNewMill = (job: Job): Job => ({
  ...job,
  sideIds: [],
  asAdvised: true,
  measured: { ...emptyJob.measured, stockX: job.measured.stockX, stockY: job.measured.stockY, stockZ: job.measured.stockZ },
  tools: job.tools.map((t) => ({ ...emptyTool, toolId: t.toolId })),
  fixtureId: null,
  readings: noReadings,
  done: nothingDone,
  clamps: [],
  touch: untouched,
});

/** Before a job could have several tools, its one tool was spread over the job. */
function withTools(job: Record<string, unknown>): unknown {
  if (!('toolId' in job)) return job;
  const { toolId, holderId, toolNumber, cutting, measured, ...rest } = job;
  const { stickOut, toolOffset, ...blank } = measured as Record<string, unknown>;
  return { ...rest, measured: blank, tools: [{ toolId, holderId, number: toolNumber, measured: { stickOut, offset: toolOffset }, cutting }] };
}

/** A kept job, or null when it was written by another version and no longer makes sense. */
export function readJob(text: string | null): Job | null {
  if (!text) return null;
  try {
    return jobSchema.parse(withTools(JSON.parse(text)));
  } catch {
    return null;
  }
}
