import { expect, it } from 'vitest';
import { find, read, readJson, shippedCode } from './project';

const IMPORT = /^\s*(?:(?:import|export)\b[^'"]*?\bfrom\s*|import\s*)['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gm;
const imports = (code: string) => [...code.matchAll(IMPORT)].map((m) => (m[1] ?? m[2])!);
const packageName = (path: string) => path.split('/').slice(0, path.startsWith('@') ? 2 : 1).join('/');
const manifest = (folder: string) => readJson(`${folder}/package.json`) as { name: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
/** The desktop app is bundled whole, so its builder wants everything under devDependencies. It alone runs outside a page. */
const DESKTOP = 'electron';
const folderOf = (file: string) => file.split('/').slice(0, 2).join('/');

it('finds every way to import', () => {
  const code = `import a from 'a';\nimport {\n  b,\n} from 'b';\nexport * from 'c';\nimport 'd';\nconst e = await import('e');\n// key "from" here`;
  expect(imports(code)).toEqual(['a', 'b', 'c', 'd', 'e']);
});

it.each(shippedCode())('%s only uses modules its package lists', (file) => {
  const { dependencies = {}, devDependencies = {} } = manifest(folderOf(file));
  const desktop = DESKTOP in devDependencies;
  const listed = Object.keys({ ...dependencies, ...(desktop && devDependencies) });
  const used = imports(read(file)).filter((i) => !i.startsWith('.') && !(desktop && i.startsWith('node:'))).map(packageName);
  expect(used.filter((u) => !listed.includes(u))).toEqual([]);
});

it.each(shippedCode())('%s does not reach into another package by path', (file) => {
  const depth = file.split('/').length - 3; // folders between the package's top and this file
  const outside = imports(read(file)).filter((i) => (i.match(/\.\.\//g) ?? []).length > depth);
  expect(outside).toEqual([]);
});

it('shared packages never depend on an app', () => {
  const apps = find('apps/*/package.json').map((f) => manifest(folderOf(f)).name);
  for (const file of find('packages/*/package.json')) {
    expect(Object.keys(manifest(folderOf(file)).dependencies ?? {}).filter((d) => apps.includes(d))).toEqual([]);
  }
});
