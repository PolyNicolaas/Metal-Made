import { writeGcode, type GcodeJob } from '@metal-made/gcode';
import { plan, type Plan, type PlanInput, type SidePlan } from '@metal-made/toolpath';

export interface PlanRequest {
  input: PlanInput;
  gcode: GcodeJob;
}
export interface PlanAnswer {
  plan: Omit<Plan, 'sides'> & { sides: Omit<SidePlan, 'heights'>[] };
  /** Null when the plan has a problem. */
  gcode: string | null;
}

self.onmessage = ({ data }: MessageEvent<PlanRequest>) => {
  const made = plan(data.input);
  const gcode = made.usable ? writeGcode(made, data.gcode) : null;
  const sides = made.sides.map(({ side, pose, path }) => ({ side, pose, path }));
  self.postMessage({ plan: { ...made, sides }, gcode } satisfies PlanAnswer);
};
