import type text from './config/text.json';

export type StepId = keyof typeof text.steps;
export type PartId = keyof typeof text.workflow.parts;

export interface WorkflowPart {
  id: PartId;
  built?: true;
  needsMill?: true;
}

/** Every part of the job, in order. What works on this device is decided from the connections, not here. */
export const workflow: { step: StepId; parts: WorkflowPart[] }[] = [
  { step: 'part', parts: [{ id: 'open-design', built: true }, { id: 'check-fit', built: true }] },
  { step: 'plan', parts: [{ id: 'choose-stock', built: true }, { id: 'make-toolpath', built: true }] },
  { step: 'setup', parts: [{ id: 'measure', built: true }, { id: 'camera-check', built: true }, { id: 'camera-guide', needsMill: true }] },
  { step: 'simulate', parts: [{ id: 'simulate', built: true }, { id: 'find-problems', built: true }] },
  {
    step: 'make',
    parts: [
      { id: 'save-gcode', built: true },
      { id: 'send-gcode', built: true, needsMill: true },
      { id: 'mill-status', built: true, needsMill: true },
      { id: 'mill-control', needsMill: true },
      { id: 'cut-pictures', built: true },
      { id: 'camera-stop', needsMill: true },
    ],
  },
];
