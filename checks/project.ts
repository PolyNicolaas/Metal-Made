import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));

/** Files matching a pattern, as paths from the top of the repository. */
export const find = (pattern: string) =>
  globSync(pattern, { cwd: root, exclude: (name) => /(^|\/)(node_modules|dist)$/.test(String(name)) })
    .map((f) => f.replaceAll('\\', '/'))
    .sort();
export const read = (file: string) => readFileSync(root + file, 'utf8');
export const readJson = (file: string): unknown => JSON.parse(read(file));

/** Code that ships, without tests. */
export const shippedCode = () => find('{packages,apps}/*/src/**/*.{ts,tsx}').filter((f) => !f.endsWith('.test.ts'));
export const catalogFiles = () => Object.fromEntries(find('catalog/**/*.json').map((f) => [f, readJson(f)]));

/** Sticks out further than a full collet allows, in millimetres. The checks of the moves need its reach, and the person can enter it too. */
export const LONG_REACH = 26;
