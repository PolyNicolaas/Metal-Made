import { cpSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** Two builds, because the code between the page and the app must be one plain script. The first also takes in the built web app. */
export default defineConfig(({ mode }) => {
  const preload = mode === 'preload';
  return {
    publicDir: false,
    build: {
      ssr: preload ? 'src/preload.ts' : 'src/main.ts',
      emptyOutDir: !preload,
      target: 'node24',
      rolldownOptions: { external: ['electron'], output: preload ? { format: 'cjs', entryFileNames: 'preload.cjs' } : { format: 'es', entryFileNames: 'main.js' } },
    },
    ssr: { noExternal: true },
    plugins: preload ? [] : [{ name: 'web-app', closeBundle: () => cpSync(here('../web/dist'), here('dist/web'), { recursive: true }) }],
  };
});
