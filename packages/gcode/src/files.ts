import type { Plan } from '@metal-made/toolpath';
import { inPieces } from './pieces';
import { writeProgram } from './program';
import type { GcodeJob } from './types';
import rules from './rules.json';

const FILL = rules.files.fill; // of the largest file, because the pieces never come out equally long
const MOST_FILES = rules.files.mostFiles;

/**
 * Writes a plan as gcode, in as many files as the mill needs to accept their size. They run one after the other with the
 * blank left where it is, and each one checks the setup again.
 */
export function writeFiles(plan: Plan, job: GcodeJob): string[] {
  const most = job.mill.controller.maxFileSize.value;
  const whole = writeProgram(plan, job, plan.sides);
  for (let count = Math.ceil(whole.length / (most * FILL)); whole.length > most && count <= MOST_FILES; count++) {
    const pieces = inPieces(plan.sides, count);
    const files = pieces.map((sides, i) => writeProgram(i + 1 < pieces.length ? { ...plan, around: null } : plan, job, sides, { file: i + 1, files: pieces.length }));
    if (files.every((f) => f.length <= most)) return files;
  }
  return [whole];
}

/** Writes a plan as one program, whatever its size. */
export const writeGcode = (plan: Plan, job: GcodeJob): string => writeProgram(plan, job, plan.sides);
