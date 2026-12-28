import type { PlanStep } from '@metal-made/toolpath';

/** What the app was doing when it failed. */
export type Doing = { doing: 'advice' } | { doing: 'plan'; step?: PlanStep } | { doing: 'gcode' } | { doing: 'simulate' };
/** Why some work never finished, as far as the app can tell. */
export interface Failure {
  kind: 'load' | 'offline' | 'memory' | 'other';
  during: Doing;
  /** The browser's own words, for whoever looks into it. */
  detail: string;
}

/** Every browser has its own words for too little memory. */
const NO_MEMORY = /memory|allocat|array (?:buffer )?(?:length|size)|length out of range|call stack|too much recursion/i;

export const inWords = (error: unknown): string => (error instanceof Error ? `${error.name}: ${error.message}` : String(error));
export const failureFrom = (error: unknown, during: Doing): Failure => {
  const detail = inWords(error);
  return { kind: NO_MEMORY.test(detail) ? 'memory' : 'other', during, detail };
};
/** Whether another go can't help until the page is loaded again. */
export const needsReload = ({ kind }: Failure) => kind === 'load' || kind === 'offline';
