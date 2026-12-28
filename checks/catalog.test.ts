import { loadCatalog, toolsThatFit } from '@metal-made/catalog';
import { expect, it } from 'vitest';
import { catalogFiles } from './project';

it('every catalog file is complete and correct', () => {
  const catalog = loadCatalog(catalogFiles());
  for (const list of Object.values(catalog)) expect(list).not.toHaveLength(0);
});

it('every catalog file sits in the folder of its kind and is named after its id', () => {
  for (const [file, entry] of Object.entries(catalogFiles())) {
    const { kind, id } = entry as { kind: string; id: string };
    expect(file).toBe(`catalog/${kind}s/${id}.json`);
  }
});

it('every tool fits a holder of some mill', () => {
  const catalog = loadCatalog(catalogFiles());
  const fits = new Set(catalog.mills.flatMap((mill) => toolsThatFit(catalog, mill)));
  expect(catalog.tools.filter((tool) => !fits.has(tool))).toEqual([]);
});
