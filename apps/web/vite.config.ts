import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import app from './src/config/app.json' with { type: 'json' };

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

export default defineConfig({
  base: './', // relative links, so the app works under any address
  server: { fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
  plugins: [
    react(),
    {
      name: 'app-details',
      transformIndexHtml: (html) => html.replace('%APP_NAME%', escape(app.name)).replace('%APP_DESCRIPTION%', escape(app.description)),
    },
  ],
});
