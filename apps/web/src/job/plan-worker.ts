import { writeFiles, writePractice, type GcodeJob } from '@metal-made/gcode';
import { simulatorInput, underInput, type SettledJob } from '@metal-made/job';
import { simulate, type Simulation, type SimulatorInput } from '@metal-made/simulator';
import { plan, type Plan, type PlanInput, type SidePlan } from '@metal-made/toolpath';
import { canRun } from './programs';
import { answerWith } from './run-worker';

export interface PlanRequest {
  input: PlanInput;
  gcode: GcodeJob;
  settled: SettledJob;
}
export interface ProgramAnswer {
  plan: Omit<Plan, 'sides'> & { sides: Omit<SidePlan, 'heights'>[] };
  /** Null when the plan has a problem. */
  gcode: string | null;
  /** The same gcode as the mill takes it: in more than one file when it is over the largest size. */
  files: string[];
}
export interface PlanAnswer extends ProgramAnswer {
  /** The program that cuts the underside, to run before this one. */
  under: ProgramAnswer | null;
}
export interface SimulatedProgram {
  input: SimulatorInput;
  result: Omit<Simulation, 'left'>;
  /** The same program without a cut, above the blank. Null when even that would hit something. */
  practice: { gcode: string; seconds: number } | null;
}
export interface SimulatedJob extends SimulatedProgram {
  under: SimulatedProgram | null;
}
export type WorkerMessage = { planned: PlanAnswer } | { simulated: SimulatedJob };

const send = (message: WorkerMessage) => self.postMessage(message);

answerWith<PlanRequest>({ doing: 'plan' }, ({ input, gcode: job, settled }, starts) => {
  const made = plan(input, (step) => starts({ doing: 'plan', step }));
  const first = made.usable ? underInput(settled, input, made) : null;
  const below = first && plan(first, (step) => starts({ doing: 'plan', step }));
  starts({ doing: 'gcode' });
  const write = (made: Plan, half?: GcodeJob['half']): ProgramAnswer => {
    const files = made.usable ? writeFiles(made, half ? { ...job, half } : job) : [];
    const sides = made.sides.map(({ tool, side, view, path }) => ({ tool, side, view, path }));
    return { plan: { ...made, sides }, gcode: files.length ? files.join('') : null, files };
  };
  const answer: PlanAnswer = { ...write(made, below ? 'turned' : undefined), under: below && write(below, 'under') };
  send({ planned: answer });
  if (!canRun(answer)) return;
  starts({ doing: 'simulate' });
  // only the text goes in, so the simulator checks the plan instead of repeating it
  const run = (files: string[], input: SimulatorInput, made: Plan, half?: GcodeJob['half']) => {
    const { left, ...result } = simulate(files, input);
    const gcode = writePractice(made, half ? { ...job, half } : job);
    // it never touches the blank, so what an earlier program took from it makes no difference
    const { issues, seconds } = simulate(gcode, { ...input, before: null, goesOn: true });
    return { left, program: { input, result, practice: issues.some((i) => i.level === 'problem') ? null : { gcode, seconds } } };
  };
  const under = below && run(answer.under!.files, { ...simulatorInput(settled, below), goesOn: true }, below, 'under');
  const { program } = run(answer.files, { ...simulatorInput(settled, made), before: under ? under.left : null }, made, below ? 'turned' : undefined);
  // what the first one left has done its work, and is large
  send({ simulated: { ...program, input: { ...program.input, before: null }, under: under && under.program } });
});
