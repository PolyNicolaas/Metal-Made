import { CameraProblem } from '@metal-made/camera';
import type { TaskAnswer, TaskRequest, Tasks } from './camera-worker';

/** Runs camera work away from the page. The worker starts with the first question. */
export function cameraWorker() {
  let worker: Worker | undefined;
  let last = 0;
  const waiting = new Map<number, { done: (output: never) => void; failed: (reason: Error) => void }>();
  const start = () => {
    const made = new Worker(new URL('./camera-worker.ts', import.meta.url), { type: 'module' });
    made.onmessage = ({ data }: MessageEvent<TaskAnswer>) => {
      const { done, failed } = waiting.get(data.id)!;
      waiting.delete(data.id);
      if ('output' in data) done(data.output as never);
      else failed('problem' in data ? new CameraProblem(data.problem.code, data.problem.value) : new Error(data.error));
    };
    made.onerror = (e) => {
      for (const { failed } of waiting.values()) failed(new Error(e.message));
      waiting.clear();
      // a worker that broke never answers again, so the next question gets a new one
      made.terminate();
      worker = undefined;
    };
    return made;
  };
  return <K extends keyof Tasks>(name: K, ...input: Parameters<Tasks[K]>) =>
    new Promise<ReturnType<Tasks[K]>>((done, failed) => {
      worker ??= start();
      waiting.set(++last, { done, failed });
      worker.postMessage({ id: last, name, input } satisfies TaskRequest);
    });
}
