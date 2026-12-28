import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import app from './src/config/app.json' with { type: 'json' };

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** The licence texts of everything that ships inside the app, which those licences ask for. */
function licences(): string {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const own = [`${root}/apps/web`, ...readdirSync(`${root}/packages`).map((p) => `${root}/packages/${p}`)];
  const used = own.flatMap((folder) => Object.keys((JSON.parse(readFileSync(`${folder}/package.json`, 'utf8')) as { dependencies?: object }).dependencies ?? {}));
  const texts = [...new Set(used)].sort().flatMap((name) => {
    if (own.some((f) => (JSON.parse(readFileSync(`${f}/package.json`, 'utf8')) as { name: string }).name === name)) return [];
    const folder = `${root}/node_modules/${name}`;
    const title = `${name}\n${'='.repeat(name.length)}\n\n`;
    const found = ['', '/dist'].flatMap((sub) =>
      existsSync(folder + sub)
        ? readdirSync(folder + sub)
            .filter((f) => /^licen[cs]e/i.test(f))
            .map((f) => `${title}${readFileSync(`${folder}${sub}/${f}`, 'utf8')}`)
        : [],
    );
    if (found.length) return found;
    // some packages only name their licence, so its text is kept in this repository
    return `${title}${readFileSync(`${root}/licences/${name}.txt`, 'utf8')}`;
  });
  return texts.join('\n\n');
}

/** Written for plain script tags and Node, so a bundler can't tell what it exports. */
const SCRIPT_PACKAGE = 'js-aruco2';
const scriptPackage = (): Plugin => ({
  name: 'script-package',
  transform(code, id) {
    if (!id.includes(`/node_modules/${SCRIPT_PACKAGE}/`)) return null;
    return {
      code: code
        .replace(/^var (\w+) = this\.\1 \|\| require\('(.+)'\)\.\1;$/m, "import { $1 } from '$2.js';")
        .replace(/^this\.(\w+) = \1;$/m, 'export { $1 };'),
      map: null,
    };
  },
});

/** Which build this is, for the details that a person sends when something fails. */
process.env.VITE_BUILD = process.env.GITHUB_SHA?.slice(0, 7) ?? 'local';

export default defineConfig({
  base: './', // relative links, so the app works under any address
  server: { fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
  build: { chunkSizeWarningLimit: 1500 }, // the 3D library is most of it
  worker: { format: 'es', plugins: () => [scriptPackage()] },
  optimizeDeps: { exclude: [SCRIPT_PACKAGE] },
  plugins: [
    scriptPackage(),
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
