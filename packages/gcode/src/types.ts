import type { Mill } from '@metal-made/catalog';

export interface GcodeTool {
  number: number;
  name: string;
  stickOut: number;
  /** The length offset that the mill must have for it. */
  offset: number;
  /** `link` is for going back over cleared ground. */
  cutting: { spindle: number; feed: number; plunge: number; link?: number };
}

export interface GcodeJob {
  /** Name of the part, as the person knows it. */
  part: string;
  mill: Mill;
  materialName: string;
  tools: GcodeTool[];
  stock: { size: [number, number, number]; centre: [number, number]; top: number };
  tableOffset: number;
  /** How many measurements nobody has made yet. */
  guesses: number;
  /** Whether nobody has cut this material with these paths yet. */
  beta?: boolean;
  /** Which of two programs this is, when the part is also cut from below. The blank is turned over between them. */
  half?: 'under' | 'turned';
  /** Runs through the job with the spindle off, above the blank. */
  practice?: boolean;
}
