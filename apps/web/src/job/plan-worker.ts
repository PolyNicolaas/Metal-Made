import { writeGcode, type GcodeJob } from '@metal-made/gcode';
import { simulatorInput, type SettledJob } from '@metal-made/job';
import { simulate, type Simulation, type SimulatorInput } from '@metal-made/simulator';
import { plan, type Plan, type PlanInput, type SidePlan } from '@metal-made/toolpath';

export interface PlanRequest {
  input: PlanInput;
  gcode: GcodeJob;
  settled: SettledJob;
}
export interface PlanAnswer {
  plan: Omit<Plan, 'sides'> & { sides: Omit<SidePlan, 'heights'>[] };
  /** Null when the plan has a problem. */
  gcode: string | null;
}
export interface SimulatedJob {
  input: SimulatorInput;
  result: Simulation;
}
export type WorkerMessage = { planned: PlanAnswer } | { simulated: SimulatedJob };

const send = (message: WorkerMessage) => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<PlanRequest>) => {
  const made = plan(data.input);
  const gcode = made.usable ? writeGcode(made, data.gcode) : null;
  const sides = made.sides.map(({ tool, side, pose, path }) => ({ tool, side, pose, path }));
  send({ planned: { plan: { ...made, sides }, gcode } });
  if (gcode === null) return;
  // only the text goes in, so the simulator checks the plan instead of repeating it
  const input = simulatorInput(data.settled, made);
  send({ simulated: { input, result: simulate(gcode, input) } });
};
