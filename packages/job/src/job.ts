import type { Matrix } from '@metal-made/toolpath';
import { z } from 'zod';

const above = z.number().positive().finite();
const spot = z.number().finite();
const id = z.string().min(1).nullable();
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
/** Cutting values the person changed. Null follows the material and tool. */
const cutting = z.strictObject({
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

/** One tool of the job. Null follows the app's suggestion. */
const jobTool = z.strictObject({
  toolId: id,
  holderId: id,
  /** Its place in the mill's tool list. */
  number: z.number().int().positive().nullable(),
  measured: z.strictObject({ stickOut: above.nullable(), offset: spot.nullable() }),
  cutting,
});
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
});
export type Improvement = 'post' | 'steps' | 'advice' | 'details';
const noImprovement: z.infer<typeof improve> = { post: false, steps: false, advice: true, details: true, postWidth: null, postHeight: null, stepAngle: null };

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
});
export type Job = z.infer<typeof jobSchema>;
export type Measurement = keyof Job['measured'];
export type CuttingValue = keyof JobTool['cutting'];

const nothing = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, null])) as Record<K, null>;
export const measurements = Object.keys(measured.shape) as Measurement[];
export const toolMeasurements = Object.keys(jobTool.shape.measured.shape) as ToolMeasurement[];
export const cuttingValues = Object.keys(cutting.shape) as CuttingValue[];
/** Those that only matter with a finishing pass. */
export const finishingValues: CuttingValue[] = ['leaveWalls', 'leaveFlats', 'finishDepth', 'finishStep'];

export const emptyTool: JobTool = { toolId: null, holderId: null, number: null, measured: nothing(toolMeasurements), cutting: nothing(cuttingValues) };

export const emptyJob: Job = {
  materialId: null,
  tools: [emptyTool],
  turned: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  sideIds: [],
  finish: true,
  measured: nothing(measurements),
  improve: noImprovement,
  asAdvised: true,
};

/** The same job without what the improvements change about the cut. */
export const plainCut = (job: Job): Job => ({ ...job, improve: { ...noImprovement, advice: job.improve.advice, details: job.improve.details } });

/** The same job with the part turned. The blank's sizes were for the way it lay before. */
export const laid = (job: Job, turned: Matrix): Job => ({ ...job, turned, measured: { ...job.measured, stockX: null, stockY: null, stockZ: null, stockTop: null } });

/** Another part needs another blank. What belongs to the mill and tools stays. */
export const forNewPart = (job: Job): Job => ({
  ...job,
  turned: emptyJob.turned,
  sideIds: [],
  improve: plainCut(job).improve,
  asAdvised: true,
  measured: { ...job.measured, stockX: null, stockY: null, stockZ: null, stockTop: null, jawTop: null, centreX: null, centreY: null },
});

/** Another mill has its own sides, table and tool lengths. What belongs to the part and the cut stays. */
export const forNewMill = (job: Job): Job => ({
  ...job,
  sideIds: [],
  asAdvised: true,
  measured: { ...emptyJob.measured, stockX: job.measured.stockX, stockY: job.measured.stockY, stockZ: job.measured.stockZ },
  tools: job.tools.map((t) => ({ ...emptyTool, toolId: t.toolId })),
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
