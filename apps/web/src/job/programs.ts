import type { PlanAnswer, SimulatedJob } from './plan-worker';

/** Whether every program of the job became gcode. */
export const canRun = ({ gcode, under }: PlanAnswer): boolean => gcode !== null && under?.gcode !== null;

/** The programs of a job in the order they run. */
export const inOrder = <T extends object>(job: T & { under: T | null }): T[] => (job.under ? [job.under, job] : [job]);

export const hasProblem = (job: SimulatedJob): boolean => inOrder(job).some(({ result }) => result.issues.some((i) => i.level === 'problem'));
