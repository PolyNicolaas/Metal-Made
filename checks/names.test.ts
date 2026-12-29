import { loadCatalog } from '@metal-made/catalog';
import { expect, it } from 'vitest';
import app from '../apps/web/src/config/app.json' with { type: 'json' };
import { catalogFiles, read, shippedCode } from './project';

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Names that belong in the catalog or the app's config, never in code. */
function reservedNames(): string[] {
  const { mills, holders, fixtures, tools, materials } = loadCatalog(catalogFiles());
  return [
    app.name,
    ...[...mills, ...holders, ...fixtures, ...tools, ...materials].flatMap((e) => [e.id, e.name]),
    ...mills.flatMap((m) => [m.maker, m.maker.split(' ')[0]!, m.controller.fileExtension, ...m.controller.pages.map((p) => p.url)]),
  ];
}

export function namesIn(code: string, names = reservedNames()): string[] {
  return names.filter((n) => new RegExp(`(?<![\\w-])${escape(n)}(?![\\w-])`, 'i').test(code));
}

it('notices a name when there is one', () => {
  const [mill] = loadCatalog(catalogFiles()).mills;
  expect(namesIn(`if (mill === '${mill!.id}') {}`)).toContain(mill!.id);
});

it.each(shippedCode())('%s names no machine, tool, material or product', (file) => {
  expect(namesIn(read(file))).toEqual([]);
});

it.each(shippedCode())('%s holds no web address', (file) => {
  expect(read(file)).not.toMatch(/https?:\/\/\w/);
});
