import {
  calibrate, CameraProblem, cardIn, findMarkers, measureBlank, practiceCamera, toGray,
  type BlankPicture, type HandMeasured, type Lens, type Markers, type PracticeCamera, type PrintScale, type ProblemCode,
} from '@metal-made/camera';
import type { Frame } from '@metal-made/connections';

let practice: PracticeCamera | undefined;
const now = (picture: Omit<Frame, 'takenAt'>): Frame => ({ ...picture, takenAt: Date.now() });

/** Work that takes too long for the page itself. */
const tasks = {
  markers: (frame: Frame) => findMarkers(frame),
  calibrate: (pictures: Markers[], lines: [number, number], width: number, height: number) => calibrate(pictures, lines, width, height),
  /** What measuring needs from one picture of the blank. */
  read(frame: Frame, print: PrintScale) {
    const gray = toGray(frame);
    const markers = findMarkers(frame, gray);
    return { gray, markers, card: cardIn(markers, print) };
  },
  measure: (lens: Lens, pictures: BlankPicture[], hand: HandMeasured) => measureBlank(lens, pictures, hand),
  practise(hand: Parameters<typeof practiceCamera>[0]) {
    practice = practiceCamera(hand);
    const { width, height, line, sheetPictures } = practice;
    return { width, height, line, sheetPictures };
  },
  practiceSheet: (i: number) => now(practice!.sheet(i)),
  practiceBlank: (tilt: number, turn: number) => now(practice!.blank(tilt, turn)),
};
export type Tasks = typeof tasks;
export interface TaskRequest {
  id: number;
  name: keyof Tasks;
  input: unknown[];
}
export type TaskAnswer = { id: number; output: unknown } | { id: number; problem: { code: ProblemCode; value: number } } | { id: number; error: string };

self.onmessage = ({ data: { id, name, input } }: MessageEvent<TaskRequest>) => {
  const send = (answer: TaskAnswer) => self.postMessage(answer);
  try {
    send({ id, output: (tasks[name] as (...input: unknown[]) => unknown)(...input) });
  } catch (e) {
    send(e instanceof CameraProblem ? { id, problem: { code: e.code, value: e.value } } : { id, error: String(e) });
  }
};
