import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import app from './src/config/app.json' with { type: 'json' };

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** The licence texts of everything that ships inside the app, which those licences ask for. */
function licences(): string {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const own = [`${root}/apps/web`, ...readdirSync(`${root}/packages`).map((p) => `${root}/packages/${p}`)];
  const used = own.flatMap((folder) => Object.keys((JSON.parse(readFileSync(`${folder}/package.json`, 'utf8')) as { dependencies?: object }).dependencies ?? {}));
  const texts = [...new Set(used)].sort().flatMap((name) => {
    const folder = `${root}/node_modules/${name}`;
    return ['', '/dist'].flatMap((sub) =>
      existsSync(folder + sub)
        ? readdirSync(folder + sub)
            .filter((f) => /^licen[cs]e/i.test(f))
            .map((f) => `${name}\n${'='.repeat(name.length)}\n\n${readFileSync(`${folder}${sub}/${f}`, 'utf8')}`)
        : [],
    );
  });
  return texts.join('\n\n');
}

export default defineConfig({
  base: './', // relative links, so the app works under any address
  server: { fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
  build: { chunkSizeWarningLimit: 1500 }, // the 3D library is most of it
  worker: { format: 'es' },
  plugins: [
    react(),
    {
      name: 'app-details',
      transformIndexHtml: (html) => html.replace('%APP_NAME%', escape(app.name)).replace('%APP_DESCRIPTION%', escape(app.description)),
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: app.licences, source: licences() });
      },
    },
  ],
});
