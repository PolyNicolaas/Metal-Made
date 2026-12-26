import type { StepMesh, StepReader } from '@metal-made/import';

/**
 * Reads STEP away from the page, so the page keeps responding. The library is fetched only when the
 * first STEP file is opened. Each file gets a fresh worker, which also gives its memory back.
 */
export const stepReader: StepReader = (bytes) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./step-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<StepMesh[] | null>) => {
      worker.terminate();
      resolve(data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(bytes);
  });
