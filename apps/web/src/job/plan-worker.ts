import { writeFiles, type GcodeJob } from '@metal-made/gcode';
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
  /** The same gcode as the mill takes it: in more than one file when it is over the largest size. */
  files: string[];
}
export interface SimulatedJob {
  input: SimulatorInput;
  result: Simulation;
}
export type WorkerMessage = { planned: PlanAnswer } | { simulated: SimulatedJob };

const send = (message: WorkerMessage) => self.postMessage(message);

self.onmessage = ({ data }: MessageEvent<PlanRequest>) => {
  const made = plan(data.input);
  const files = made.usable ? writeFiles(made, data.gcode) : [];
  const gcode = files.length ? files.join('') : null;
  const sides = made.sides.map(({ tool, side, view, path }) => ({ tool, side, view, path }));
  send({ planned: { plan: { ...made, sides }, gcode, files } });
  if (gcode === null) return;
  // only the text goes in, so the simulator checks the plan instead of repeating it
  const input = simulatorInput(data.settled, made);
  send({ simulated: { input, result: simulate(files, input) } });
};
