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
  stickOut: above.nullable(),
  toolOffset: spot.nullable(),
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
});

/** The person's choices for one job. It holds only what they chose, never what the app worked out. */
export const jobSchema = z.strictObject({
  materialId: id,
  toolId: id,
  holderId: id,
  toolNumber: z.number().int().positive().nullable(),
  /** How the part was turned from the way it was drawn. */
  turned: matrix,
  /** Sides cut after the one from above. */
  sideIds: z.array(z.string()),
  finish: z.boolean(),
  measured,
  cutting,
});
export type Job = z.infer<typeof jobSchema>;
export type Measurement = keyof Job['measured'];
export type CuttingValue = keyof Job['cutting'];

const nothing = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, null])) as Record<K, null>;
export const measurements = Object.keys(measured.shape) as Measurement[];
export const cuttingValues = Object.keys(cutting.shape) as CuttingValue[];

export const emptyJob: Job = {
  materialId: null,
  toolId: null,
  holderId: null,
  toolNumber: null,
  turned: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  sideIds: [],
  finish: true,
  measured: nothing(measurements),
  cutting: nothing(cuttingValues),
};

/** Another part needs another blank. What belongs to the mill and tool stays. */
export const forNewPart = (job: Job): Job => ({
  ...job,
  turned: emptyJob.turned,
  sideIds: [],
  measured: { ...job.measured, stockX: null, stockY: null, stockZ: null, stockTop: null, jawTop: null, centreX: null, centreY: null },
});

/** A kept job, or null when it was written by another version and no longer makes sense. */
export function readJob(text: string | null): Job | null {
  if (!text) return null;
  try {
    return jobSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}
