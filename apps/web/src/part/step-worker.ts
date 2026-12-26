import type { StepMesh } from '@metal-made/import';
import load from 'occt-import-js';
import wasm from 'occt-import-js/dist/occt-import-js.wasm?url';
import settings from '../config/import.json';

self.onmessage = async ({ data }: MessageEvent<Uint8Array>) => {
  const reader = await load({ locateFile: () => wasm });
  const result = reader.ReadStepFile(data, {
    linearUnit: 'millimeter',
    linearDeflectionType: 'absolute_value',
    linearDeflection: settings.step.maxDeviation,
    angularDeflection: settings.step.maxAngle,
  });
  const meshes: StepMesh[] | null = result.success
    ? (result.meshes ?? []).map((m) => ({ name: m.name ?? '', positions: m.attributes.position.array, indices: m.index.array }))
    : null;
  self.postMessage(meshes);
};
// a rejected promise does not reach the page's error handler by itself
self.addEventListener('unhandledrejection', (e) => {
  throw e.reason;
});
